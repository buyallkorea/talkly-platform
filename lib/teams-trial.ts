import "server-only";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";

export function validTeamsTrialMeetingLink(raw: string): boolean {
  if (typeof raw !== "string" || raw.length < 35 || raw.length > 4096) return false;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" &&
      url.hostname.toLowerCase() === "teams.microsoft.com" &&
      (url.pathname.startsWith("/l/meetup-join/") || url.pathname.startsWith("/meet/")) &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}

export async function getTeamsTrialAccess(sessionId: number) {
  if (process.env.TALKLY_ENABLE_TEST_CLASSROOM !== "true") return null;
  if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return null;

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return null;
  const { data: profile, error: roleError } = await supabase.from("profiles")
    .select("role,name").eq("id", user.id).maybeSingle();
  if (roleError || !profile || !["admin", "teacher"].includes(profile.role)) return null;

  const admin = createAdminClient();
  const { data: session, error: sessionError } = await admin.from("class_sessions")
    .select("id,enrollment_id,is_test,status,ended_at,started_at,teacher_user_id,selected_textbook_id,lesson_number,scheduled_end")
    .eq("id", sessionId).maybeSingle();
  if (sessionError || session?.is_test !== true ||
      !["scheduled", "in_progress"].includes(session.status) || session.ended_at ||\n      Date.parse(session.scheduled_end) <= Date.now() - 30 * 60_000) return null;
  const { data: enrollment, error: enrollmentError } = await admin.from("enrollments")
    .select("id,is_test,teacher_user_id").eq("id", session.enrollment_id).maybeSingle();
  if (enrollmentError || enrollment?.is_test !== true) return null;
  if (profile.role === "teacher" &&
      (session.teacher_user_id || enrollment.teacher_user_id) !== user.id) return null;
  return { user, profile, session, enrollment, admin };
}
