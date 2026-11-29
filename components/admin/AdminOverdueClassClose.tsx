"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

type Props = {
  sessionId: number;
  isTest: boolean;
  scheduledEnd: string;
};

function seoulLocal(iso: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(iso)).replace(" ", "T");
}

export default function AdminOverdueClassClose({ sessionId, isTest, scheduledEnd }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [attendanceReviewed, setAttendanceReviewed] = useState(false);
  const [actualEnd, setActualEnd] = useState(() => seoulLocal(scheduledEnd));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [warning, setWarning] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !confirmed || (!isTest && (!attendanceReviewed || reason.trim().length < 10))) return;
    setBusy(true);
    setError("");
    try {
      const endedMs = isTest ? null : Date.parse(actualEnd + ":00+09:00");
      if (!isTest && (endedMs === null || !Number.isFinite(endedMs))) {
        throw new Error("실제 종료시각을 확인해주세요.");
      }
      const res = await fetch("/api/admin/overdue-classes/close", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId, confirm: true, attendanceReviewed,
          reason: isTest ? "" : reason.trim(),
          actualEndedAt: endedMs === null ? null : new Date(endedMs).toISOString(),
        }),
      });
      const data = await res.json() as { success?: boolean; error?: string; warning?: string };
      if (!res.ok || !data.success) throw new Error(data.error || "수업 종료 처리에 실패했습니다.");
      setSuccess(`수업 #${sessionId}의 진행 중 상태를 종료했습니다.`);
      setWarning(data.warning || "");
      setOpen(false);
      window.dispatchEvent(new Event("talkly-overdue-classes-updated"));
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "수업 종료 처리에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  }

  if (success) return <p role="status" style={{ color: "#047857", fontSize: 13, fontWeight: 700 }}>
    {success}{warning && <span style={{ display: "block", color: "#b45309" }}>{warning}</span>}
  </p>;

  return <div style={{ display: "grid", gap: 10, marginTop: 6 }}>
    {!open ? (
      <button type="button" onClick={() => setOpen(true)}
        style={{ width: "fit-content", minHeight: 42, padding: "8px 15px", borderRadius: 8,
          border: "1px solid #9a3412", background: "#9a3412", color: "#fff",
          fontWeight: 800, cursor: "pointer" }}>
        {isTest ? "테스트 수업 종료 처리" : "정규 수업 완료로 종료"}
      </button>
    ) : <form onSubmit={submit} style={{ display: "grid", gap: 10, padding: 14,
      border: "1px solid #fcd34d", borderRadius: 9, background: "#fffbeb" }}>
      <strong style={{ color: "#78350f" }}>수업 #{sessionId} 종료 처리 확인</strong>
      {isTest ? (
        <p style={{ margin: 0, color: "#92400e", fontSize: 13, lineHeight: 1.65 }}>
          테스트 수업의 오래된 진행 중 기록만 종료합니다. 종료시각은 예정 종료시각을 기준으로 저장하며,
          실제 수업시간이나 출석을 인정하는 처리가 아닙니다. Zoom 회의 종료 명령은 보내지 않습니다.
        </p>
      ) : <>
        <p style={{ margin: 0, color: "#92400e", fontSize: 13, lineHeight: 1.65 }}>
          정규 수업을 완료 처리하면 실제 수업을 진행한 것으로 인정되며, 수강 완료 판정에 영향을 줄 수 있습니다.
          출석·실제 종료시각·보강 필요 여부를 확인한 뒤에만 처리하세요.
        </p>
        <label style={{ fontSize: 13, color: "#78350f", fontWeight: 700 }}>
          실제 종료시각 (한국시간)
          <input type="datetime-local" value={actualEnd} onChange={event => setActualEnd(event.target.value)}
            required style={{ display: "block", width: "min(100%, 290px)", marginTop: 5, padding: 9,
              border: "1px solid #d6a46b", borderRadius: 6, background: "#fff", color: "#1f2937" }} />
        </label>
        <label style={{ fontSize: 13, color: "#78350f", fontWeight: 700 }}>
          처리 사유 (10자 이상)
          <textarea value={reason} onChange={event => setReason(event.target.value)}
            minLength={10} maxLength={500} required rows={2}
            placeholder="출석 및 실제 수업 기록을 확인한 근거를 입력하세요."
            style={{ display: "block", width: "100%", marginTop: 5, padding: 9,
              border: "1px solid #d6a46b", borderRadius: 6, background: "#fff", color: "#1f2937" }} />
        </label>
        <label style={{ display: "flex", alignItems: "start", gap: 8, color: "#78350f", fontSize: 13 }}>
          <input type="checkbox" checked={attendanceReviewed} onChange={event => setAttendanceReviewed(event.target.checked)} />
          출석 및 실제 수업 진행 여부를 확인했습니다.
        </label>
      </>}
      <label style={{ display: "flex", alignItems: "start", gap: 8, color: "#78350f", fontSize: 13 }}>
        <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        이 수업을 완료 상태로 종료하며 다시 진행 중 상태로 되돌리지 않음을 확인합니다.
      </label>
      {error && <p role="alert" style={{ margin: 0, color: "#b91c1c", fontSize: 13 }}>{error}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        <button type="submit" disabled={busy || !confirmed || (!isTest && (!attendanceReviewed || reason.trim().length < 10))}
          style={{ minHeight: 42, padding: "8px 15px", border: 0, borderRadius: 8,
            background: "#9a3412", color: "#fff", fontWeight: 800,
            opacity: busy || !confirmed || (!isTest && (!attendanceReviewed || reason.trim().length < 10)) ? .5 : 1 }}>
          {busy ? "종료 처리 중…" : "확인하고 종료"}
        </button>
        <button type="button" disabled={busy} onClick={() => { setOpen(false); setConfirmed(false); setError(""); }}
          style={{ minHeight: 42, padding: "8px 15px", borderRadius: 8,
            border: "1px solid #94a3b8", background: "#fff", color: "#334155", fontWeight: 700 }}>
          취소
        </button>
      </div>
    </form>}
  </div>;
}
