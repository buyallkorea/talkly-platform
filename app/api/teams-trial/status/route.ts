import { NextResponse } from "next/server";
import { getTeamsTrialAccess } from "@/lib/teams-trial";

export const runtime = "nodejs";

// Pilot-only state control: never creates/stops a Zoom meeting, or touches
// attendance/lesson credits. Only the assigned test teacher may start/end.
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "잘못된 요청 출처입니다." }, { status: 403 });
  }
  let body: { sessionId?: unknown; action?: unknown };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "요청 데이터 확인 필요" }, { status: 400 }); }
  if (!body || !Number.isSafeInteger(body.sessionId) || Number(body.sessionId) <= 0 ||
      (body.action !== "start" && body.action !== "end")) {
    return NextResponse.json({ error: "수업번호 또는 처리 내용을 확인해주세요." }, { status: 400 });
  }
  const sessionId = Number(body.sessionId);
  const access = await getTeamsTrialAccess(sessionId);
  if (!access || access.profile.role !== "teacher") {
    return NextResponse.json({ error: "담당 테스트 강사만 수업 상태를 변경할 수 있습니다." }, { status: 403 });
  }
  const { data: room } = await access.admin.from("teams_trial_rooms")
    .select("session_id").eq("session_id", sessionId).maybeSingle();
  if (!room) return NextResponse.json({ error: "Teams 시험 회의가 준비되지 않았습니다." }, { status: 409 });

  const now = new Date().toISOString();
  if (body.action === "start") {
    const { data, error } = await access.admin.from("class_sessions")
      .update({ status: "in_progress", started_at: now, updated_at: now })
      .eq("id", sessionId).eq("status", "scheduled").eq("is_test", true)
      .is("started_at", null).is("ended_at", null).gt("scheduled_end", now)
      .select("id,status").maybeSingle();
    if (error || !data) return NextResponse.json({
      error: "이 테스트 수업을 시작할 수 없습니다. 기존 상태 또는 종료시간을 확인해주세요.",
    }, { status: 409 });
  } else {
    const { data, error } = await access.admin.from("class_sessions")
      .update({ status: "completed", ended_at: now, updated_at: now })
      .eq("id", sessionId).eq("status", "in_progress").eq("is_test", true)
      .not("started_at", "is", null).is("ended_at", null)
      .select("id,status").maybeSingle();
    if (error || !data) return NextResponse.json({ error: "테스트 수업 종료 상태를 확인해주세요." }, { status: 409 });
  }
  return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
}
