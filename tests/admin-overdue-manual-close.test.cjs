const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("overdue administrator close API validates origin, auth, role and explicit approval", () => {
  const api = read("app/api/admin/overdue-classes/close/route.ts");
  assert.match(api, /export async function POST\(request: Request\)/);
  assert.match(api, /request\.headers\.get\("origin"\)/);
  assert.match(api, /supabase\.auth\.getUser\(\)/);
  assert.match(api, /profile\?\.role !== "admin"/);
  assert.match(api, /body\.confirm !== true/);
  assert.match(api, /Number\.isSafeInteger\(body\.sessionId\)/);
  assert.match(api, /Date\.now\(\) - scheduledMs < OVERDUE_MS/);
});

test("overdue closure changes only a previously started and unclosed lesson, never attendance", () => {
  const api = read("app/api/admin/overdue-classes/close/route.ts");
  assert.match(api, /\.eq\("status", "in_progress"\)\.not\("started_at", "is", null\)/);
  assert.match(api, /\.is\("ended_at", null\)\.lte\("scheduled_end", cutoff\)/);
  assert.match(api, /status: "completed", ended_at: endedAt, updated_at: now/);
  assert.match(api, /\.eq\("is_test", session\.is_test\)/);
  assert.doesNotMatch(api, /from\("attendance"\)\s*\.update/);
  assert.doesNotMatch(api, /delete\(/i);
});

test("overdue test closure preserves realistic timestamps and regular close requires attendance review", () => {
  const api = read("app/api/admin/overdue-classes/close/route.ts");
  const ui = read("components/admin/AdminOverdueClassClose.tsx");
  assert.match(api, /Math\.max\(scheduledMs, Date\.parse\(session\.started_at\)\)/);
  assert.match(api, /body\.attendanceReviewed !== true/);
  assert.match(api, /reason\.length < 10/);
  assert.match(api, /actualMs < Date\.parse\(session\.started_at\)/);
  assert.match(api, /actualMs > Date\.now\(\)/);
  assert.match(ui, /type="datetime-local"/);
  assert.match(ui, /출석 및 실제 수업 진행 여부를 확인했습니다/);
  assert.match(ui, /종료시각은 예정 종료시각을 기준으로 저장/);
});

test("admin page has per-lesson action, confirmation and immediate alert refresh", () => {
  const page = read("app/admin/overdue-classes/page.tsx");
  const ui = read("components/admin/AdminOverdueClassClose.tsx");
  const banner = read("components/admin/AdminOverdueClassAlert.tsx");
  assert.match(page, /<AdminOverdueClassClose sessionId=\{session\.id\}/);
  assert.match(ui, /onSubmit=\{submit\}/);
  assert.match(ui, /disabled=\{busy \|\| !confirmed/);
  assert.match(ui, /router\.refresh\(\)/);
  assert.match(ui, /window\.dispatchEvent\(new Event\("talkly-overdue-classes-updated"\)\)/);
  assert.match(banner, /window\.addEventListener\("talkly-overdue-classes-updated"/);
  assert.match(page, /\.lte\("scheduled_end", cutoff\)/);
});

test("classroom Zoom and existing session end endpoint are unmodified by the admin tool", () => {
  const api = read("app/api/admin/overdue-classes/close/route.ts");
  assert.doesNotMatch(api, /endZoomMeeting\(|api\.zoom\.us\/v2\/meetings|mute_upon_entry/);
  assert.match(api, /completeEnrollmentIfFinished\(updated\.enrollment_id\)/);
  assert.match(api, /from\("notifications"\)\.insert/);
});
