"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type MenuItem = {
  label: string;
  href: string;
  exact?: boolean;
};

type MenuGroup = {
  title: string;
  items: MenuItem[];
};

const menuGroups: MenuGroup[] = [
  {
    title: "운영 현황",
    items: [
      {
        label: "대시보드",
        href: "/admin",
        exact: true,
      },
      {
        label: "수업 캘린더",
        href: "/admin/calendar",
        exact: true,
      },
      {
        label: "실시간 수업 현황",
        href: "/admin/live-classes",
      },
      {
        label: "종료 확인 필요",
        href: "/admin/overdue-classes",
      },
    ],
  },
  {
    title: "회원 관리",
    items: [
      {
        label: "학부모 관리",
        href: "/admin/parents",
      },
      {
        label: "학생 관리",
        href: "/admin/students",
      },
      {
        label: "강사 관리",
        href: "/admin/teachers",
      },
      {
        label: "학생 계정 연결",
        href: "/admin/student-links",
      },
    ],
  },
  {
    title: "수강 관리",
    items: [
      {
        label: "수강 가능 일정",
        href: "/admin/enrollment-options",
      },
      {
        label: "수강 신청 관리",
        href: "/admin/enrollment-requests",
      },
      {
        label: "전체 수강 관리",
        href: "/admin/enrollments",
      },
      {
        label: "수강신청 설정",
        href: "/admin/enrollment-settings",
      },
      { label: "수강료·결제관리", href: "/admin/tuition-payments" },
      {
        label: "토스 테스트 결제",
        href: "/admin/payment-test",
      },
    ],
  },
  {
    title: "수업 운영",
    items: [
      { label: "학습 평가", href: "/admin/evaluations" },
      { label: "강사 수업시간 보고서", href: "/admin/payroll" },
      { label: "강사 전달사항", href: "/admin/teacher-messages" },
      {
        label: "결석 신청 관리",
        href: "/admin/class-holds",
      },
      {
        label: "테스트 수업",
        href: "/admin/test-classroom",
      },
      {
        label: "오늘 수업",
        href: "/admin/calendar",
        exact: true,
      },
      {
        label: "주간 수업",
        href: "/admin/calendar/week",
      },
      {
        label: "월간 수업",
        href: "/admin/calendar/month",
      },
    ],
  },
  {
    title: "레벨테스트",
    items: [
      {
        label: "레벨테스트 관리",
        href: "/admin/level-tests",
      },
      {
        label: "AI 문제은행",
        href: "/admin/level-test-questions",
      },
    ],
  },
  {
    title: "교육 콘텐츠",
    items: [
      {
        label: "커리큘럼 관리",
        href: "/admin/curriculum",
      },
      {
        label: "교재 관리",
        href: "/admin/textbooks",
        exact: true,
      },
      {
        label: "교재 등록",
        href: "/admin/textbooks/new",
        exact: true,
      },
    ],
  },
  {
    title: "AI 서비스",
    items: [
      {
        label: "AI 수업 분석 테스트",
        href: "/admin/ai-transcription-test",
      },
    ],
  },
];

function isActivePath(
  pathname: string,
  item: MenuItem
) {
  if (item.exact) {
    return pathname === item.href;
  }

  return (
    pathname === item.href ||
    pathname.startsWith(
      `${item.href}/`
    )
  );
}

export default function AdminSidebar() {
  const pathname =
    usePathname();

  return (
    <aside className="talkly-admin-sidebar">
      <Link
        href="/admin"
        className="talkly-admin-brand"
      >
        <span className="talkly-admin-brand-main">
          TALKLY
        </span>

        <span className="talkly-admin-brand-badge">
          ADMIN
        </span>

        <span className="talkly-admin-brand-sub">
          토클리 통합 관리자
        </span>
      </Link>

      <nav className="talkly-admin-nav">
        {menuGroups.map(
          (group) => (
            <section
              key={group.title}
              className="talkly-admin-nav-group"
            >
              <div className="talkly-admin-nav-title">
                {group.title}
              </div>

              <div className="talkly-admin-nav-items">
                {group.items.map(
                  (item) => {
                    const active =
                      isActivePath(
                        pathname,
                        item
                      );

                    return (
                      <Link
                        key={
                          item.href
                        }
                        href={
                          item.href
                        }
                        className={
                          active
                            ? "talkly-admin-nav-link talkly-admin-nav-link-active"
                            : "talkly-admin-nav-link"
                        }
                      >
                        {
                          item.label
                        }
                      </Link>
                    );
                  }
                )}
              </div>
            </section>
          )
        )}
      </nav>

      <div className="talkly-admin-sidebar-footer">
        <div className="talkly-admin-sidebar-note">
          TALKLY 운영관리
        </div>

        <div className="talkly-admin-sidebar-note-sub">
          수강 · 수업 · 회원 · AI 통합
        </div>
      </div>
    </aside>
  );
}