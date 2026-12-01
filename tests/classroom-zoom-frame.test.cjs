const fs=require('node:fs'),vm=require('node:vm'),test=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript');
function load(file,mocks,globals={}){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,console,process,...globals,require:name=>{if(name in mocks)return mocks[name];throw Error('Unexpected import '+name);}});return exports;}
function access(options={}){
 const {role='teacher',uid='teacher',assigned='teacher',external=false,ended=false,status='scheduled',child=true,proof=false,testLesson=true}=options;
 const calls=[];const db={from:table=>{calls.push(table);const data=table==='profiles'?{role,name:'Authenticated name'}:table==='class_sessions'?{id:1,enrollment_id:2,meeting_provider:'zoom',meeting_id:'123456789',teacher_user_id:assigned,is_external_teacher:external,is_test:testLesson,status,ended_at:ended?'2026-01-01':null}:table==='enrollments'?{teacher_user_id:'teacher',student_user_id:'student',child_id:4,is_test:testLesson}:table==='teacher_profiles'?{display_name:'Jennifer'}:table==='children'?(child?{id:4}:null):null;const chain=new Proxy({}, {get:(_,key)=>key==='then'?resolve=>resolve({data,error:null}):()=>chain});return chain;}};
 const helper=load('lib/classroom-zoom-access.ts',{'@/lib/supabase-server':{createClient:async()=>db},'@/lib/server-user':{getCurrentUser:async()=>({data:{user:uid?{id:uid}:null}})},'@/lib/test-classroom-mode':{verifyTestStudentMode:async()=>proof},'next/navigation':{notFound:()=>{throw Error('notFound');},redirect:url=>{throw Error('redirect:'+url);}}});
 return {run:(id=1,student=true)=>helper.getClassroomZoomAccess(id,student),calls};
}
test('independent frame authorizes assigned teacher and derives host/name server-side',async()=>{const r=await access().run();assert.equal(r.hostMode,true);assert.equal(r.userName,'Jennifer');assert.equal(r.meetingNumber,'123456789');});
for(const options of [{uid:'other'},{assigned:'substitute'},{external:true},{role:'student',uid:'other'},{role:'parent',uid:'parent',child:false}])test('frame rejects unrelated viewer '+JSON.stringify(options),async()=>{await assert.rejects(access(options).run(),/notFound/);});
for(const options of [{role:'student',uid:'student'},{role:'parent',uid:'parent'},{role:'admin',uid:'admin'}])test('frame viewer remains participant '+options.role,async()=>{assert.equal((await access(options).run()).hostMode,false);});
test('substitute overrides enrollment teacher and fallback applies only to null assignment',async()=>{assert.equal((await access({uid:'substitute',assigned:'substitute'}).run()).hostMode,true);assert.equal((await access({assigned:null}).run()).hostMode,true);});
test('test-student URL does not grant a host role or unsigned test identity',async()=>{assert.equal((await access({role:'admin',uid:'admin',proof:false}).run()).userName,'Authenticated name');const r=await access({role:'admin',uid:'admin',proof:true}).run();assert.equal(r.userName,'Admin (Test Student)');assert.equal(r.hostMode,false);assert.equal((await access({role:'admin',uid:'admin',proof:true,testLesson:false}).run()).userName,'Authenticated name');});
test('anonymous and invalid/closed frame requests cannot mount Zoom',async()=>{await assert.rejects(access({uid:null}).run(),/redirect:\/login/);for(const id of [0,-1,NaN,1.5])await assert.rejects(access().run(id),/notFound/);for(const status of ['completed','cancelled','held','not_held','no_show'])await assert.rejects(access({status}).run(),/notFound/);await assert.rejects(access({ended:true}).run(),/notFound/);});
test('frame page obtains meeting password only after independent authorization',async()=>{
 let passwords=0;const jsx=(type,props)=>({type,props});
 for(const permitted of [false,true]){const page=load('app/classroom/[sessionId]/zoom/page.tsx',{'../ClassroomZoomEmbed':{default:'Zoom'},'@/lib/classroom-zoom-access':{getClassroomZoomAccess:async()=>{if(!permitted)throw Error('notFound');return {sessionId:1,meetingNumber:'123',hostMode:false,userName:'Student'};}},'@/lib/zoom-meeting-password':{getZoomMeetingPassword:async()=>{passwords++;return 'fixture';}},'react/jsx-runtime':{jsx,jsxs:jsx}}).default;
 if(permitted)assert.equal((await page({params:Promise.resolve({sessionId:'1'}),searchParams:Promise.resolve({})})).type,'main');else {await assert.rejects(page({params:Promise.resolve({sessionId:'1'}),searchParams:Promise.resolve({})}),/notFound/);assert.equal(passwords,0);}}
 assert.equal(passwords,1);
});
test('iframe URL contains only lesson/mode and forwards only its own same-origin share messages',()=>{
 const events={},forwarded=[],layoutMessages=[],frameWindow={postMessage:(data,origin)=>layoutMessages.push({data,origin})};let cleanup,mutation,presenter=false,columns="216px 548px 198px";
 const stage={
  getBoundingClientRect:()=>({width:1024}),
  getAttribute:name=>name==="data-material-mode"?"screen":name==="data-sharing"?"true":name==="data-camera-percent"?"22":String(presenter),
 };
 const component=load('app/classroom/[sessionId]/ClassroomZoomFrame.tsx',{'react':{useRef:()=>({current:{contentWindow:frameWindow,closest:()=>stage,addEventListener(){},removeEventListener(){}}}),useState:()=>[true,()=>{}],useEffect:fn=>{if(fn.toString().includes('currentFrame'))cleanup=fn();}},'react/jsx-runtime':{jsx:(type,props)=>({type,props})}}, {MutationObserver:class{constructor(fn){mutation=fn;}observe(){}disconnect(){}},ResizeObserver:class{observe(){}disconnect(){}},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},window:{getComputedStyle:()=>({gridTemplateColumns:columns}),location:{origin:'https://talkly.test'},addEventListener:(type,fn)=>{events[type]=fn;},removeEventListener:type=>{delete events[type];},dispatchEvent:event=>forwarded.push(event)}}).default;
 const tree=component({sessionId:49,testStudentMode:true});assert.equal(tree.props.src,'/classroom/49/zoom?testMode=student');assert(!/password|signature|zak|meetingNumber/.test(tree.props.src));assert(tree.props.allow.includes('display-capture'));assert(tree.props.allow.includes('microphone'));
 const valid={origin:'https://talkly.test',source:frameWindow,data:{type:'talkly-zoom-share-state',sessionId:49,active:true}};
 events.message({...valid,origin:'https://evil.test'});events.message({...valid,source:{}});events.message({...valid,data:{...valid.data,sessionId:1}});assert.equal(forwarded.length,0);events.message(valid);assert.equal(forwarded[0].detail.active,true);
 events.message({...valid,data:{type:'talkly-zoom-ready',sessionId:49}});assert.equal(layoutMessages[0].data.pixels,216);assert.equal(layoutMessages[1].data.split,true);assert.equal(layoutMessages[1].origin,'https://talkly.test');presenter=true;mutation();assert.equal(layoutMessages[2].data.split,false);
 presenter=false;columns="1024px";mutation();
 assert.equal(layoutMessages[3].data.pixels,1024*.22);
 assert.equal(layoutMessages[4].data.split,true);
 cleanup();assert.equal(events.message,undefined);
});
test('teacher entry CTA is prominent, points to TALKLY classroom, and is disabled for closed lessons',()=>{
 const mocks={'next/link':{default:'Link'},'react/jsx-runtime':{jsx:(type,props)=>({type,props})}};
 const c=load('components/teacher/TeacherClassroomLink.tsx',mocks).default;
 const open=c({sessionId:49,enabled:true});assert.equal(open.props.href,'/classroom/49');assert(open.props.children.includes('Enter Classroom'));assert(open.props.style.minHeight>=44);assert.equal(open.props.style.color,'#ffffff');assert.equal(c({sessionId:49,enabled:false}).type,'span');
});
