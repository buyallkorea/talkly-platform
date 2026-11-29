import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

const OVERDUE_MINUTES = 30;

// Read-only endpoint for a continuously updating alert on all admin pages.
// Actual durable notifications are written independently by pg_cron.
export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
    }
    const { data: profile, error: profileError } = await supabase
      .from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError || profile?.role !== "admin") {
      return NextResponse.json({ error: "관리자 권한이 필요합니다." }, { status: 403 });
    }

    const cutoff = new Date(Date.now() - OVERDUE_MINUTES * 60_000).toISOString();
    const { data, count, error } = await createAdminClient()
      .from("class_sessions")
      .select("id,is_test,status,scheduled_start,scheduled_end,started_at", { count: "exact" })
      .eq("status", "in_progress")
      .not("started_at", "is", null)
      .is("ended_at", null)
      .lte("scheduled_end", cutoff)
      .order("scheduled_end", { ascending: true })
      .limit(25);
    if (error) throw error;
    return NextResponse.json({ count: count ?? data?.length ?? 0, sessions: data ?? [], thresholdMinutes: OVERDUE_MINUTES },
      { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error) {
    console.error("[TALKLY] Could not read overdue classes", error);
    return NextResponse.json({ error: "수업 종료 누락 정보를 확인할 수 없습니다." }, { status: 500 });
  }
}
