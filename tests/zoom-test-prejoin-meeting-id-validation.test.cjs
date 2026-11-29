const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const file = fs.readFileSync(path.join(__dirname, "../app/api/admin/test-classroom/prepare-zoom/route.ts"), "utf8");

test("authorized legacy test meeting uses a numeric Zoom meeting ID", () => {
  const line = file.split("\n").find(line => line.includes("session.meeting_id ||"));
  assert.ok(line, "expected Zoom meeting validation in test class endpoint");
  assert.match(line, /!\/\^\\d\{9,14\}\$\/\.test/);
  assert.doesNotMatch(line, /!\/\^\\\\d\{9,14\}\$\/\.test/);
  assert.equal(/^\d{9,14}$/.test("12345678901"), true);
  assert.equal(/^\d{9,14}$/.test("meeting-12345678901"), false);
});
