"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type OverdueResponse = {
  count?: number;
  sessions?: { id: number; is_test: boolean; scheduled_end: string }[];
  error?: string;
};

/** Always-visible admin warning, even if the admin stays on a different page. */
export default function AdminOverdueClassAlert() {
  const [count, setCount] = useState(0);
  const [firstIds, setFirstIds] = useState<number[]>([]);
  useEffect(() => {
    let mounted = true;
    let pending = false;
    async function refresh() {
      if (document.visibilityState !== "visible" || pending) return;
      pending = true;
      try {
        const response = await fetch("/api/admin/overdue-classes", { cache: "no-store", credentials: "same-origin" });
        if (!response.ok) throw new Error(`Overdue classes check: ${response.status}`);
        const result = await response.json() as OverdueResponse;
        if (mounted) {
          setCount(result.count ?? 0);
          setFirstIds((result.sessions ?? []).slice(0, 4).map(session => session.id));
        }
      } catch (error) {
        // Never clear a previously detected alert on a transient network failure.
        console.warn("[TALKLY] Admin overdue lesson status unavailable", error);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 30_000);
    const onVisibilityChange = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const onOverdueUpdated = () => { void refresh(); };
    window.addEventListener("talkly-overdue-classes-updated", onOverdueUpdated);
    return () => {
      mounted = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("talkly-overdue-classes-updated", onOverdueUpdated);
    };
  }, []);

  if (count === 0) return null;
  return (
    <aside role="alert" aria-live="polite" style={{
      padding: "12px 18px", margin: "12px 18px 0", background: "#fff7ed",
      border: "1px solid #fdba74", borderRadius: 10,
      color: "#7c2d12", display: "flex", alignItems: "center",
      justifyContent: "space-between", gap: 12, flexWrap: "wrap",
    }}>
      <div>
        <strong>수업 종료 확인 필요 · {count}건</strong>
        <div style={{ fontSize: 12, marginTop: 3 }}>
          예정 종료 후 30분 이상 진행 중인 수업입니다{firstIds.length ? ` (#${firstIds.join(", #")}${count > firstIds.length ? " 외" : ""})` : ""}.
          실제 종료 여부를 확인해주세요. 자동으로 종료하거나 회차를 차감하지 않습니다.
        </div>
      </div>
      <Link href="/admin/overdue-classes" style={{
        padding: "8px 13px", borderRadius: 8, background: "#9a3412", color: "#fff",
        fontWeight: 700, whiteSpace: "nowrap", textDecoration: "none", fontSize: 13,
      }}>종료 누락 수업 확인</Link>
    </aside>
  );
}
