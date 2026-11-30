"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

type Session = { id: number; start: string; status: string; textbookReady: boolean };
type Props = { sessions: Session[]; rooms: { sessionId: number; url: string }[] };

export default function TeamsTrialSetup({ sessions, rooms }: Props) {
  const [sessionId, setSessionId] = useState(sessions[0]?.id ?? 0);
  const [meetingUrl, setMeetingUrl] = useState(rooms.find(r => r.sessionId === sessions[0]?.id)?.url ?? "");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);

  function chooseSession(id: number) {
    setSessionId(id);
    setMeetingUrl(rooms.find(r => r.sessionId === id)?.url ?? "");
    setSuccess(false);
    setError("");
  }
  const selected = sessions.find(s => s.id === sessionId);
  const existing = rooms.some(r => r.sessionId === sessionId);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !selected) return;
    setBusy(true); setError(""); setSuccess(false);
    try {
      const response = await fetch("/api/admin/teams-trial", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, meetingUrl: meetingUrl.trim() }),
      });
      const data = await response.json() as { success?: boolean; error?: string };
      if (!response.ok || !data.success) throw new Error(data.error || "Teams 링크를 저장할 수 없습니다.");
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Teams 링크를 저장할 수 없습니다.");
    } finally { setBusy(false); }
  }

  async function enterStudent() {
    if (!sessionId) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/test-classroom/mode", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, mode: "student" }),
      });
      const data = await response.json() as { success?: boolean; error?: string };
      if (!response.ok || !data.success) throw new Error(data.error || "테스트 학생 인증 실패");
      window.location.href = `/classroom/${sessionId}/teams-trial?testMode=student`;
    } catch (err) {
      setError(err instanceof Error ? err.message : "테스트 학생 입장 실패");
      setBusy(false);
    }
  }

  return <section style={{ border: "1px solid #d1d5db", borderRadius: 14, padding: 22, background: "#fff" }}>
    <h2 style={{ fontSize: 20, fontWeight: 800 }}>시험 회의 연결</h2>
    {!sessions.length ? <div style={{ lineHeight: 1.7 }}>
      현재 진행 가능한 테스트 수업이 없습니다. 먼저 <Link href="/admin/test-classroom" style={{color:"#2563eb"}}>관리자 테스트 수업</Link>에서
      <strong> 등록 교재</strong>를 선택하여 테스트 수업을 생성해주세요.
    </div> : <>
      <form onSubmit={submit} style={{ display: "grid", gap: 12 }}>
        <label>1. 테스트 수업 선택
          <select value={sessionId} onChange={e => chooseSession(Number(e.target.value))}
            style={{ display: "block", width: "100%", marginTop: 5, padding: 11, border: "1px solid #94a3b8", borderRadius: 8 }}>
            {sessions.map(s => <option key={s.id} value={s.id}>
              #{s.id} · {new Date(s.start).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })} · {s.status} · {s.textbookReady ? "교재 있음" : "교재 없음"}
            </option>)}
          </select>
        </label>
        {!selected?.textbookReady && <p style={{ color: "#92400e", fontSize: 13, margin: 0 }}>
          이 테스트 수업에는 교재가 선택되지 않았습니다. 3분할 교재 동기화 테스트에는 교재가 등록된 수업을 사용해주세요.
        </p>}
        <label>2. Teams 회의 링크
          <input required type="url" value={meetingUrl} onChange={e => { setMeetingUrl(e.target.value); setSuccess(false); }}
            placeholder="https://teams.microsoft.com/l/meetup-join/..."
            style={{ display: "block", width: "100%", marginTop: 5, padding: 11, border: "1px solid #94a3b8", borderRadius: 8 }}/>
        </label>
        <small style={{ color: "#475569" }}>Microsoft Teams에서 직접 만든 시험 회의의 참가 링크를 입력합니다.
          TALKLY는 아직 Microsoft 계정을 대신하여 회의를 자동 생성하지 않습니다.</small>
        <button type="submit" disabled={busy || !meetingUrl.trim()}
          style={{ padding: 12, borderRadius: 8, background: "#2563eb", color: "#fff", fontWeight: 800, opacity:busy?.6:1 }}>
          {busy ? "저장 중…" : "Teams 시험 링크 저장"}
        </button>
      </form>
      {error && <p role="alert" style={{ marginTop: 14, color: "#b91c1c" }}>{error}</p>}
      {success && <p role="status" style={{ marginTop: 14, color: "#047857" }}>Teams 시험 회의가 이 테스트 수업에 연결됐습니다.</p>}
      {(success || (existing && meetingUrl === rooms.find(r => r.sessionId === sessionId)?.url)) && (
        <div style={{ marginTop: 16, display: "grid", gap: 10 }}>
          <p style={{ margin: 0, fontWeight: 700 }}>3. 입장 링크</p>
          <Link href={`/classroom/${sessionId}/teams-trial`}
            style={{ color: "#2563eb" }}>관리자 참관 화면 보기</Link>
          <button type="button" disabled={busy} onClick={() => void enterStudent()}
            style={{ padding: 12, border: "1px solid #1d4ed8", borderRadius: 8, color: "#1d4ed8", fontWeight: 700 }}>
            테스트 학생으로 Teams 시험 강의실 입장
          </button>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.65, color: "#475569" }}>
            강사에게 공유할 주소: <code>{`https://www.talkly.co.kr/classroom/${sessionId}/teams-trial`}</code>
            <br/>강사는 본인 TALKLY 계정으로 로그인해야 입장할 수 있습니다.
          </p>
        </div>
      )}
    </>}
  </section>;
}
