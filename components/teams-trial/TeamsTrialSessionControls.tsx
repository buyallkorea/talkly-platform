"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function TeamsTrialSessionControls({ sessionId, status, hostMode }: {
  sessionId: number; status: string; hostMode: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!hostMode) {
    return <button type="button" onClick={() => router.refresh()}
      style={{ border: "1px solid #475569", borderRadius: 7, background: "#1e293b",
        color: "#e2e8f0", padding: "7px 10px", cursor: "pointer" }}>
      수업 상태 새로고침
    </button>;
  }
  async function change(action: "start" | "end") {
    if (busy || !window.confirm(action === "start"
      ? "Start this Teams TEST class? Production Zoom classes are not affected."
      : "End this Teams TEST class? This marks only the test session as completed.")) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/teams-trial/status", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, action }),
      });
      const data = await res.json() as { success?: boolean; error?: string };
      if (!res.ok || !data.success) throw new Error(data.error || "Test session update failed");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Test session update failed");
    } finally { setBusy(false); }
  }
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 9, flexWrap: "wrap" }}>
    {status === "scheduled" ? <button type="button" disabled={busy} onClick={() => void change("start")}
      style={{ borderRadius: 7, background: "#1d4ed8", color: "#fff", padding: "7px 12px", fontWeight: 700 }}>
      {busy ? "Starting…" : "Start Teams test lesson"}
    </button> : <button type="button" disabled={busy} onClick={() => void change("end")}
      style={{ borderRadius: 7, background: "#7f1d1d", color: "#fff", padding: "7px 12px", fontWeight: 700 }}>
      {busy ? "Ending…" : "End Teams test lesson"}
    </button>}
    {error && <span role="alert" style={{ color: "#fca5a5", fontSize: 12 }}>{error}</span>}
  </span>;
}
