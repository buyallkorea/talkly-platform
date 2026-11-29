import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";

export const runtime = "nodejs";

type CloseRequest = {
  sessionId?: unknown;
  confirm?: unknown;
  attendanceReviewed?: unknown;
  actualEndedAt?: unknown;
  reason?: unknown;
};

const OVERDUE_MS = 30 * 60_000;

async function completeEnrollmentIfFinished(enrollmentId: number) {
  const db = createAdminClient();
  const { data: enrollment, error: enrollmentError } = await db.from("enrollments")
    .select("id,status,is_test").eq("id", enrollmentId).maybeSingle();
  if (enrollmentError || !enrollment) throw new Error("수강정보 확인에 실패했습니다.");
  if (enrollment.is_test || enrollment.status === "completed") return;

  const { data: sessions, error: sessionsError } = await db.from("class_sessions")
    .select("status,ended_at").eq("enrollment_id", enrollmentId).eq("session_kind", "regular");
  if (sessionsError) throw new Error("수강 회차 확인에 실패했습니다.");
  if (!sessions?.length) return;
  const allFinished = sessions.every(s =>
    s.status === "cancelled" || s.status === "no_show" ||
    s.status === "completed" || Boolean(s.ended_at));
  if (!allFinished) return;

  const { error } = await db.from("enrollments")
    .update({ status: "completed", updated_at: new Date().toISOString() })
    .eq("id", enrollmentId).in("status", ["active", "paused", "pending"]);
  if (error) throw new Error("전체 수강 완료 상태 갱신에 실패했습니다.");
}

// Admin-only, deliberately limited to stale, *already started* lessons.
// This updates TALKLY's session record, not the Zoom host meeting or attendance.
export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (!origin || origin !== new URL(request.url).origin) {
      return NextResponse.json({ error: "요청 출처가 올바르지 않습니다." }, { status: 403 });
    }

    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    const { data: profile, error: roleError } = await supabase.from("profiles")
      .select("role").eq("id", user.id).maybeSingle();
    if (roleError || profile?.role !== "admin") {
      return NextResponse.json({ error: "관리자만 종료할 수 있습니다." }, { status: 403 });
    }

    let body: CloseRequest;
    try {
      body = await request.json() as CloseRequest;
    } catch {
      return NextResponse.json({ error: "요청 형식이 올바르지 않습니다." }, { status: 400 });
    }
    if (!body || !Number.isSafeInteger(body.sessionId) ||
        Number(body.sessionId) <= 0 || body.confirm !== true) {
      return NextResponse.json({ error: "수업번호 및 종료 확인을 확인해주세요." }, { status: 400 });
    }
    const sessionId = Number(body.sessionId);
    const admin = createAdminClient();
    const { data: session, error: lookupError } = await admin.from("class_sessions")
      .select("id,enrollment_id,is_test,status,started_at,scheduled_end,ended_at")
      .eq("id", sessionId).maybeSingle();
    if (lookupError || !session) {
      return NextResponse.json({ error: "수업을 찾을 수 없습니다." }, { status: 404 });
    }

    const scheduledMs = Date.parse(session.scheduled_end);
    if (session.status !== "in_progress" || !session.started_at || session.ended_at ||
        !Number.isFinite(scheduledMs) || Date.now() - scheduledMs < OVERDUE_MS) {
      return NextResponse.json(
        { error: "이 수업은 더 이상 종료 확인 대상이 아닙니다. 새로고침 후 상태를 확인해주세요." },
        { status: 409 });
    }

    const { data: enrollment, error: enrollmentError } = await admin.from("enrollments")
      .select("is_test").eq("id", session.enrollment_id).maybeSingle();
    if (enrollmentError || !enrollment || enrollment.is_test !== session.is_test) {
      return NextResponse.json({ error: "테스트/정규 수업 구분을 확인할 수 없습니다." }, { status: 409 });
    }

    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    let endedAt: string;
    if (session.is_test) {
      // For historical test fixtures, use the scheduled end as an explicit
      // *administrative default*, never today (which would inflate durations).
      // This is not a claim about the real Zoom exit or attendance time.
      endedAt = new Date(Math.max(scheduledMs, Date.parse(session.started_at))).toISOString();
    } else {
      if (body.attendanceReviewed !== true || reason.length < 10 || reason.length > 500 ||
          typeof body.actualEndedAt !== "string") {
        return NextResponse.json(
          { error: "정규 수업은 출석 확인, 실제 종료시각 및 처리 사유(10~500자)가 필요합니다." },
          { status: 400 });
      }
      const actualMs = Date.parse(body.actualEndedAt);
      if (!Number.isFinite(actualMs) || actualMs < Date.parse(session.started_at) ||
          actualMs > Date.now()) {
        return NextResponse.json({ error: "실제 종료 시각을 확인해주세요." }, { status: 400 });
      }
      endedAt = new Date(actualMs).toISOString();
    }

    const now = new Date().toISOString();
    const cutoff = new Date(Date.now() - OVERDUE_MS).toISOString();
    const { data: updated, error: updateError } = await admin.from("class_sessions")
      .update({ status: "completed", ended_at: endedAt, updated_at: now })
      .eq("id", sessionId).eq("is_test", session.is_test)
      .eq("status", "in_progress").not("started_at", "is", null)
      .is("ended_at", null).lte("scheduled_end", cutoff)
      .select("id,enrollment_id,is_test,status,ended_at").maybeSingle();
    if (updateError || !updated) {
      return NextResponse.json(
        { error: updateError?.message || "이미 처리되었거나 수업 상태가 변경됐습니다." },
        { status: 409 });
    }

    // Durable administrator-facing record, alongside the existing session.updated_at.
    const summary = updated.is_test
      ? "테스트 수업. 예정 종료시각으로 기록상 종료 처리. 실제 수업 시간·출석 인정 아님."
      : "정규 수업 완료 인정. 관리자 출석 확인 및 실제 종료시각 입력. 사유: " + reason;
    const audit = await admin.from("notifications").insert({
      user_id: user.id, type: "class", title: "관리자 수업 종료 처리",
      message: "관리자 " + user.id + " · 수업 #" + sessionId + " · 종료시각 " + endedAt + " · " + summary,
      related_url: "/admin/overdue-classes?sessionId=" + sessionId,
    });
    let warning: string | null = null;
    if (audit.error) {
      console.error("[TALKLY] overdue close audit notification failed", sessionId, audit.error);
      warning = "수업은 종료됐으나 관리자 처리 이력 알림 저장에 실패했습니다. 운영 담당자에게 확인해주세요.";
    }
    if (!session.is_test) {
      try {
        await completeEnrollmentIfFinished(updated.enrollment_id);
      } catch (error) {
        console.error("[TALKLY] overdue session enrollment completion sync failed", sessionId, error);
        warning = "수업은 종료됐지만 수강 전체 완료 상태의 재확인이 필요합니다.";
      }
    }

    return NextResponse.json({
      success: true, id: updated.id, status: updated.status,
      endedAt: updated.ended_at, warning,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[TALKLY] overdue session close failed", error);
    return NextResponse.json({ error: "수업 종료 처리 중 오류가 발생했습니다." }, { status: 500 });
  }
}
