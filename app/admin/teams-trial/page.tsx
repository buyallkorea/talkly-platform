import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import TeamsTrialSetup from "@/components/teams-trial/TeamsTrialSetup";

export const dynamic = "force-dynamic";
export const metadata = { title: "Teams 시험 강의실 | TALKLY 관리자", robots: { index: false } };

export default async function TeamsTrialSetupPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/");

  const admin = createAdminClient();
  const { data: sessions, error } = await admin.from("class_sessions")
    .select("id,scheduled_start,status,is_test,selected_textbook_id,enrollment_id")
    .eq("is_test", true).in("status", ["scheduled","in_progress"])
    .is("ended_at", null)\n    .gt("scheduled_end", new Date(Date.now() - 30 * 60_000).toISOString())\n    .order("scheduled_start", { ascending: false }).limit(60);
  if (error) throw new Error("시험 수업 조회에 실패했습니다.");

  const { data: rooms, error: roomError } = await admin.from("teams_trial_rooms")
    .select("session_id,meeting_url").in("session_id", (sessions || []).map(s => s.id).length
      ? (sessions || []).map(s => s.id) : [-1]);
  return <main style={{ maxWidth: 990, margin: "0 auto", padding: "32px 20px 70px", color: "#172033" }}>
    <p style={{ fontSize: 12, fontWeight: 800, color: "#2563eb" }}>TALKLY · MICROSOFT TEAMS PILOT</p>
    <h1 style={{ fontSize: 27, fontWeight: 850, margin: "6px 0 14px" }}>Teams 시험용 강의실</h1>
    <p style={{ lineHeight: 1.75 }}>
      기존 Zoom 강의실을 변경하지 않고 테스트 수업 하나에 별도의 Teams 회의 링크를 연결합니다.
      영상 영역은 Azure ACS 브라우저 연결 또는 Teams 앱을 사용하고, 교재·채팅은 TALKLY 기능을 활용합니다.
      정규 수업·결제·출석 상태는 이 화면에서 수정되지 않습니다.
    </p>
    <div style={{ display: "flex", gap: 15, flexWrap: "wrap", marginBottom: 20 }}>
      <Link href="/admin/test-classroom" style={{ color: "#2563eb", fontWeight: 700 }}>테스트 수업 생성</Link>
      <Link href="/admin" style={{ color: "#2563eb" }}>관리자 홈으로</Link>
    </div>
    {process.env.AZURE_COMMUNICATION_SERVICES_CONNECTION_STRING
      ? <p role="status" style={{ color: "#065f46" }}>Azure ACS 서버 연결정보가 등록돼 있습니다. 실제 연결은 Teams 회의에서 확인하세요.</p>
      : <p role="status" style={{ color: "#92400e", background: "#fffbeb", padding: 13, borderRadius: 9 }}>
          Azure ACS 연결정보가 아직 등록되지 않았습니다. Teams 앱 링크로 입장할 수 있으며,
          브라우저 내 영상 연결은 Azure ACS 리소스 설정 후 활성화됩니다.
        </p>}
    {roomError && <p role="alert" style={{ color: "#b91c1c" }}>시험용 회의 저장 테이블이 아직 준비되지 않았습니다.</p>}
    <TeamsTrialSetup sessions={(sessions || []).map(s => ({
      id: s.id, start: s.scheduled_start, status: s.status,
      textbookReady: s.selected_textbook_id != null,
    }))} rooms={(rooms || []).map(r => ({ sessionId: r.session_id, url: r.meeting_url }))}/>
  </main>;
}
