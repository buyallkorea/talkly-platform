"use client";
import { useEffect, useRef, useState } from "react";

export default function ClassroomZoomFrame({ sessionId, testStudentMode }: { sessionId: number; testStudentMode: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [meetingPrepared, setMeetingPrepared] = useState(!testStudentMode);
  useEffect(() => {
    if (!testStudentMode) { setMeetingPrepared(true); return; }
    // Admin test student: transparently upgrade meetings created by the
    // previous configuration before the native Zoom SDK attempts to join.
    // The server checks role/session/meeting ownership and verifies Zoom API.
    const controller = new AbortController();
    void fetch("/api/admin/test-classroom/prepare-zoom", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
      signal: controller.signal,
    }).then(async response => {
      if (!response.ok) console.warn("[TALKLY] Zoom early-join configuration unavailable", response.status);
    }).catch(error => {
      if (!controller.signal.aborted) console.warn("[TALKLY] Zoom early-join configuration unavailable", error);
    }).finally(() => {
      if (!controller.signal.aborted) setMeetingPrepared(true);
    });
    return () => controller.abort();
  }, [sessionId, testStudentMode]);

  useEffect(() => {
    const currentFrame = frame.current;
    if (!currentFrame) return;
    const stage = currentFrame.closest(".talkly-classroom-stage");
    const configure = () => {
      const split = stage?.getAttribute("data-material-mode") === "screen" &&
        stage.getAttribute("data-sharing") === "true" &&
        stage.getAttribute("data-presenter") !== "true";
      const target = currentFrame.contentWindow;
      const origin = window.location.origin;
      if (split && stage) {
        const columns = window.getComputedStyle(stage).gridTemplateColumns.trim().split(/\s+/);
        const cameraPercent = Number(stage.getAttribute("data-camera-percent"));
        // Portrait tablets can stack the classroom in one grid column while
        // the Zoom frame still has room for its internal camera/share split.
        const cameraPixels = columns.length > 1 ? Number.parseFloat(columns[0])
          : stage.getBoundingClientRect().width * cameraPercent / 100;
        if (Number.isFinite(cameraPixels) && cameraPixels > 0) {
          target?.postMessage({ type: "talkly-zoom-camera-width", sessionId, pixels: cameraPixels }, origin);
        }
      }
      target?.postMessage({ type: "talkly-zoom-layout", sessionId, split }, origin);
    };
    const attributes = new MutationObserver(configure);
    const dimensions = new ResizeObserver(configure);
    if (stage) {
      attributes.observe(stage, { attributes: true, attributeFilter: ["data-material-mode", "data-presenter", "data-sharing", "data-camera-percent", "style"] });
      dimensions.observe(stage);
    }
    currentFrame.addEventListener("load", configure);
    const shareState = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== currentFrame.contentWindow || event.data?.sessionId !== sessionId) return;
      if (event.data.type === "talkly-zoom-ready") { configure(); return; }
      if (event.data.type !== "talkly-zoom-share-state" || typeof event.data.active !== "boolean") return;
      window.dispatchEvent(new CustomEvent("talkly-zoom-share-state", { detail: { sessionId, active: event.data.active } }));
    };
    window.addEventListener("message", shareState);
    return () => {
      attributes.disconnect();
      dimensions.disconnect();
      currentFrame.removeEventListener("load", configure);
      window.removeEventListener("message", shareState);
    };
  }, [sessionId, meetingPrepared]);
  const source = `/classroom/${sessionId}/zoom`;
  if (!meetingPrepared) return <div role="status" style={{padding:12,color:"#cbd5e1"}}>Zoom 자동 연결 준비 중…</div>;
  return <iframe ref={frame} className="talkly-zoom-frame" title="Zoom classroom"
    src={testStudentMode ? `${source}?testMode=student` : source}
    allow="camera; microphone; display-capture; autoplay; fullscreen" allowFullScreen />;
}
