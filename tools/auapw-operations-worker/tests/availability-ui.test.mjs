import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';

const source=readFileSync(new URL('../src/availability-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/availability-ui.css',import.meta.url),'utf8');
const initialRequest='0546e178-e7ea-45b3-aa24-85be5e78b8d3';
const plain=value=>JSON.parse(JSON.stringify(value));
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function state(extra={}){return {ok:true,storageReady:true,enabled:true,activatedAt:new Date().toISOString(),eligible:true,canSetAvailability:true,canHeartbeat:true,presence:{online:false,lastSeenAt:null,leaseExpiresAt:null},available:false,online:false,status:'unavailable',revision:0,lastRequestId:null,heartbeatAt:null,leaseExpiresAt:null,leaseSeconds:300,heartbeatSeconds:60,assigned:{leads:2,orders:3,total:5},recentAssignments:1,...extra};}
function opted(extra={}){return state({available:true,online:true,status:'available',revision:1,lastRequestId:initialRequest,heartbeatAt:new Date().toISOString(),leaseExpiresAt:new Date(Date.now()+300000).toISOString(),...extra});}
function receipt(payload,extra={}){const saved=state({available:payload.available,online:payload.available,status:payload.available?'available':'unavailable',revision:payload.expectedRevision+1,lastRequestId:payload.requestId,heartbeatAt:payload.available?new Date().toISOString():null,leaseExpiresAt:payload.available?new Date(Date.now()+300000).toISOString():null});return {ok:true,requestId:payload.requestId,duplicate:false,availability:saved,current:saved,...extra};}
function statusError(status,message='Unavailable'){return Object.assign(new Error(message),{status});}
function harness(responder=()=>state()){
  const nodes=new Map(),calls=[],timers=new Map(),listeners=new Map();let timerId=0;
  const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',checked:false});return nodes.get(selector);};
  const S={user:{id:'sales-fixture',email:'sales@example.invalid',role:'sales'},request:1,meta:{identityMode:'individual account'}};
  const document={hidden:false,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name);}};
  const context=vm.createContext({S,document,Date,Intl,Number,Object,crypto:{randomUUID},console,$:node,esc:escape,
    setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),
    api:async(path,options={})=>{const call={path,method:options.method||'GET',body:options.body?plain(options.body):undefined};calls.push(call);return responder(call,calls.length);},
  });
  vm.runInContext(source+'\nglobalThis.av={AV,S,availabilityMarkup,bindAvailabilityControls,startAvailabilitySession,clearAvailabilitySession,setWorkAvailability,checkWorkAvailability,retryWorkAvailability,heartbeatAvailability,refreshAvailabilitySession,availabilityReceipt,TEAM_PRESENCE,teamPresenceMarkup,bindTeamPresence,clearTeamPresenceView,refreshTeamPresence};',context);
  return {...context.av,node,calls,timers,listeners,document};
}

test('availability card presents confirmed opt-in, online presence and own queue counts accessibly',()=>{
  const h=harness(),html=h.availabilityMarkup(opted());
  for(const text of ['Available for leads and orders','role="switch"','Available and present','Assigned leads','Assigned orders','New assignments · 24h','5 minutes','Turning availability off does not remove work'])assert.ok(html.includes(text),text);
  assert.match(css,/@media\(max-width:480px\)/);assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);assert.doesNotMatch(source,/localStorage|sessionStorage|setInterval/);
});

test('starting a signed-in session renews independent presence without automatically opting in',async()=>{
  const h=harness();await h.startAvailabilitySession();await flush();
  assert.deepEqual(h.calls.map(call=>[call.path,call.method]),[['/api/work/availability','GET'],['/api/work/heartbeat','POST']]);assert.deepEqual(h.calls[1].body,{});assert.equal(h.timers.size,1);assert.equal(h.AV.state.available,false);assert.equal(h.listeners.has('visibilitychange'),true);
});

test('a verified existing opt-in renews presence only while visible and schedules sixty-second heartbeats',async()=>{
  const h=harness(()=>opted());await h.startAvailabilitySession();await flush();
  assert.equal(h.calls.filter(call=>call.path==='/api/work/heartbeat').length,1);assert.deepEqual(h.calls.at(-1).body,{});assert.equal(h.timers.size,1);assert.equal([...h.timers.values()][0].ms,60000);
  h.document.hidden=true;h.listeners.get('visibilitychange')();assert.equal(h.timers.size,0);await h.heartbeatAvailability();assert.equal(h.calls.filter(call=>call.path==='/api/work/heartbeat').length,1);
  h.document.hidden=false;h.listeners.get('visibilitychange')();await flush();assert.equal(h.calls.filter(call=>call.path==='/api/work/heartbeat').length,2);
});

test('binding before starting the heartbeat lifecycle preserves the rendered dashboard card',async()=>{
  const h=harness();h.bindAvailabilityControls(state());const before=h.node('#work-availability-content').innerHTML;await h.startAvailabilitySession();
  assert.ok(h.AV.view);assert.equal(h.node('#work-availability-content').innerHTML,before);
});

test('one explicit toggle sends an immutable revision-bound request and confirms the exact receipt',async()=>{
  const h=harness(call=>receipt(call.body));h.bindAvailabilityControls(state());await h.setWorkAvailability(true);
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].path,'/api/work/availability');assert.equal(h.calls[0].method,'POST');assert.equal(h.calls[0].body.expectedRevision,0);assert.equal(h.calls[0].body.available,true);
  assert.match(h.calls[0].body.requestId,/^[a-f0-9-]{36}$/);assert.equal(h.AV.pending,null);assert.equal(h.AV.state.available,true);assert.match(h.node('#work-availability-content').innerHTML,/preference is now on/);
});

test('pending toggles cannot be duplicated, remain unconfirmed on interruption, and recover via GET only',async()=>{
  let rejectPost,saved;
  const h=harness(call=>{if(call.method==='POST'){saved=receipt(call.body);return new Promise((_resolve,reject)=>{rejectPost=reject;});}return {...saved,duplicate:true};});
  h.bindAvailabilityControls(state());const waiting=h.setWorkAvailability(true);await h.setWorkAvailability(true);assert.equal(h.calls.length,1);assert.equal(Object.isFrozen(h.AV.pending.payload),true);
  rejectPost(new Error('Interrupted'));await waiting;assert.equal(h.AV.pending.phase,'uncertain');assert.equal(h.AV.state.available,false);const id=h.AV.pending.payload.requestId;
  await h.checkWorkAvailability();assert.equal(h.calls.at(-1).path,'/api/work/availability/requests/'+id);assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.equal(h.AV.state.available,true);assert.equal(h.AV.pending,null);
});

test('missing receipt permits a separate same-payload retry but never automatically repeats a toggle',async()=>{
  let posts=0;
  const h=harness(call=>{if(call.method==='GET')throw statusError(404);if(++posts===1)throw new Error('Interrupted');return receipt(call.body);});
  h.bindAvailabilityControls(state());await h.setWorkAvailability(true);const pending=plain(h.AV.pending.payload);await h.checkWorkAvailability();assert.equal(posts,1);assert.equal(h.AV.pending.canRetry,true);
  await h.retryWorkAvailability();assert.deepEqual(h.calls.filter(call=>call.method==='POST').map(call=>call.body),[pending,pending]);assert.equal(h.AV.pending,null);
});

test('a later current preference is displayed instead of an old original receipt setting',async()=>{
  const h=harness(call=>receipt(call.body,{current:state({revision:2,lastRequestId:randomUUID()})}));h.bindAvailabilityControls(state());await h.setWorkAvailability(true);
  assert.equal(h.AV.state.available,false);assert.equal(h.AV.state.revision,2);assert.match(h.node('#work-availability-content').innerHTML,/later availability change is now current/);
});

test('mismatched request, revision or availability is never accepted as a successful toggle',async()=>{
  for(const change of ['request','revision','value']){
    const h=harness(call=>{const result=receipt(call.body);if(change==='request')result.requestId=randomUUID();if(change==='revision')result.availability.revision=4;if(change==='value'){result.availability.available=false;result.availability.online=false;}return result;});
    h.bindAvailabilityControls(state());await h.setWorkAvailability(true);assert.equal(h.AV.state.available,false);assert.equal(h.AV.pending.phase,'uncertain');
  }
});

test('an in-flight old heartbeat cannot re-enable the UI after an explicit unavailable update',async()=>{
  let resolveHeartbeat;
  const h=harness(call=>call.path==='/api/work/heartbeat'?new Promise(resolve=>{resolveHeartbeat=resolve;}):call.method==='POST'?receipt(call.body):opted());
  h.bindAvailabilityControls(opted());h.AV.running=true;const heartbeat=h.heartbeatAvailability();await h.setWorkAvailability(false);assert.equal(h.AV.state.available,false);
  resolveHeartbeat(opted());await heartbeat;assert.equal(h.AV.state.available,false);assert.equal(h.AV.state.revision,2);assert.equal(h.timers.size,1);
});

test('older heartbeat cannot replace newer same-owner status loaded from another tab',async()=>{
  let resolveHeartbeat;
  const h=harness(()=>new Promise(resolve=>{resolveHeartbeat=resolve;}));h.bindAvailabilityControls(opted());h.AV.running=true;const waiting=h.heartbeatAvailability();
  h.bindAvailabilityControls(state({revision:2,lastRequestId:randomUUID()}));resolveHeartbeat(opted());await waiting;
  assert.equal(h.AV.state.available,false);assert.equal(h.AV.state.revision,2);assert.equal(h.timers.size,1);
});

test('revision conflicts disable controls until a deliberate GET refresh, without automatic retry',async()=>{
  const h=harness(call=>call.method==='POST'?Promise.reject(statusError(409,'Changed elsewhere')):opted());h.bindAvailabilityControls(state());await h.setWorkAvailability(true);
  assert.equal(h.AV.pending,null);assert.equal(h.AV.needsRefresh,true);await h.setWorkAvailability(true);assert.equal(h.calls.length,1);
  await h.refreshAvailabilitySession();assert.equal(h.calls.at(-1).method,'GET');assert.equal(h.AV.needsRefresh,false);assert.equal(h.AV.state.available,true);
});

test('hidden pages do not renew while managers can renew presence without enabling work availability',async()=>{
  const h=harness(()=>opted());h.document.hidden=true;await h.startAvailabilitySession();await flush();assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
  h.clearAvailabilitySession();h.document.hidden=false;h.S.user.role='manager';h.bindAvailabilityControls(opted({eligible:false,canSetAvailability:false,status:'ineligible'}));h.AV.running=true;
  await h.heartbeatAvailability();await h.setWorkAvailability(false);assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.equal(h.calls.at(-1).path,'/api/work/heartbeat');
});

test('expired presence is displayed as offline even while the opt-in preference remains true',()=>{
  const h=harness(),html=h.availabilityMarkup(opted({leaseExpiresAt:new Date(Date.now()-1000).toISOString()}));
  assert.match(html,/Available preference · currently offline/);assert.doesNotMatch(html,/Available and present/);
});

test('route changes prevent late availability responses from modifying other workspace HTML',async()=>{
  let complete,payload;
  const h=harness(call=>new Promise(resolve=>{complete=resolve;payload=call.body;}));h.bindAvailabilityControls(state());const waiting=h.setWorkAvailability(true);
  h.S.request++;h.node('#work-availability-content').innerHTML='<p>Different workspace</p>';complete(receipt(payload));await waiting;
  assert.equal(h.node('#work-availability-content').innerHTML,'<p>Different workspace</p>');assert.equal(h.AV.state.available,true);
});

test('logout or owner changes clear timers, listeners and uncertain state and ignore old replies',async()=>{
  let complete,payload;
  const h=harness(call=>new Promise(resolve=>{complete=resolve;payload=call.body;}));h.bindAvailabilityControls(state());const waiting=h.setWorkAvailability(true);
  h.clearAvailabilitySession();h.S.user={id:'other',email:'other@example.invalid',role:'staff'};h.S.request++;h.bindAvailabilityControls(state());const owner=h.AV.owner;
  complete(receipt(payload));await waiting;assert.equal(h.AV.owner,owner);assert.equal(h.AV.state.available,false);assert.equal(h.AV.pending,null);assert.equal(h.timers.size,0);assert.equal(h.listeners.size,0);
});

test('invalid or unavailable data does not present fabricated assignment totals',()=>{
  const h=harness();assert.match(h.availabilityMarkup({ok:true}),/could not be verified/);
  const html=h.availabilityMarkup(state({storageReady:false,status:'storage_unavailable',assigned:{leads:null,orders:null,total:null},recentAssignments:null}));assert.match(html,/Status unavailable/);assert.doesNotMatch(html,/<strong>[1235]<\/strong>/);
  assert.doesNotMatch(h.availabilityMarkup(state({leaseSeconds:'<img src=x>'})),/<img/);
});

test('portal presence remains separate from assignment availability and shared accounts never heartbeat',async()=>{
  const present={online:true,lastSeenAt:new Date().toISOString(),leaseExpiresAt:new Date(Date.now()+300000).toISOString()},h=harness(()=>state({presence:present}));
  assert.match(h.availabilityMarkup(state({presence:present})),/Portal presence · Online/);assert.match(h.availabilityMarkup(state({presence:present})),/Unavailable for new work/);
  await h.startAvailabilitySession();await flush();assert.equal(h.AV.state.available,false);assert.equal(h.calls.filter(call=>call.path==='/api/work/heartbeat').length,1);
  h.clearAvailabilitySession();h.calls.length=0;h.S.user={id:'shared-admin',email:'break-glass@local',role:'admin'};h.bindAvailabilityControls(state({eligible:false,canSetAvailability:false,canHeartbeat:false}));h.AV.running=true;await h.heartbeatAvailability();assert.equal(h.calls.length,0);
  assert.match(h.availabilityMarkup(state({storageReady:false,canHeartbeat:false,presence:{online:null,lastSeenAt:null,leaseExpiresAt:null}})),/Portal presence · Unverified/);
});

function team(extra={}){return {ok:true,storageReady:true,leaseSeconds:300,heartbeatSeconds:60,staff:[{id:'staff-fixture',name:'Test Staff',email:'staff@example.invalid',role:'staff',online:true,lastSeenAt:new Date().toISOString(),lastOpenedAt:null,lastEditedAt:null,viewCount:4}],...extra};}
function admin(h){h.S.user={id:'admin-fixture',name:'Administrator',email:'admin@example.invalid',role:'admin'};h.S.meta.workRouting={canViewTeamPresence:true};}

test('admin presence shows escaped individuals, honest activity counts and explicit refresh time',()=>{
  const h=harness();admin(h);const raw=team();raw.staff[0].name='<img src=x onerror=alert(1)>';raw.staff[0].email='a"b@example.invalid';const html=h.teamPresenceMarkup(raw);
  assert.match(html,/1 online at last refresh/);assert.match(html,/Record opens cover all activity/);assert.match(html,/data-open-module="users"/);assert.match(html,/No recorded activity/);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);assert.match(html,/a&quot;b@example.invalid/);
  h.S.user.email='break-glass@local';assert.match(h.teamPresenceMarkup(team()),/Who is online/);
  h.S.user.role='manager';assert.equal(h.teamPresenceMarkup(team()),'');h.bindTeamPresence(team());assert.equal(h.TEAM_PRESENCE.state,null);
});

test('team presence failures clear unverified staff statuses and allow a deliberate GET refresh',async()=>{
  let fail=true;const h=harness(()=>{if(fail)throw statusError(503,'Presence storage is unavailable.');return team();});admin(h);h.bindTeamPresence(team());await h.refreshTeamPresence();
  assert.equal(h.calls[0].path,'/api/work/team-presence');assert.equal(h.calls[0].method,'GET');assert.equal(h.TEAM_PRESENCE.state,null);assert.match(h.node('#team-presence-content').innerHTML,/Presence storage is unavailable/);assert.doesNotMatch(h.node('#team-presence-content').innerHTML,/Offline|1 online/);
  fail=false;await h.refreshTeamPresence();assert.equal(h.TEAM_PRESENCE.state.staff[0].viewCount,4);assert.equal(h.TEAM_PRESENCE.error,'');
});

test('late team presence cannot render after owner, route or view changes',async()=>{
  for(const change of ['owner','route','view']){
    let finish;const h=harness(()=>new Promise(resolve=>{finish=resolve;}));admin(h);h.bindTeamPresence(team());const pending=h.refreshTeamPresence();
    if(change==='owner')h.S.user.id='different-admin';if(change==='route')h.S.request++;if(change==='view')h.clearTeamPresenceView();h.node('#team-presence-content').innerHTML='New page';finish(team());await pending;assert.equal(h.node('#team-presence-content').innerHTML,'New page');
  }
});

test('team presence rejects malformed activity instead of inventing zeros or offline status',()=>{
  const h=harness();admin(h);for(const change of [raw=>{raw.staff[0].viewCount=null;},raw=>{raw.staff[0].online='yes';},raw=>{raw.staff[0].lastSeenAt='bad';},raw=>{raw.storageReady=false;}]){const raw=team();change(raw);assert.match(h.teamPresenceMarkup(raw),/could not be verified/);}
});
