"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  Call, CallAgent, DeviceManager, LocalVideoStream, VideoStreamRenderer,
  RemoteParticipant, RemoteVideoStream,
} from "@azure/communication-calling";

type Props = {
  sessionId: number;
  meetingLink: string;
  displayName: string;
  hostMode: boolean;
};

type MediaRenderer = { dispose(): void };
type InternalSession = {
  call: Call;
  agent: CallAgent;
  device: DeviceManager;
  camera: LocalVideoStream | null;
  localRenderer: MediaRenderer | null;
  remoteRenderer: MediaRenderer | null;
};

export default function TeamsTrialVideo({ sessionId, meetingLink, displayName, hostMode }: Props) {
  const [state, setState] = useState<"idle" | "connecting" | "waiting" | "connected">("idle");
  const [detail, setDetail] = useState("");
  const [muted, setMuted] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [sharing, setSharing] = useState(false);
  const active = useRef<InternalSession | null>(null);
  const generation = useRef(0);
  const remoteTarget = useRef<HTMLDivElement>(null);
  const localTarget = useRef<HTMLDivElement>(null);
  const joinedAt = useRef<number | null>(null);

  const leave = useCallback(async () => {
    generation.current += 1;
    const session = active.current;
    active.current = null;
    joinedAt.current = null;
    session?.remoteRenderer?.dispose();
    session?.localRenderer?.dispose();
    if (remoteTarget.current) remoteTarget.current.replaceChildren();
    if (localTarget.current) localTarget.current.replaceChildren();
    if (session) {
      await session.call.hangUp().catch(() => undefined);
      await session.agent.dispose().catch(() => undefined);
    }
    setState("idle");
    setCameraOn(false);
    setSharing(false);
    setMuted(true);
  }, []);

  useEffect(() => {
    return () => {
      generation.current += 1;
      const previous = active.current;
      active.current = null;
      previous?.remoteRenderer?.dispose();
      previous?.localRenderer?.dispose();
      void previous?.call.hangUp().catch(() => undefined);
      void previous?.agent.dispose().catch(() => undefined);
    };
  }, []);

  async function join() {
    if (state !== "idle") return;
    const attempt = ++generation.current;
    setState("connecting");
    setDetail(hostMode
      ? "Connecting as a guest. First join the meeting as organizer in Teams desktop."
      : "Teams 회의에 연결 중입니다. 호스트가 입장하지 않으면 대기실에서 기다릴 수 있습니다.");
    let cleanupCall: Call | null = null;
    let cleanupAgent: CallAgent | null = null;
    try {
      const tokenResponse = await fetch("/api/teams-trial/token", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const data = await tokenResponse.json() as { token?: string; error?: string };
      if (!tokenResponse.ok || !data.token) throw new Error(data.error || "ACS token unavailable");

      // Load the official Calling SDK only on demand, so ordinary Zoom lessons
      // never load ACS bundles or request microphone/camera permissions.
      const [{ CallClient, LocalVideoStream, VideoStreamRenderer }, { AzureCommunicationTokenCredential }] = await Promise.all([
        import("@azure/communication-calling"), import("@azure/communication-common"),
      ]);
      if (attempt !== generation.current) return;
      const client = new CallClient();
      const device = await client.getDeviceManager();
      const permission = await device.askDevicePermission({ audio: true, video: true });
      if (!permission.audio) throw new Error("마이크 권한이 필요합니다. 브라우저 권한을 확인해주세요.");
      if (attempt !== generation.current) return;
      const agent = await client.createCallAgent(new AzureCommunicationTokenCredential(data.token), {
        displayName: displayName.slice(0, 64),
      });
      cleanupAgent = agent;
      const call = agent.join({ meetingLink }, { audioOptions: { muted: false } });
      cleanupCall = call;
      active.current = { agent, call, device, camera: null, localRenderer: null, remoteRenderer: null };
      joinedAt.current = Date.now();
      setMuted(Boolean(call.isMuted));

      const renderRemote = async () => {
        if (attempt !== generation.current || !remoteTarget.current || active.current?.call !== call) return;
        const participants = call.remoteParticipants;
        const remote = participants.flatMap((person: RemoteParticipant) => person.videoStreams)
          .find((stream: RemoteVideoStream) => stream.isAvailable);
        const current = active.current;
        if (!current || !remote) {
          current?.remoteRenderer?.dispose();
          if (current) current.remoteRenderer = null;
          remoteTarget.current?.replaceChildren();
          return;
        }
        try {
          const renderer: VideoStreamRenderer = new VideoStreamRenderer(remote);
          const view = await renderer.createView({ scalingMode: "Fit" });
          if (attempt !== generation.current || active.current?.call !== call || !remoteTarget.current) {
            view.dispose(); renderer.dispose(); return;
          }
          current.remoteRenderer?.dispose();
          remoteTarget.current.replaceChildren(view.target);
          current.remoteRenderer = renderer;
        } catch (e) {
          console.warn("[TALKLY] ACS remote stream could not render", e);
        }
      };
      const listenParticipant = (participant: RemoteParticipant) => {
        const listenStream = (stream: RemoteVideoStream) => {
          stream.on("isAvailableChanged", () => { void renderRemote(); });
        };
        participant.on("videoStreamsUpdated", event => {
          event.added.forEach(listenStream);
          void renderRemote();
        });
        participant.videoStreams.forEach(listenStream);
      };
      call.remoteParticipants.forEach(listenParticipant);
      call.on("remoteParticipantsUpdated", event => {
        event.added.forEach(listenParticipant);
        void renderRemote();
      });
      call.on("stateChanged", () => {
        if (attempt !== generation.current) return;
        if (call.state === "Connected") {
          setState("connected");
          setDetail(hostMode ? "Connected (ACS guest)" : "Teams 영상·음성 연결됨");
          setMuted(Boolean(call.isMuted));
          void renderRemote();
        } else if (call.state === "Disconnected") {
          setDetail("회의 연결이 종료되었습니다. 다시 연결할 수 있습니다.");
          void leave();
        } else {
          setDetail("Teams 연결 상태: " + call.state);
        }
      });
      if (call.state === "Connected") {
        setState("connected");
        setDetail("Teams 연결됨");
      }
      if (attempt !== generation.current) return;
      if (call.state !== "Connected") {
        setState("waiting");
        setDetail(hostMode
          ? "Waiting as an external guest. Start the meeting in Teams desktop first."
          : "Teams 회의 입장을 요청했습니다. 상대방이나 로비 승인 대기 중일 수 있습니다.");
      }
      void renderRemote();

      // Keep these variables referenced to prevent disposal on a successful join.
      void LocalVideoStream;
      void VideoStreamRenderer;
      cleanupAgent = null;
      cleanupCall = null;
    } catch (error) {
      if (cleanupCall) await cleanupCall.hangUp().catch(() => undefined);
      if (cleanupAgent) await cleanupAgent.dispose().catch(() => undefined);
      if (attempt !== generation.current) return;
      active.current = null;
      setState("idle");
      setDetail(error instanceof Error ? error.message : "ACS 회의 연결에 실패했습니다.");
    }
  }

  async function toggleMic() {
    const current = active.current;
    if (!current) return;
    try {
      if (current.call.isMuted) await current.call.unmute();
      else await current.call.mute();
      setMuted(Boolean(current.call.isMuted));
    } catch { setDetail("마이크를 변경하지 못했습니다. 브라우저 권한을 확인해주세요."); }
  }

  async function toggleCamera() {
    const current = active.current;
    if (!current) return;
    try {
      if (cameraOn) {
        if (current.camera) await current.call.stopVideo(current.camera);
        current.localRenderer?.dispose();
        current.localRenderer = null;
        localTarget.current?.replaceChildren();
        setCameraOn(false);
      } else {
        const { LocalVideoStream, VideoStreamRenderer } = await import("@azure/communication-calling");
        const cameras = await current.device.getCameras();
        if (!cameras.length) throw new Error("사용 가능한 카메라가 없습니다.");
        const stream = current.camera ?? new LocalVideoStream(cameras[0]);
        await current.call.startVideo(stream);
        current.camera = stream;
        const renderer = new VideoStreamRenderer(stream);
        const view = await renderer.createView({ scalingMode: "Fit", isMirrored: true });
        current.localRenderer?.dispose();
        localTarget.current?.replaceChildren(view.target);
        current.localRenderer = renderer;
        setCameraOn(true);
      }
    } catch (error) {
      setDetail(error instanceof Error ? error.message : "카메라 연결 실패");
    }
  }

  async function toggleShare() {
    const current = active.current;
    if (!current) return;
    try {
      if (sharing) await current.call.stopScreenSharing();
      else await current.call.startScreenSharing();
      setSharing(!sharing);
    } catch {
      setDetail("화면 공유를 시작할 수 없습니다. 브라우저/권한을 확인해주세요.");
    }
  }

  return <div style={{ height: "100%", minHeight: 0, display: "flex", flexDirection: "column", color: "#f8fafc",
    background: "#080d16", gap: 10, padding: 12, borderRadius: 12 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <strong style={{ fontSize: 15 }}>{hostMode ? "Teams trial · Teacher" : "Teams 시험 · 학생"}</strong>
      <span style={{ fontSize: 11, color: "#cbd5e1" }}>{state === "connected" ? "연결됨 / Connected" : state === "waiting" ? "입장 대기 / Waiting" : state === "connecting" ? "연결 준비" : "미연결"}</span>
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
    <p role="status" style={{ fontSize: 12, color: "#cbd5e1", lineHeight: 1.5, margin: 0 }}>{detail ||
      "Azure ACS 연결정보가 등록되어야 브라우저 영상 연결이 가능합니다."}</p>
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {state === "idle" ? <button type="button" onClick={() => void join()}
          style={{ padding: "9px 12px", borderRadius: 7, background: "#2563eb", color: "#fff", fontWeight: 700 }}>
          {hostMode ? "Join browser as guest" : "Teams 영상 연결"}
        </button> : state === "connecting" || state === "waiting" ? <button type="button" onClick={() => void leave()}
        style={{ padding: "9px 12px" }}>연결 취소</button> : <>
        <button type="button" onClick={() => void toggleMic()}>{muted ? "마이크 켜기" : "마이크 끄기"}</button>
        <button type="button" onClick={() => void toggleCamera()}>{cameraOn ? "비디오 끄기" : "비디오 켜기"}</button>
        <button type="button" onClick={() => void toggleShare()}>{sharing ? "공유 중지" : "화면 공유"}</button>
        <button type="button" onClick={() => void leave()}>연결 종료</button>
      </>}
      <a href={meetingLink} target="_blank" rel="noopener noreferrer"
        style={{ padding: "9px 12px", border: "1px solid #64748b", borderRadius: 7, color: "#e2e8f0" }}>
        Teams 앱 열기
      </a>
    </div>
    <small style={{ color: "#94a3b8", lineHeight: 1.5 }}>
      Teams 앱과 ACS 브라우저 영상은 동시에 실행하면 소리가 중복될 수 있습니다. 시험 종료 시 각 연결을 끊어주세요.
      Teams 호스트·대기실 정책에 따라 브라우저 게스트 입장이 제한될 수 있습니다.
    </small>
  </div>;
}
