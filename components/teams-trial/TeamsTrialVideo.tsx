"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  Call, CallClient, DeviceManager, LocalVideoStream, VideoStreamRenderer,
  RemoteParticipant, RemoteVideoStream,
} from "@azure/communication-calling";

type Props = {
  sessionId: number;
  meetingLink: string;
  displayName: string;
  hostMode: boolean;
  acsConfigured: boolean;
};

type InternalSession = {
  call: Call;
  client: CallClient;
  device: DeviceManager;
  camera: LocalVideoStream | null;
  localRenderer: VideoStreamRenderer | null;
  remoteRenderer: VideoStreamRenderer | null;
};

export default function TeamsTrialVideo({ sessionId, meetingLink, displayName, hostMode, acsConfigured }: Props) {
  const [state, setState] = useState<"idle" | "connecting" | "waiting" | "connected" | "disconnecting">("idle");
  const [detail, setDetail] = useState("");
  const [muted, setMuted] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [sharing, setSharing] = useState(false);
  const active = useRef<InternalSession | null>(null);
  const generation = useRef(0);
  const remoteTarget = useRef<HTMLDivElement>(null);
  const localTarget = useRef<HTMLDivElement>(null);
  const pendingJoin = useRef<AbortController | null>(null);
  const [sharingSupported, setSharingSupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  const disconnect = useCallback(() => {
    generation.current += 1;
    pendingJoin.current?.abort();
    pendingJoin.current = null;
    const session = active.current;
    active.current = null;
    session?.remoteRenderer?.dispose();
    session?.localRenderer?.dispose();
    return session;
  }, []);

  const leave = useCallback(async () => {
    const session = disconnect();
    const attempt = generation.current;
    remoteTarget.current?.replaceChildren();
    localTarget.current?.replaceChildren();
    setCameraOn(false);
    setSharing(false);
    setMuted(true);
    setRecording(false);
    setTranscribing(false);
    if (session) {
      setState("disconnecting");
      if (session.call.state !== "Disconnected") {
        await session.call.hangUp().catch(() => undefined);
      }
      await session.client.dispose().catch(() => undefined);
    }
    if (attempt === generation.current) setState("idle");
  }, [disconnect]);

  useEffect(() => () => {
    const session = disconnect();
    void session?.client.dispose().catch(() => undefined);
  }, [disconnect]);

  async function join() {
    if (!acsConfigured || state !== "idle" || pendingJoin.current || active.current) return;
    const attempt = ++generation.current;
    const abort = new AbortController();
    pendingJoin.current = abort;
    setState("connecting");
    setDetail(hostMode
      ? "Connecting as a guest. Start the meeting as organizer in the Teams app first."
      : "Teams 회의에 연결 중입니다. 주최자 입장 또는 로비 승인이 필요할 수 있습니다.");
    let client: CallClient | null = null;
    let joinedCall: Call | null = null;
    try {
      const tokenResponse = await fetch("/api/teams-trial/token", {
        method: "POST", credentials: "same-origin", cache: "no-store", signal: abort.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data = await tokenResponse.json() as { token?: string; error?: string };
      if (!tokenResponse.ok || !data.token) throw new Error(data.error || "ACS token unavailable");

      const [{ CallClient, Features, VideoStreamRenderer }, { AzureCommunicationTokenCredential }] = await Promise.all([
        import("@azure/communication-calling"), import("@azure/communication-common"),
      ]);
      if (abort.signal.aborted) return;
      client = new CallClient();
      const device = await client.getDeviceManager();
      if (abort.signal.aborted) return;
      const permission = await device.askDevicePermission({ audio: true, video: false });
      if (abort.signal.aborted) return;
      const agent = await client.createCallAgent(new AzureCommunicationTokenCredential(data.token), {
        displayName: displayName.slice(0, 64),
      });
      if (abort.signal.aborted) return;

      const call = agent.join({ meetingLink }, { audioOptions: { muted: !permission.audio } });
      joinedCall = call;
      const session: InternalSession = {
        client, call, device, camera: null, localRenderer: null, remoteRenderer: null,
      };
      active.current = session;
      setSharingSupported(typeof navigator.mediaDevices?.getDisplayMedia === "function");

      let selectedStream: RemoteVideoStream | undefined;
      let renderVersion = 0;
      const renderRemote = async () => {
        if (active.current !== session || !remoteTarget.current) return;
        const streams = call.remoteParticipants.flatMap(person => person.videoStreams);
        const stream = streams.find(item => item.isAvailable && item.mediaStreamType === "ScreenSharing")
          ?? streams.find(item => item.isAvailable && item.mediaStreamType === "Video");
        if (stream === selectedStream) return;
        selectedStream = stream;
        const version = ++renderVersion;
        session.remoteRenderer?.dispose();
        session.remoteRenderer = null;
        remoteTarget.current.replaceChildren();
        if (!stream) return;
        const renderer = new VideoStreamRenderer(stream);
        session.remoteRenderer = renderer;
        try {
          const view = await renderer.createView({ scalingMode: "Fit" });
          if (active.current !== session || version !== renderVersion || !remoteTarget.current) return;
          view.target.style.width = "100%";
          view.target.style.height = "100%";
          remoteTarget.current.replaceChildren(view.target);
        } catch {
          if (active.current !== session || version !== renderVersion) return;
          renderer.dispose();
          session.remoteRenderer = null;
          selectedStream = undefined;
          setDetail(hostMode ? "Could not display the remote video." : "상대방 영상을 표시하지 못했습니다.");
        }
      };
      const listenParticipant = (participant: RemoteParticipant) => {
        const render = () => { void renderRemote(); };
        const listenStream = (stream: RemoteVideoStream) => stream.on("isAvailableChanged", render);
        participant.on("videoStreamsUpdated", event => {
          event.removed.forEach(stream => stream.off("isAvailableChanged", render));
          event.added.forEach(listenStream);
          render();
        });
        participant.videoStreams.forEach(listenStream);
      };
      call.remoteParticipants.forEach(listenParticipant);
      call.on("remoteParticipantsUpdated", event => {
        if (active.current !== session) return;
        event.added.forEach(listenParticipant);
        void renderRemote();
      });

      const recordingFeature = call.feature(Features.Recording);
      const transcriptionFeature = call.feature(Features.Transcription);
      const updateMedia = () => {
        if (active.current !== session) return;
        setMuted(call.isMuted);
        setSharing(call.isScreenSharingOn);
        setCameraOn(call.isLocalVideoStarted);
        if (!call.isLocalVideoStarted) {
          session.localRenderer?.dispose();
          session.localRenderer = null;
          localTarget.current?.replaceChildren();
        }
        setRecording(recordingFeature.isRecordingActive);
        setTranscribing(transcriptionFeature.isTranscriptionActive);
      };
      call.on("isMutedChanged", updateMedia);
      call.on("isScreenSharingOnChanged", updateMedia);
      call.on("isLocalVideoStartedChanged", updateMedia);
      recordingFeature.on("isRecordingActiveChanged", updateMedia);
      transcriptionFeature.on("isTranscriptionActiveChanged", updateMedia);

      const updateCallState = () => {
        if (active.current !== session) return;
        if (call.state === "Connected") {
          setState("connected");
          setDetail(permission.audio
            ? (hostMode ? "Connected as an ACS guest." : "Teams 영상·음성 연결됨")
            : (hostMode ? "Connected. Allow microphone access to speak." : "연결됐습니다. 말하려면 마이크 권한을 허용해주세요."));
          updateMedia();
          void renderRemote();
        } else if (call.state === "Disconnected") {
          const reason = call.callEndReason;
          const code = reason ? ` (${reason.code}/${reason.subCode})` : "";
          setDetail(hostMode ? `Call disconnected. Join again to reconnect.${code}` : `연결이 종료되었습니다. 다시 입장할 수 있습니다.${code}`);
          void leave();
        } else {
          setState("waiting");
          setDetail(call.state === "InLobby"
            ? (hostMode ? "Waiting for the Teams organizer to admit you." : "Teams 로비에서 입장 승인 대기 중입니다.")
            : (hostMode ? `Teams status: ${call.state}` : `Teams 연결 상태: ${call.state}`));
        }
      };
      call.on("stateChanged", updateCallState);
      updateCallState();
      client = null;
      joinedCall = null;
    } catch (error) {
      if (attempt !== generation.current) return;
      active.current = null;
      setState("idle");
      setDetail(error instanceof Error ? error.message : "ACS 회의 연결에 실패했습니다.");
    } finally {
      if (pendingJoin.current === abort) pendingJoin.current = null;
      if (joinedCall) await joinedCall.hangUp().catch(() => undefined);
      if (client) await client.dispose().catch(() => undefined);
    }
  }

  async function toggleMic() {
    const current = active.current;
    if (!current) return;
    try {
      if (current.call.isMuted) {
        const permission = await current.device.askDevicePermission({ audio: true, video: false });
        if (active.current !== current) return;
        if (!permission.audio) throw new Error("Microphone permission denied");
        await current.call.unmute();
      } else {
        await current.call.mute();
      }
    } catch {
      if (active.current === current) {
        setDetail(hostMode ? "Check microphone permission in the browser." : "브라우저의 마이크 권한을 확인해주세요.");
      }
    }
  }

  async function toggleCamera() {
    const current = active.current;
    if (!current) return;
    try {
      if (current.call.isLocalVideoStarted && current.camera) {
        await current.call.stopVideo(current.camera);
      } else {
        const permission = await current.device.askDevicePermission({ audio: false, video: true });
        if (active.current !== current) return;
        if (!permission.video) throw new Error(hostMode ? "Allow camera access in the browser." : "브라우저에서 카메라 권한을 허용해주세요.");
        const { LocalVideoStream, VideoStreamRenderer } = await import("@azure/communication-calling");
        const cameras = await current.device.getCameras();
        if (!cameras.length) throw new Error("사용 가능한 카메라가 없습니다.");
        if (active.current !== current) return;
        const stream = new LocalVideoStream(cameras[0]);
        current.camera = stream;
        await current.call.startVideo(stream);
        if (active.current !== current || !current.call.isLocalVideoStarted) return;
        const renderer = new VideoStreamRenderer(stream);
        current.localRenderer?.dispose();
        current.localRenderer = renderer;
        try {
          const view = await renderer.createView({ scalingMode: "Fit", isMirrored: true });
          if (active.current === current && current.localRenderer === renderer) {
            view.target.style.width = "100%";
            view.target.style.height = "100%";
            localTarget.current?.replaceChildren(view.target);
          }
        } catch (error) {
          if (current.localRenderer !== renderer) return;
          renderer.dispose();
          current.localRenderer = null;
          throw error;
        }
      }
    } catch (error) {
      if (active.current === current) setDetail(error instanceof Error ? error.message : "카메라 연결 실패");
    }
  }

  async function toggleShare() {
    const current = active.current;
    if (!current) return;
    try {
      if (current.call.isScreenSharingOn) await current.call.stopScreenSharing();
      else await current.call.startScreenSharing();
    } catch {
      if (active.current === current) {
        setDetail(hostMode ? "Screen sharing is unavailable. Check browser permissions and meeting options." : "화면 공유에 실패했습니다. 브라우저 권한과 회의 옵션을 확인해주세요.");
      }
    }
  }

  return <div style={{ height: "100%", minHeight: 0, overflow: "auto", display: "flex", flexDirection: "column", color: "#f8fafc",
    background: "#080d16", gap: 10, padding: 12, borderRadius: 12 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <strong style={{ fontSize: 15 }}>{hostMode ? "Teams trial · Teacher" : "Teams 시험 · 학생"}</strong>
      <span style={{ fontSize: 11, color: "#cbd5e1" }}>{state === "connected" ? "연결됨 / Connected" : state === "waiting" ? "입장 대기 / Waiting" : state === "connecting" ? "연결 준비" : state === "disconnecting" ? "종료 중 / Disconnecting" : "미연결"}</span>
    </div>
    {hostMode && <p style={{ color: "#fbbf24", fontSize: 12, lineHeight: 1.6, margin: 0 }}>
      Start the meeting as organizer in the Teams desktop app. ACS browser joins as an external guest, not the Teams host.
      Do not use both audio connections on the same computer.
    </p>}
    <div style={{ minHeight: 200, flex: 1, position: "relative", background: "#0e1827", borderRadius: 9, overflow: "hidden" }}>
      <div ref={remoteTarget} style={{ width: "100%", height: "100%", display: "grid", placeItems: "center" }}/>
      {state !== "connected" && <p style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center",
        textAlign: "center", fontSize: 13, color: "#94a3b8", pointerEvents: "none", padding: 18, margin: 0 }}>
        {hostMode ? "Teams desktop meeting or browser guest connection" : "상대방 영상 대기"}
      </p>}
      <div ref={localTarget} style={{ position: "absolute", bottom: 9, right: 9, width: 128, height: 100,
        borderRadius: 8, overflow: "hidden", background: "#17263d" }}/>
    </div>
    <p role="status" style={{ fontSize: 12, color: "#cbd5e1", lineHeight: 1.5, margin: 0 }}>
      {detail || (acsConfigured
        ? (hostMode ? "Join in this browser to use the video panel." : "영상 연결을 눌러 브라우저에서 입장하세요.")
        : (hostMode ? "Azure ACS is awaiting configuration. You can open the Teams app." : "Azure ACS 설정 대기 중입니다. Teams 앱으로 입장할 수 있습니다."))}
    </p>
    {(recording || transcribing) && <p role="alert" style={{ margin: 0, color: "#fbbf24" }}>
      {recording && (hostMode ? "Teams is recording. " : "Teams 회의 녹화 중입니다. ")}
      {transcribing && (hostMode ? "Teams is transcribing." : "Teams 회의 대화 내용을 기록 중입니다.")}
    </p>}
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {state === "idle" ? <button type="button" disabled={!acsConfigured} onClick={() => void join()}
          style={{ padding: "9px 12px", borderRadius: 7, background: "#2563eb", color: "#fff", fontWeight: 700 }}>
          {hostMode ? "Join browser as guest" : "Teams 영상 연결"}
        </button> : state === "connecting" || state === "waiting" ? <button type="button" onClick={() => {
          setDetail(hostMode ? "Connection cancelled. Join again when ready." : "연결을 취소했습니다. 다시 입장할 수 있습니다.");
          void leave();
        }} style={{ padding: "9px 12px" }}>{hostMode ? "Cancel" : "연결 취소"}</button> : state === "connected" && <>
        <button type="button" onClick={() => void toggleMic()}>{hostMode ? (muted ? "Unmute" : "Mute") : (muted ? "마이크 켜기" : "마이크 끄기")}</button>
        <button type="button" onClick={() => void toggleCamera()}>{hostMode ? (cameraOn ? "Stop camera" : "Start camera") : (cameraOn ? "비디오 끄기" : "비디오 켜기")}</button>
        {sharingSupported && <button type="button" onClick={() => void toggleShare()}>
          {hostMode ? (sharing ? "Stop sharing" : "Share screen") : (sharing ? "공유 중지" : "화면 공유")}
        </button>}
        {!sharingSupported && <span style={{ fontSize: 12, alignSelf: "center" }}>
          {hostMode ? "Use a computer to share your screen." : "내 화면 공유는 PC에서 가능합니다."}
        </span>}
        <button type="button" onClick={() => {
          setDetail(hostMode ? "You left the call. Join again when ready." : "영상 연결을 종료했습니다. 다시 입장할 수 있습니다.");
          void leave();
        }}>{hostMode ? "Leave call" : "연결 종료"}</button>
      </>}
      <a href={meetingLink} target="_blank" rel="noopener noreferrer"
        style={{ padding: "9px 12px", border: "1px solid #64748b", borderRadius: 7, color: "#e2e8f0" }}>
        {hostMode ? "Open Teams app" : "Teams 앱 열기"}
      </a>
    </div>
    <small style={{ color: "#94a3b8", lineHeight: 1.5 }}>
      Teams 앱과 ACS 브라우저 영상은 동시에 실행하면 소리가 중복될 수 있습니다. 시험 종료 시 각 연결을 끊어주세요.
      Teams 호스트·대기실 정책에 따라 브라우저 게스트 입장이 제한될 수 있습니다.
    </small>
  </div>;
}
