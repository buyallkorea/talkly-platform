const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const file = name => fs.readFileSync(path.join(__dirname, "..", name), "utf8");

test("Teams pilot is isolated from Zoom production classroom and uses existing materials and chat", () => {
  const room = file("app/classroom/[sessionId]/teams-trial/page.tsx");
  const normal = file("app/classroom/[sessionId]/page.tsx");
  assert.match(room, /getTeamsTrialAccess\(sessionId\)/);
  assert.match(room, /<ClassroomTextbookPanel/);
  assert.match(room, /<ClassroomChat/);
  assert.match(room, /<TeamsTrialVideo/);
  assert.match(normal, /<ClassroomZoomFrame/);
  assert.match(normal, /<ClassroomMaterialStage/);
  assert.doesNotMatch(room, /<ClassroomZoomFrame/);
});

test("admin-only link assignment rejects arbitrary URLs and real lessons", () => {
  const api = file("app/api/admin/teams-trial/route.ts");
  const helper = file("lib/teams-trial.ts");
  assert.match(api, /request\.headers\.get\("origin"\)/);
  assert.match(api, /profile\?\.role !== "admin"/);
  assert.match(api, /session\?\.is_test !== true/);
  assert.match(api, /enrollment\?\.is_test !== true/);
  assert.match(api, /validTeamsTrialMeetingLink/);
  assert.match(helper, /url\.hostname\.toLowerCase\(\) === "teams.microsoft.com"/);
  assert.doesNotMatch(api, /\.from\("class_sessions"\)\.update/);
});

test("Azure tokens only issued to authorized test classroom accounts, no secrets in client", () => {
  const api = file("app/api/teams-trial/token/route.ts");
  const code = file("components/teams-trial/TeamsTrialVideo.tsx");
  assert.match(api, /getTeamsTrialAccess\(sessionId\)/);
  assert.match(api, /verifyTestStudentMode\(sessionId\)/);
  assert.match(api, /AZURE_COMMUNICATION_SERVICES_CONNECTION_STRING/);
  assert.match(api, /createUserAndToken\(\["voip"\]/);
  assert.match(api, /"Cache-Control": "private, no-store"/);
  assert.doesNotMatch(code, /AZURE_COMMUNICATION_SERVICES_CONNECTION_STRING/);
  assert.match(code, /import\("@azure\/communication-calling"\)/);
  assert.match(code, /call\.startScreenSharing\(\)/);
});

test("Teams trial room storage has RLS and no authenticated access", () => {
  const sql = file("supabase/migrations/20261130193000_create_teams_trial_rooms.sql");
  assert.match(sql, /create table if not exists public\.teams_trial_rooms/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public\.teams_trial_rooms from public, anon, authenticated/);
  assert.match(file("app/admin/test-classroom/page.tsx"), /href="\/admin\/teams-trial"/);
});
