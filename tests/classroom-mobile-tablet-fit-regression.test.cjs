const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("mobile-only quick navigation preserves three desktop classroom panes", () => {
  const page = read("app/classroom/[sessionId]/page.tsx");
  const stage = read("app/classroom/[sessionId]/ClassroomMaterialStage.tsx");
  const chat = read("app/classroom/[sessionId]/ClassroomChat.tsx");

  assert.match(page, /className="talkly-classroom-mobile-nav"/);
  for (const anchor of ["talkly-classroom-video", "talkly-classroom-textbook", "talkly-classroom-chat"]) {
    assert.match(page, new RegExp('href="#' + anchor + '"'));
  }
  assert.match(chat, /id="talkly-classroom-chat"/);
  assert.match(page, /@media \(max-width: 640px\) \{[\s\S]*?\.talkly-classroom-mobile-nav/);
  assert.match(page, /grid-template-columns: minmax\(0, 2fr\) minmax\(0, 5fr\) minmax\(0, 3fr\)/);
  assert.match(stage, /talkly-classroom-layout-v1/);
  assert.match(stage, /\[22, 58, 20\]/);
});

test("only landscape touch tablets use the narrow-width three-pane override", () => {
  const page = read("app/classroom/[sessionId]/page.tsx");
  assert.match(page, /@media \(min-width: 900px\) and \(max-width: 1050px\) and \(orientation: landscape\)/);
  assert.match(page, /@media \(min-width:900px\) and \(pointer:coarse\) and \(orientation:landscape\)/);
  assert.match(page, /@media \(orientation: portrait\) and \(pointer: coarse\) and \(min-width: 1051px\)/);
  assert.match(page, /grid-template-columns: minmax\(0, 1fr\)/);
});

test("Zoom app return uses a compact placeholder without altering embedded Zoom controls", () => {
  const responsive = read("app/classroom/[sessionId]/ClassroomResponsiveZoom.tsx");
  const page = read("app/classroom/[sessionId]/page.tsx");
  assert.match(responsive, /view === "external"/);
  assert.match(responsive, /panel\.classList\.toggle\("talkly-classroom-video-external"/);
  assert.match(responsive, /panel\.classList\.remove\("talkly-classroom-video-external"\)/);
  assert.match(page, /talkly-classroom-video-external/);
  assert.match(responsive, /<div ref=\{iframeWrapperRef\} className="talkly-zoom-desktop-embed">\{children\}<\/div>/);
});

test("new fit-to-viewport control does not change the existing zoom defaults or Fit reset", () => {
  const textbook = read("app/classroom/[sessionId]/ClassroomTextbookPanelClient.tsx");
  assert.match(textbook, /function fitPageToViewport\(\)/);
  assert.match(textbook, /image\.naturalWidth/);
  assert.match(textbook, /image\.naturalHeight/);
  assert.match(textbook, /onClick=\{fitPageToViewport\}/);
  assert.match(textbook, /화면에 맞춤/);
  assert.match(textbook, /function fitToScreen\(\) \{\s*setZoom\(100\)/);
  assert.match(textbook, /value === 100 \? 120 : value/);
  assert.match(textbook, /const MIN_ZOOM = 60/);
  assert.match(textbook, /const MAX_ZOOM = 180/);
});
