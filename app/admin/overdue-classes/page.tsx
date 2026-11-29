import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/server-user";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import AdminOverdueClassClose from "@/components/admin/AdminOverdueClassClose";

export const metadata = { title: "종료 누락 수업 | TALKLY 관리자", robots: { index: false } };
export const dynamic = "force-dynamic";

function seoul(value: string) {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(value));
}

export default async function AdminOverdueClassesPage() {
  const db = await createClient();
  const { data: { user } } = await getCurrentUser();
  if (!user) redirect("/login");
  const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") redirect("/");

  const cutoff = new Date(Date.now() - 30 * 60_000).toISOString();
  const { data: classes, error, count } = await createAdminClient()
    .from("class_sessions")
    .select("id,is_test,status,scheduled_start,scheduled_end,started_at", { count: "exact" })
    .eq("status", "in_progress")
    .not("started_at", "is", null)
    .is("ended_at", null)
    .lte("scheduled_end", cutoff)
    .order("scheduled_end", { ascending: false })
    .limit(200);
  if (error) throw new Error("종료 누락 수업을 조회할 수 없습니다.");

  return (
    <div style={{ padding: "8px 0 40px", maxWidth: 1080 }}>
      <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 8 }}>종료 확인이 필요한 수업</h1>
      <p style={{ color: "#475569", lineHeight: 1.7, marginBottom: 16 }}>
        예정 종료시간보다 30분 이상 지났지만 여전히 진행 중으로 기록된 수업입니다.
        5분 간격으로 자동 감지하여 관리자에게 알리며 수업을 임의 종료하지 않습니다.
        테스트 수업은 개별적으로 기록상 종료할 수 있습니다. 정규 수업은 출석·실제 종료시각과 처리 근거를 확인한 후 완료로 종료하세요. 자동 종료나 일괄 처리는 하지 않습니다.
      </p>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
        <Link href="/admin/live-classes" style={{ color: "#1d4ed8", fontWeight: 700 }}>실시간 수업 현황</Link>
        <Link href="/admin/test-classroom" style={{ color: "#1d4ed8", fontWeight: 700 }}>테스트 수업 관리</Link>
      </div>
      <p role="status" style={{ fontWeight: 700, marginBottom: 14 }}>종료 확인 필요: {count ?? classes?.length ?? 0}건</p>
      {!classes?.length ? (
        <p style={{ padding: 20, border: "1px solid #d1fae5", borderRadius: 10, background: "#f0fdf4" }}>종료 확인이 필요한 수업이 없습니다.</p>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {classes.map(session => (
            <article id={`session-${session.id}`} key={session.id}
              style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16, display: "grid", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <strong>수업 #{session.id}</strong>
                <span style={{ fontSize: 12, fontWeight: 700, color: session.is_test ? "#854d0e" : "#991b1b" }}>
                  {session.is_test ? "테스트 수업" : "정규 수업"}
                </span>
                <span style={{ color: "#c2410c", fontWeight: 700 }}>진행 중 상태 잔류</span>
              </div>
              <div style={{ color: "#475569", fontSize: 13, lineHeight: 1.7 }}>
                시작 기록: {session.started_at ? seoul(session.started_at) : "-"} / 예정 종료: {seoul(session.scheduled_end)}
              </div>
              <div style={{ fontSize: 13, color: "#475569" }}>
                실제 참여 여부와 수업 기록을 확인해주세요. 종료 후 해당 수업은 더 이상 이 목록에 표시되지 않습니다.
              </div>
              <AdminOverdueClassClose sessionId={session.id} isTest={session.is_test} scheduledEnd={session.scheduled_end} />
            </article>
          ))}
        </div>
      )}
      {(count ?? 0) > 200 && <p>최초 200건을 표시했습니다. 관리자에게 문의하여 추가 내역을 확인해주세요.</p>}
    </div>
  );
}
