import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { validTeamsTrialMeetingLink } from "@/lib/teams-trial";

export const runtime = "nodejs";

// Saving a link never creates a Teams meeting and never changes the Zoom session.
export async function POST(request: Request) {
  if (process.env.TALKLY_ENABLE_TEST_CLASSROOM !== "true") {
    return NextResponse.json({ error: "시험 강의실 기능이 비활성화되어 있습니다." }, { status: 403 });
  }
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "올바르지 않은 요청 출처입니다." }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") {
    return NextResponse.json({ error: "관리자 전용 기능입니다." }, { status: 403 });
  }

  let payload: { sessionId?: unknown; meetingUrl?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "요청 데이터를 확인해주세요." }, { status: 400 });
  }
  if (!payload || !Number.isSafeInteger(payload.sessionId) || Number(payload.sessionId) <= 0 ||
      typeof payload.meetingUrl !== "string" ||
      !validTeamsTrialMeetingLink(payload.meetingUrl.trim())) {
    return NextResponse.json({ error: "테스트 수업번호와 올바른 Teams 회의 URL이 필요합니다." }, { status: 400 });
  }

  const sessionId = Number(payload.sessionId);
  const admin = createAdminClient();
  const { data: session, error: sessionError } = await admin.from("class_sessions")
    .select("id,enrollment_id,is_test,status,ended_at,scheduled_end")
    .eq("id", sessionId).maybeSingle();
  if (sessionError || session?.is_test !== true || session.ended_at ||
      !["scheduled", "in_progress"].includes(session.status) ||\n      Date.parse(session.scheduled_end) <= Date.now() - 30 * 60_000) {
    return NextResponse.json({ error: "시작 전 또는 진행 중인 테스트 수업만 선택할 수 있습니다." }, { status: 409 });
  }
  const { data: enrollment } = await admin.from("enrollments")
    .select("is_test").eq("id", session.enrollment_id).maybeSingle();
  if (enrollment?.is_test !== true) {
    return NextResponse.json({ error: "테스트 수강정보가 아닙니다." }, { status: 409 });
  }

  const { error } = await admin.from("teams_trial_rooms").upsert({
    session_id: sessionId,
    meeting_url: payload.meetingUrl.trim(),
    created_by: user.id,
    updated_at: new Date().toISOString(),
  }, { onConflict: "session_id" });
  if (error) {
    console.error("[TALKLY] Teams test room save failed", error);
    return NextResponse.json({ error: "Teams 시험 링크 저장 실패. 시험용 데이터베이스 구성을 확인해주세요." }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    teacherUrl: `/classroom/${sessionId}/teams-trial`,
    studentUrl: `/classroom/${sessionId}/teams-trial?testMode=student`,
  }, { headers: { "Cache-Control": "no-store" } });
}
