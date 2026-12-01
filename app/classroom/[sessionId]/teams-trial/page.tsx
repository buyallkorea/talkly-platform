import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getTeamsTrialAccess, validTeamsTrialMeetingLink } from "@/lib/teams-trial";
import { verifyTestStudentMode } from "@/lib/test-classroom-mode";
import ClassroomTextbookPanel from "../ClassroomTextbookPanel";
import ClassroomChat from "../ClassroomChat";
import TeamsTrialVideo from "@/components/teams-trial/TeamsTrialVideo";
import TeamsTrialSessionControls from "@/components/teams-trial/TeamsTrialSessionControls";

export const dynamic = "force-dynamic";
export const metadata = { title: "Teams 시험 강의실 | TALKLY", robots: { index: false } };

type Props = {
  params: Promise<{ sessionId: string }>;
  searchParams: Promise<{ testMode?: string }>;
};

export default async function TeamsTrialClassroom({ params, searchParams }: Props) {
  const { sessionId: raw } = await params;
  const sessionId = Number(raw);
  const { testMode } = await searchParams;
  const access = await getTeamsTrialAccess(sessionId);
  if (!access) notFound();

  const { admin, user, profile, session, enrollment } = access;
  const teacher = profile.role === "teacher";
  const testStudent = profile.role === "admin" &&
    testMode === "student" && await verifyTestStudentMode(sessionId);
  const { data: room, error } = await admin.from("teams_trial_rooms")
    .select("meeting_url").eq("session_id", sessionId).maybeSingle();
  if (error || !room || !validTeamsTrialMeetingLink(room.meeting_url)) {
    if (profile.role === "admin") redirect("/admin/teams-trial");
    notFound();
  }

  const displayName = teacher ? (profile.name || "TALKLY Teacher") :
    testStudent ? "TALKLY Test Student" : "TALKLY Admin";
  const canSendChat = session.status === "in_progress" && Boolean(session.started_at);
  return <main lang={teacher ? "en" : "ko"} style={{ minHeight: "100dvh", padding: "12px",
    background: "#090b0f", color: "#e2e8f0", boxSizing: "border-box" }}>
    <header style={{ maxWidth: 1740, margin: "0 auto 12px", display: "flex",
      justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <div>
        <p style={{ margin: 0, color: "#93c5fd", fontSize: 11, fontWeight: 800 }}>TALKLY · TEAMS PILOT ONLY</p>
        <h1 style={{ margin: "4px 0", fontSize: 21, fontWeight: 800 }}>
          {teacher ? "Teams trial classroom" : "Teams 시험용 강의실"} · #{sessionId}
        </h1>
      </div>
      <div style={{ display: "flex", gap: 16 }}>
        {profile.role === "admin" && <Link href="/admin/teams-trial" style={{ color: "#93c5fd" }}>시험 설정</Link>}
        <TeamsTrialSessionControls sessionId={sessionId} status={session.status} hostMode={teacher}/>
        <Link href={teacher ? "/teacher" : "/admin"} style={{ color: "#93c5fd" }}>{teacher ? "Back" : "돌아가기"}</Link>
      </div>
    </header>

    <p style={{ maxWidth: 1740, margin: "0 auto 14px", padding: "9px 12px",
      background: "#1d2738", border: "1px solid #475569", borderRadius: 9,
      fontSize: 12, lineHeight: 1.6 }}>
      {teacher
        ? "Test lesson only. The original Zoom classroom, attendance, billing, and class status are not changed by joining here."
        : "관리자 시험 수업 전용입니다. 이 페이지의 Teams 연결은 기존 Zoom 회의나 수강료·출석·수업 상태를 변경하지 않습니다."}
      {profile.role === "admin" && !testStudent && " · 현재 관리자 참관 모드입니다. 마이크·카메라 연결은 테스트 학생 인증이 필요합니다."}
    </p>

    <section style={{ maxWidth: 1740, margin: "0 auto", display: "grid",
      gridTemplateColumns: "minmax(280px, 1.2fr) minmax(320px, 1.55fr) minmax(240px, .82fr)",
      gap: 10, alignItems: "stretch" }} className="talkly-teams-trial-grid">
      <div style={{ minWidth: 0, height: "min(75dvh, 760px)", minHeight: 420 }}>
        {teacher || testStudent
          ? <TeamsTrialVideo sessionId={sessionId} meetingLink={room.meeting_url}
              displayName={displayName} hostMode={teacher}
              acsConfigured={Boolean(process.env.AZURE_COMMUNICATION_SERVICES_CONNECTION_STRING?.trim())}/>
          : <div style={{ height: "100%", padding: 22, borderRadius: 12, background: "#101827",
              display: "grid", alignContent: "center", gap: 12, textAlign: "center" }}>
              <strong>Teams 영상 · 관리자 참관</strong>
              <p>학생으로 영상 연결을 시험하려면 관리자 설정에서 테스트 학생으로 입장해주세요.</p>
              <a href={room.meeting_url} target="_blank" rel="noopener noreferrer" style={{color:"#93c5fd"}}>
                Teams 앱으로 회의 열기
              </a>
            </div>}
      </div>

      <section style={{ minWidth: 0, height: "min(75dvh, 760px)", minHeight: 420,
        display: "flex", flexDirection: "column", background: "#111827", borderRadius: 12 }}>
        <div style={{ padding: "10px 14px", fontWeight: 800, fontSize: 13, borderBottom: "1px solid #334155" }}>
          {teacher ? "Synchronized textbook" : "교재 자동 동기화"}
        </div>
        <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
          {session.selected_textbook_id ? <ClassroomTextbookPanel
            textbookId={session.selected_textbook_id} sessionId={session.id}
            enrollmentId={enrollment.id} viewerRole={teacher ? "teacher" : "admin"}
            testStudentMode={Boolean(testStudent)}/> :
          <div style={{ padding: 24, color: "#fbbf24", lineHeight: 1.7 }}>
            {teacher
              ? "This test session has no textbook. Ask the administrator to create one with an assigned ready textbook."
              : "선택된 교재가 없습니다. 관리자 테스트 수업 생성 시 '등록 교재'를 선택해주세요."}
          </div>}
        </div>
      </section>

      <div style={{ minWidth: 0, height: "min(75dvh, 760px)", minHeight: 420 }}>
        <ClassroomChat sessionId={session.id} currentUserId={user.id}
          currentUserRole={profile.role} currentUserName={displayName}
          testStudentMode={Boolean(testStudent)}
          classInProgress={canSendChat}/>
        {testStudent && !canSendChat &&
          <p style={{ fontSize: 11, color: "#fbbf24", margin: "7px 0" }}>
            채팅 전송은 기존 테스트 수업이 시작된 상태일 때 활성화됩니다.
          </p>}
      </div>
    </section>
    <style>{`
      @media (max-width: 1100px) {
        .talkly-teams-trial-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important; }
        .talkly-teams-trial-grid > :last-child { grid-column: 1 / -1; height: 280px !important; min-height: 280px !important; }
      }
      @media (max-width: 700px) {
        .talkly-teams-trial-grid { grid-template-columns: minmax(0, 1fr) !important; }
        .talkly-teams-trial-grid > * { grid-column: 1 !important; height: min(65dvh, 570px) !important; min-height: 340px !important; }
      }
      .talkly-teams-trial-grid button { cursor: pointer; border-radius: 7px; min-height: 38px; border: 1px solid #64748b; color: #fff; background: #1e293b; padding: 6px 10px; }
      .talkly-teams-trial-grid button:focus-visible { outline: 3px solid #fde68a; outline-offset: 2px; }
      .talkly-teams-trial-grid button:disabled { cursor: not-allowed; opacity: .5; }
      .talkly-teams-trial-grid .talkly-chat { height: 100%; }
      .talkly-teams-trial-grid .talkly-textbook-shell { min-height: 0 !important; }
    `}</style>
  </main>;
}
