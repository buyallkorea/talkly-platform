const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = p => fs.readFileSync(path.join(__dirname, "..", p), "utf8");

test("every TALKLY Zoom meeting creator defaults to unmuted, without forced mic autoactivation", () => {
  for (const filename of ["app/api/zoom/create-meeting/route.ts", "app/api/admin/test-classroom/route.ts"]) {
    const source = read(filename);
    assert.match(source, /mute_upon_entry:\s*false/, filename);
    assert.doesNotMatch(source, /mute_upon_entry:\s*true/, filename);
  }
  const legacy = read("app/api/admin/test-classroom/prepare-zoom/route.ts");
  assert.match(legacy, /mute_upon_entry: false/);
  assert.match(legacy, /mute_upon_entry !== false/);
});

test("overdue class notification is recurring, idempotent, admin-only and never ends class", () => {
  const migration = read("supabase/migrations/20261129193000_notify_overdue_class_sessions.sql");
  assert.match(migration, /WHERE type = 'class' AND title = '수업 종료 확인 필요'/);
  assert.match(migration, /s.status = 'in_progress'/);
  assert.match(migration, /s.ended_at IS NULL/);
  assert.match(migration, /interval '30 minutes'/);
  assert.match(migration, /p.role = 'admin'/);
  assert.match(migration, /ON CONFLICT DO NOTHING/);
  assert.match(migration, /'\*\/5 \* \* \* \*'/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public.notify_overdue_class_sessions\(\) FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(migration, /UPDATE public.class_sessions|DELETE FROM public.class_sessions/);
});

test("all admin pages show active overdue warnings without exposing the listing to non-admins", () => {
  const layout = read("app/admin/layout.tsx");
  const sidebar = read("app/admin/AdminSidebar.tsx");
  const component = read("components/admin/AdminOverdueClassAlert.tsx");
  const api = read("app/api/admin/overdue-classes/route.ts");
  assert.match(layout, /<AdminOverdueClassAlert \/>/);
  assert.match(sidebar, /href: "\/admin\/overdue-classes"/);
  assert.match(component, /\/api\/admin\/overdue-classes/);
  assert.match(component, /setInterval\(\(\) => \{ void refresh\(\); \}, 30_000\)/);
  assert.match(api, /profile\?\.role !== "admin"/);
  assert.match(api, /\.eq\("status", "in_progress"\)/);
  assert.match(api, /\.is\("ended_at", null\)/);
  assert.match(api, /OVERDUE_MINUTES = 30/);
});
