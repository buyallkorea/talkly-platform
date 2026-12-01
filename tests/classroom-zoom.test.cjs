const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test'),ts=require('typescript');
const js=ts.transpileModule(fs.readFileSync('app/classroom/[sessionId]/ClassroomZoomEmbed.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function loadHelper(name, globals = {}) {
 const exports = {};
 const code = ts.transpileModule(fs.readFileSync(`lib/${name}.ts`, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
 vm.runInNewContext(code, { exports, ...globals });
 return exports;
}

async function run(hostMode,fail,simulateShare=false,throwAttendees=false) {
 const refs=[],states=[],effects=[],requests=[],calls=[];let refIndex=0;
 const root={parentElement:{clientWidth:190,clientHeight:480,style:{setProperty(){}}},innerHTML:'',querySelector:()=>null};let initialized,resolveDone;
 const done=new Promise(resolve=>resolveDone=resolve);
 const handlers={},shareEvents=[],views=[];let attendees=[];
 const helper=loadHelper("zoom-ui-controls");
 const layout=loadHelper("zoom-layout");
 const client={setViewType:view=>views.push(view),getAttendeeslist:()=>{if(throwAttendees)throw Error("not ready");return attendees;},on:(event,fn)=>{(handlers[event]??=[]).push(fn);},off:(event)=>{delete handlers[event];},init:async options=>{initialized=options;},join:async options=>{calls.push(options);if(fail)throw {errorCode:3008,reason:'Meeting has not started'};},leaveMeeting:async()=>{}};
 const exports={};const timers=[];
 vm.runInNewContext(js,{exports,console,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},MutationObserver:class{observe(){}disconnect(){}},ResizeObserver:class{observe(){} disconnect(){}},document:{querySelector:()=>({dataset:{loaded:'true'}})},fetch:async(url,options)=>{requests.push({url,body:JSON.parse(options.body)});return {ok:true,json:async()=>({success:true,signature:'signed',zak:'host-zak'})};},window:{parent:{postMessage(){}},location:{origin:"https://talkly.test"},addEventListener(){},removeEventListener(){},dispatchEvent:event=>{shareEvents.push(event.detail);},ZoomMtgEmbedded:{createClient:()=>client},setTimeout:callback=>{timers.push(callback);return timers.length;},clearTimeout(){},setInterval(){},clearInterval(){}},require(name){if(name === "@/lib/classroom-language") return require("./helpers/classroom-language.cjs");
  if(name==='@/lib/zoom-layout')return layout;
  if(name==='./ClassroomDevicePreview')return {default:()=>null};
  if(name==='./zoom-layout.css')return {};
  if(name==='@/lib/zoom-ui-controls')return helper;
  if(name==='@/lib/classroom-audio-diagnostics')return {checkClassroomMicrophone:async()=>({ok:true,message:'Microphone works'})};
  if(name==='react/jsx-runtime')return {jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})};
  if(name==='react')return {useRef:value=>{const ref={current:refIndex++===0?root:value};refs.push(ref);return ref;},useState:value=>[value,next=>{states.push(next);if(next==='joined'||next==='waiting'||next==='error')resolveDone();}],useCallback:fn=>fn,useEffect:fn=>effects.push(fn)};
  throw Error(name);
 }});
 exports.default({sessionId:48,meetingNumber:'123456789',password:'fixture',userName:'Admin (Test Student)',hostMode});
 const cleanup=effects.map(effect=>effect());timers[0]();
 await Promise.race([done,new Promise((_,reject)=>setTimeout(()=>reject(Error('Zoom mock timed out')),1000))]);
 if(simulateShare){attendees=[{sharerOn:true}];handlers["peer-share-state-change"].forEach(fn=>fn({action:"Start"}));for(const fn of timers.slice(1))fn();attendees=[];handlers["user-updated"].forEach(fn=>fn({}));}
 cleanup.forEach(fn=>fn?.());
 return {requests,calls,states,initialized,shareEvents,handlers,views};
}
test('admin test participant receives participant signature and never host ZAK',async()=>{
 const r=await run(false);assert.equal(r.requests[0].url,'/api/zoom/sdk-signature');assert.equal(r.requests[0].body.role,0);assert.equal(r.calls[0].zak,undefined);assert(r.states.includes('joining'));assert(r.states.includes('joined'));assert.equal(r.initialized.customize.video.popper.disableDraggable,true);assert.equal(r.initialized.customize.video.viewSizes.default.width, 352);
});
test('assigned host uses host endpoint and includes ZAK',async()=>{const r=await run(true);assert.equal(r.requests[0].url,'/api/zoom/host-auth');assert.equal(r.calls[0].zak,'host-zak');assert(r.states.includes('joined'));});
test('participant waiting for host shows waiting rather than opaque connection failure',async()=>{const r=await run(false,true);assert(r.states.includes('waiting'));assert(!r.states.includes('error'));});

test('SDK share events and cleanup update layout without another signature or meeting join',async()=>{const r=await run(true,false,true);assert(r.shareEvents.some(e=>e.sessionId===48&&e.active===true));assert.equal(r.shareEvents.at(-1).active,false);assert.equal(Object.keys(r.handlers).length,0);assert.equal(r.calls.length,1);assert.equal(r.requests.length,1);assert.equal(r.initialized.customize.sharing.options.hideShareAudioOption,false);});

test('temporary SDK participant lookup failure does not fail the meeting join',async()=>{const r=await run(true,false,false,true);assert(r.states.includes('joined'));assert(!r.states.includes('error'));});

test("receiving a share uses public gallery view without a second join",async()=>{const r=await run(false,false,true);assert(r.views.includes("gallery"));assert.equal(r.calls.length,1);});

test("teacher can open Zoom screen sharing from the toolbar or its More menu", async () => {
 const { activateZoomControlWithOverflow } = loadHelper("zoom-ui-controls", { requestAnimationFrame: callback => callback() });
 const buttons = [];
 function button(attributes, onClick = () => {}) {
  return { getAttribute: key => attributes[key], getClientRects: () => [1], focus() {}, click: onClick };
 }
 let clicks = 0;
 const share = button({ title: "Share Screen (Alt+S)" }, () => { clicks++; });
 const more = button({ "aria-label": "More", "aria-controls": "zoom-more" }, () => { buttons.push(share); });
 const menu = { querySelectorAll: () => buttons };
 const root = {
  isConnected: true,
  querySelectorAll: () => [share],
  ownerDocument: { getElementById: id => id === "zoom-more" ? menu : null },
 };
 const direct = activateZoomControlWithOverflow(root, "share");
 assert.equal(clicks, 1, "direct Share must launch within the teacher's gesture");
 assert.equal(await direct, true);
 root.querySelectorAll = () => [more];
 share.textContent = "Share Screen";
 assert.equal(await activateZoomControlWithOverflow(root, "share"), true);
 assert.equal(clicks, 2);
});

test("the host header shows a single start action label", () => {
 const controls = fs.readFileSync("app/classroom/[sessionId]/ClassSessionControls.tsx", "utf8");
 const start = controls.slice(controls.indexOf('changeStatus(\n                  "start"'), controls.indexOf('className="talkly-session-action end"'));
 assert.equal((start.match(/"Start Class"/g) ?? []).length, 1);
 assert.doesNotMatch(start, /ui\("수업 시작"\)|talkly-session-action-sub/);
});
