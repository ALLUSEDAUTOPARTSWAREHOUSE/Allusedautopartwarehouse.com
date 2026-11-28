import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';

const source=readFileSync(new URL('../src/collaboration-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/collaboration-ui.css',import.meta.url),'utf8');
const recordId='fixture-order/one',buyingId='fd3eb460-d5e4-4ed7-97a0-f862d8324501',supportId='8b57f543-6296-4eb1-8456-166b41d96fb7',messageId='c4998d42-b8bc-4c2b-9723-070413e8ba68',time='2026-11-28T22:00:00.000Z';
const plain=value=>JSON.parse(JSON.stringify(value));
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const error=(status,message='Fixture unavailable')=>Object.assign(new Error(message),{status});
function task(extra={}){return {id:buyingId,module:'orders',recordId,department:'buying',status:'queued',assignedTo:'',assignedName:'',revision:1,createdAt:time,updatedAt:time,canUpdate:true,...extra};}
function message(extra={}){return {id:messageId,actorId:'fixture-sales',actorName:'Fixture Sales',actorRole:'sales',body:'Confirmed details for the team.',createdAt:time,...extra};}
function attribution(extra={}){return {platform:'website',label:'Website form',campaign:'',medium:'',origin:'source_record',revision:0,updatedAt:null,...extra};}
function bundle(extra={}){return {ok:true,module:'orders',recordId,record:{id:recordId,customer_name:'Fixture Customer',email:'customer@example.invalid',phone:'+15551234567',workflow_status:'in_progress',workflow_assigned_to:'fixture-sales',workflow_assigned_name:'Fixture Sales',origin:'staging'},activity:{scope:'your_activity',totalOpens:3,lastOpenedAt:time,lastOpenedBy:'Fixture Sales',lastEditedAt:null,lastEditedBy:null,byUser:[]},attribution:attribution(),handoffs:[],messages:[],canCloseDeal:true,canEditAttribution:true,canSendMessage:true,workflowUpdatedAt:time,...extra};}
function settings(extra={}){return {ok:true,revision:0,members:{buying:[],support:[]},staff:[{id:'fixture-staff',name:'Fixture Staff',email:'staff@example.invalid',role:'staff'}],canManage:true,...extra};}
function receipt(payload,extra={}){
  let kind=payload.action||'departments',result,current;
  if(kind==='message'){result=message({body:payload.body});current=bundle({messages:[result]});}
  if(kind==='attribution'){result=attribution({platform:payload.platform,label:payload.platform,campaign:payload.campaign,medium:payload.medium,origin:'staff_recorded',revision:payload.expectedRevision+1,updatedAt:time});current=bundle({attribution:result});}
  if(kind==='handoff'){result=task({id:payload.id,status:payload.status,revision:payload.expectedRevision+1,canUpdate:payload.status!=='completed'});current=bundle({handoffs:[result],canCloseDeal:false});}
  if(kind==='close_deal'){result={handoffs:[task(),task({id:supportId,department:'support'})],workflowStatus:'confirmed'};current=bundle({handoffs:result.handoffs,canCloseDeal:false,record:{...bundle().record,workflow_status:'confirmed'}});}
  if(kind==='departments'){result={revision:payload.expectedRevision+1,members:payload.members};current=settings(result);}
  return {ok:true,requestId:payload.requestId,duplicate:false,kind,result,current,...extra};
}
function harness(responder){
  const nodes=new Map(),calls=[],navigations=[],opened=[],members=[];
  const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',value:'',checked:false,dataset:{},contains:()=>true,focus(){},querySelector:()=>null});return nodes.get(selector);};
  const S={user:{id:'fixture-sales',email:'sales@example.invalid',role:'sales',name:'Fixture Sales'},request:1,meta:{identityMode:'individual account',collaboration:{canRead:true,canManageDepartments:false}}};
  let exported;
  const context=vm.createContext({S,Map,Set,Object,Array,JSON,Intl,Date,Number,URLSearchParams,crypto:{randomUUID},console,$:node,$$:selector=>selector==='[data-collab-member]'?members:[],esc:escape,icon:key=>'<svg data-icon="'+escape(key)+'"></svg>',companyText:String,
    pageHeader:(title,description)=>'<h1>'+escape(title)+'</h1><p>'+escape(description)+'</p>',empty:(title,description)=>'<div>'+escape(title)+' '+escape(description)+'</div>',
    showModal:(title,body,footer)=>{node('#modal-host').innerHTML='<h2>'+escape(title)+'</h2>'+body+(footer||'');},closeModal:()=>{exported.pauseCollaborationModal();node('#modal-host').innerHTML='';},openRecord:(...args)=>opened.push(args),navigate:route=>navigations.push(route),
    api:async(path,options={})=>{const call={path,method:options.method||'GET',body:options.body?plain(options.body):undefined};calls.push(call);if(responder)return responder(call,calls.length);if(path==='/api/collaboration/departments')return settings();if(path.includes('/queues?'))return {ok:true,rows:[task()],total:1,page:1,pageSize:25,departments:['buying','support']};return bundle();},
  });
  vm.runInContext(source+'\nglobalThis.collab={COLLAB,S,renderCollaborationWorkspace,collaborationRecordButton,handleCollaborationRecordAction,clearCollaborationSession,pauseCollaborationView,pauseCollaborationModal,collabRecordSubmit,collabTaskAction,collabSaveDepartments,collabCheck,collabRetry,collabReviewCurrent,collabReceipt};',context);
  exported=context.collab;return {...exported,node,calls,navigations,opened,members};
}
async function open(h){await h.handleCollaborationRecordAction('orders',recordId);return h.COLLAB.modal;}
function admin(h){h.S.user={id:'fixture-admin',email:'admin@example.invalid',role:'admin'};h.S.meta.collaboration.canManageDepartments=true;}

test('department queue reads persisted tasks with explicit filters and exact record actions, without writes',async()=>{
  const h=harness();await h.renderCollaborationWorkspace({view:'queues',params:'department=buying&status=queued',requestId:1});
  assert.equal(h.calls[0].path,'/api/collaboration/queues?department=buying&status=queued&page=1');assert.equal(h.calls[0].method,'GET');const html=h.node('#page').innerHTML;
  for(const label of ['Buying &amp; Support','Department work queue','Waiting for an available department member','data-collaboration-module="orders"','data-collaboration-id="'+recordId+'"'])assert.ok(html.includes(label),label);assert.match(css,/@media\(max-width:480px\)/);assert.doesNotMatch(source,/localStorage|sessionStorage|on(?:click|submit)=['"]/);
});

test('record collaboration renders source evidence, scoped activity and internal conversation honestly',async()=>{
  const h=harness();await open(h);const html=h.node('#modal-host').innerHTML;
  for(const label of ['Fixture Customer','Website form','Your recorded activity','Recorded opens','Close deal &amp; prepare handoff','Confirm close &amp; hand off','does not collect payment','Internal record conversation','does not send email'])assert.ok(html.includes(label),label);
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].path,'/api/collaboration/records/orders/'+encodeURIComponent(recordId));assert.equal(h.calls[0].method,'GET');
});

test('record names, attribution, activity names and internal message bodies are always escaped',async()=>{
  const hostile='<img src=x onerror=alert(1)>',raw=bundle({messages:[message({body:hostile})],attribution:attribution({campaign:hostile}),activity:{...bundle().activity,lastOpenedBy:hostile},record:{...bundle().record,customer_name:hostile}}),h=harness(()=>raw);
  await open(h);assert.match(h.node('#modal-host').innerHTML,/&lt;img/);assert.doesNotMatch(h.node('#modal-host').innerHTML,/<img/);assert.doesNotMatch(h.collaborationRecordButton('orders',{id:'x" onclick="evil'}),/" onclick="/);
});

test('department-only Staff can inspect all permitted fields without a forbidden native drawer link',async()=>{
  const raw=bundle({record:{...bundle().record,workflow_assigned_to:'different-sales-owner',part_details:{description:'<script>unsafe()</script>',quantity:2},full_notes:'First line\nSecond line',optional_value:null},canCloseDeal:false,canEditAttribution:false}),h=harness(()=>raw);h.S.user.role='staff';await open(h);
  const html=h.node('#modal-host').innerHTML;assert.match(html,/View all permitted record fields/);assert.match(html,/First line\nSecond line/);assert.match(html,/part details/);assert.match(html,/&lt;script&gt;unsafe\(\)&lt;\/script&gt;/);assert.match(html,/Not recorded/);assert.doesNotMatch(html,/<script>|data-collab-action="open-record"/);
  h.node('#collaboration-modal').onclick({target:{closest:()=>({dataset:{collabAction:'open-record'}})},preventDefault(){}});assert.equal(h.opened.length,0);assert.ok(h.COLLAB.modal);
  for(const role of ['manager','admin']){const permitted=harness(()=>raw);permitted.S.user.role=role;await open(permitted);assert.match(permitted.node('#modal-host').innerHTML,/data-collab-action="open-record"/);}
  const owner=harness();owner.S.user.role='staff';await open(owner);assert.match(owner.node('#modal-host').innerHTML,/data-collab-action="open-record"/);
});

test('one explicit close action binds the exact workflow snapshot and confirms both saved department tasks',async()=>{
  const h=harness(call=>call.method==='POST'?receipt(call.body):bundle());const modal=await open(h);h.node('#collab-close-note').value='Confirmed engine specification.';await h.collabRecordSubmit(modal,'close_deal');
  const posts=h.calls.filter(call=>call.method==='POST');assert.equal(posts.length,1);assert.equal(posts[0].path,'/api/collaboration/actions');assert.deepEqual({...posts[0].body,requestId:'uuid'},{requestId:'uuid',action:'close_deal',module:'orders',recordId,expectedUpdatedAt:time,note:'Confirmed engine specification.'});assert.equal(h.COLLAB.pending.size,0);assert.equal(modal.bundle.handoffs.length,2);assert.equal(modal.bundle.canCloseDeal,false);assert.match(h.node('#modal-host').innerHTML,/update was saved/);
});

test('closed deals cannot be resubmitted and incomplete handoff receipts are never called saved',async()=>{
  const h=harness(call=>call.method==='POST'?receipt(call.body,{result:{workflowStatus:'confirmed',handoffs:[task()]}}):bundle());const modal=await open(h);await h.collabRecordSubmit(modal,'close_deal');assert.equal(h.COLLAB.pending.size,1);assert.equal([...h.COLLAB.pending.values()][0].phase,'uncertain');assert.doesNotMatch(h.node('#modal-host').innerHTML,/update was saved/);
  const locked=harness(()=>bundle({handoffs:[task(),task({id:supportId,department:'support'})],canCloseDeal:false}));await open(locked);await locked.collabRecordSubmit(locked.COLLAB.modal,'close_deal');assert.equal(locked.calls.length,1);assert.doesNotMatch(locked.node('#modal-host').innerHTML,/Confirm close &amp; hand off/);
});

test('explicit internal messages are revision-independent, bounded and confirmed against the saved body and actor',async()=>{
  const h=harness(call=>call.method==='POST'?receipt(call.body):bundle());const modal=await open(h);h.node('#collab-message-body').value='  Please verify the engine code.  ';await h.collabRecordSubmit(modal,'message');
  const post=h.calls.find(call=>call.method==='POST');assert.equal(post.body.body,'Please verify the engine code.');assert.equal(Object.hasOwn(post.body,'expectedRevision'),false);assert.equal(h.COLLAB.drafts.get(modal.key).body,'');assert.match(h.node('#modal-host').innerHTML,/Please verify the engine code/);assert.equal(h.calls.filter(call=>call.path.includes('email')||call.path.includes('justcall')).length,0);
});

test('an empty or oversized internal message never writes',async()=>{
  for(const text of ['   ','a'.repeat(2001)]){const h=harness();const modal=await open(h);h.node('#collab-message-body').value=text;await h.collabRecordSubmit(modal,'message');assert.equal(h.calls.filter(call=>call.method==='POST').length,0);assert.match(h.node('#collab-message-error').innerHTML,/1–2,000/);}
});

test('source attribution is staff-declared, revision-bound and does not infer paid advertising',async()=>{
  const h=harness(call=>call.method==='POST'?receipt(call.body):bundle());const modal=await open(h);h.node('#collab-platform').value='google_ads';h.node('#collab-campaign').value=' Confirmed campaign ';h.node('#collab-medium').value=' cpc ';await h.collabRecordSubmit(modal,'attribution');const post=h.calls.find(call=>call.method==='POST');
  assert.equal(post.body.expectedRevision,0);assert.equal(post.body.platform,'google_ads');assert.equal(post.body.campaign,'Confirmed campaign');assert.equal(post.body.medium,'cpc');assert.equal(modal.bundle.attribution.origin,'staff_recorded');assert.match(h.node('#modal-host').innerHTML,/Entered by staff/);
});

test('later canonical attribution wins over the original saved revision',async()=>{
  const h=harness(call=>call.method==='POST'?receipt(call.body,{current:bundle({attribution:attribution({platform:'referral',label:'Referral',campaign:'Later update',revision:2})})}):bundle());const modal=await open(h);h.node('#collab-platform').value='website';h.node('#collab-campaign').value='Earlier proposal';h.node('#collab-medium').value='';await h.collabRecordSubmit(modal,'attribution');assert.equal(modal.bundle.attribution.revision,2);assert.equal(h.COLLAB.drafts.get(modal.key).attribution.campaign,'Later update');
});

test('department task controls obey per-task permissions and exact status transitions',async()=>{
  const h=harness(call=>call.method==='POST'?receipt(call.body):bundle({handoffs:[task()],canCloseDeal:false}));const modal=await open(h);await h.collabTaskAction(modal,buyingId,'completed');assert.equal(h.calls.filter(call=>call.method==='POST').length,0);await h.collabTaskAction(modal,buyingId,'in_progress');
  const post=h.calls.find(call=>call.method==='POST');assert.equal(post.body.id,buyingId);assert.equal(post.body.expectedRevision,1);assert.equal(post.body.status,'in_progress');assert.equal(modal.bundle.handoffs[0].revision,2);await h.collabTaskAction(modal,buyingId,'completed');assert.equal(modal.bundle.handoffs[0].canUpdate,false);
  const denied=harness(()=>bundle({handoffs:[task({canUpdate:false})],canCloseDeal:false}));await open(denied);await denied.collabTaskAction(denied.COLLAB.modal,buyingId,'in_progress');assert.equal(denied.calls.length,1);assert.doesNotMatch(denied.node('#modal-host').innerHTML,/Take &amp; start/);
});

test('uncertain saves retain one immutable request and receipt recovery never repeats POST',async()=>{
  let saved;const h=harness(call=>{if(call.method==='POST'){saved=receipt(call.body);throw new Error('Network interrupted');}return call.path.includes('/requests/')?{...saved,duplicate:true}:bundle();});const modal=await open(h);h.node('#collab-message-body').value='Keep this exact message.';await h.collabRecordSubmit(modal,'message');const pending=[...h.COLLAB.pending.values()][0];assert.equal(Object.isFrozen(pending.payload),true);await h.collabRecordSubmit(modal,'message');assert.equal(h.calls.filter(call=>call.method==='POST').length,1);await h.collabCheck(pending);assert.equal(h.COLLAB.pending.size,0);assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.match(h.node('#modal-host').innerHTML,/original update was verified/);
});

test('a missing receipt permits only deliberate retry of the same request and exact payload',async()=>{
  let posts=0;const h=harness(call=>{if(call.method==='POST'){if(++posts===1)throw new Error('Interrupted');return receipt(call.body);}if(call.path.includes('/requests/'))throw error(404);return bundle();});const modal=await open(h);h.node('#collab-message-body').value='One request reference.';await h.collabRecordSubmit(modal,'message');const pending=[...h.COLLAB.pending.values()][0],payload=plain(pending.payload);await h.collabCheck(pending);assert.equal(posts,1);assert.equal(pending.canRetry,true);await h.collabRetry(pending);assert.deepEqual(h.calls.filter(call=>call.method==='POST').map(call=>call.body),[payload,payload]);
});

test('mismatched actor, message, request and record receipts remain uncertain without exposing success',async()=>{
  for(const variant of ['actor','body','request','record']){const h=harness(call=>{if(call.method!=='POST')return bundle();const out=receipt(call.body);if(variant==='actor')out.result.actorId='another-user';if(variant==='body')out.result.body='Different message';if(variant==='request')out.requestId=randomUUID();if(variant==='record')out.current.recordId='different-record';return out;});const modal=await open(h);h.node('#collab-message-body').value='Original message';await h.collabRecordSubmit(modal,'message');assert.equal([...h.COLLAB.pending.values()][0].phase,'uncertain');assert.doesNotMatch(h.node('#modal-host').innerHTML,/update was saved/);}
});

test('revision conflict retains proposed text and requires an explicit current-state read before another save',async()=>{
  const h=harness(call=>call.method==='POST'?Promise.reject(error(409,'Changed by another teammate')):bundle({workflowUpdatedAt:'2026-11-28T22:01:00.000Z'}));const modal=await open(h);h.node('#collab-close-note').value='Keep my note';await h.collabRecordSubmit(modal,'close_deal');const pending=[...h.COLLAB.pending.values()][0];assert.equal(pending.rejected,true);await h.collabReviewCurrent(pending);assert.equal(h.COLLAB.pending.size,0);assert.equal(h.COLLAB.drafts.get(modal.key).note,'Keep my note');assert.equal(modal.bundle.workflowUpdatedAt,'2026-11-28T22:01:00.000Z');assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.match(h.node('#modal-host').innerHTML,/typed proposal has been retained/);
});

test('closed modal and changed route cannot be reopened by a late record read or save',async()=>{
  let resolve;const h=harness(()=>new Promise(done=>{resolve=done;}));const read=h.handleCollaborationRecordAction('orders',recordId);h.pauseCollaborationModal();h.node('#modal-host').innerHTML='';resolve(bundle());await read;assert.equal(h.node('#modal-host').innerHTML,'');
  let finish,captured;const saved=harness(call=>call.method==='POST'?new Promise(done=>{captured=call.body;finish=done;}):bundle());const modal=await open(saved);saved.node('#collab-message-body').value='Pending message';const post=saved.collabRecordSubmit(modal,'message');saved.pauseCollaborationView();saved.S.request++;saved.node('#modal-host').innerHTML='';finish(receipt(captured));await post;assert.equal(saved.node('#modal-host').innerHTML,'');assert.equal(saved.COLLAB.pending.size,0);
});

test('late denial from an old record does not clear a newly opened record',async()=>{
  let reject;const h=harness(call=>call.path.includes('old-record')?new Promise((_resolve,fail)=>{reject=fail;}):bundle());const old=h.handleCollaborationRecordAction('orders','old-record');await open(h);const html=h.node('#modal-host').innerHTML;reject(error(403));await old;assert.equal(h.node('#modal-host').innerHTML,html);assert.equal(h.COLLAB.modal.id,recordId);
});

test('access loss clears current internal content, pending state and draft text',async()=>{
  const h=harness(call=>call.method==='POST'?Promise.reject(error(403,'Assignment changed')):bundle({messages:[message()]}));const modal=await open(h);h.node('#collab-message-body').value='Private message';await h.collabRecordSubmit(modal,'message');assert.equal(h.COLLAB.pending.size,0);assert.equal(h.COLLAB.drafts.size,0);assert.equal(h.COLLAB.modal,null);assert.match(h.node('#modal-host').innerHTML,/no longer available/);assert.doesNotMatch(h.node('#modal-host').innerHTML,/Private message|Confirmed details/);
});

test('owner and role changes ignore old saves and clear all retained state on explicit session reset',async()=>{
  let finish,payload;const h=harness(call=>call.method==='POST'?new Promise(resolve=>{finish=resolve;payload=call.body;}):bundle());const modal=await open(h);h.node('#collab-message-body').value='Private old owner';const pending=h.collabRecordSubmit(modal,'message');h.clearCollaborationSession();h.S.user={id:'other-owner',email:'other@example.invalid',role:'staff'};await open(h);const fresh=h.COLLAB.modal;finish(receipt(payload));await pending;assert.equal(h.COLLAB.modal,fresh);assert.equal(h.COLLAB.pending.size,0);assert.doesNotMatch(h.node('#modal-host').innerHTML,/Private old owner/);
});

test('administrator membership matrix persists exact checked active Staff selections at one revision',async()=>{
  const h=harness(call=>call.method==='POST'?receipt(call.body):settings());admin(h);await h.renderCollaborationWorkspace({view:'settings'});h.members.push({dataset:{collabMember:'fixture-staff',department:'buying'},checked:true},{dataset:{collabMember:'fixture-staff',department:'support'},checked:true});await h.collabSaveDepartments(h.COLLAB.view);
  const post=h.calls.find(call=>call.method==='POST');assert.equal(post.path,'/api/collaboration/departments');assert.deepEqual(post.body.members,{buying:['fixture-staff'],support:['fixture-staff']});assert.equal(post.body.expectedRevision,0);assert.equal(h.COLLAB.settings.revision,1);assert.equal(h.COLLAB.pending.size,0);assert.match(h.node('#page').innerHTML,/latest current state/);
});

test('shared-key administrators may manage departments but other roles cannot access settings',async()=>{
  const adminView=harness();admin(adminView);adminView.S.user.email='break-glass@local';await adminView.renderCollaborationWorkspace({view:'settings'});assert.equal(adminView.calls.length,1);
  for(const role of ['sales','staff','manager']){const h=harness();h.S.user.role=role;h.S.meta.collaboration.canManageDepartments=true;await h.renderCollaborationWorkspace({view:'settings'});assert.equal(h.calls.length,0);assert.match(h.node('#page').innerHTML,/requires administrator access/);}
});

test('ineligible membership is displayed and must be deliberately removed instead of silently dropped',async()=>{
  const h=harness(()=>settings({members:{buying:['former-staff'],support:[]}}));admin(h);await h.renderCollaborationWorkspace({view:'settings'});assert.match(h.node('#page').innerHTML,/Unavailable Staff account/);h.members.push({dataset:{collabMember:'former-staff',department:'buying'},checked:true});await h.collabSaveDepartments(h.COLLAB.view);assert.equal(h.calls.filter(call=>call.method==='POST').length,0);assert.match(h.node('#collab-settings-error').innerHTML,/Remove unavailable accounts/);
});

test('department conflict retains selections while loading the latest revision for explicit review',async()=>{
  let reads=0;const h=harness(call=>call.method==='POST'?Promise.reject(error(409)):settings({revision:reads++?2:0,members:{buying:[],support:reads>1?['fixture-staff']:[]}}));admin(h);await h.renderCollaborationWorkspace({view:'settings'});h.members.push({dataset:{collabMember:'fixture-staff',department:'buying'},checked:true});await h.collabSaveDepartments(h.COLLAB.view);const pending=h.COLLAB.pending.get('departments');await h.collabReviewCurrent(pending);assert.equal(h.COLLAB.settings.revision,2);assert.deepEqual(plain(h.COLLAB.settingsDraft),{buying:['fixture-staff'],support:[]});assert.match(h.node('#page').innerHTML,/proposed selections are retained/);
});

test('invalid filters and mismatched current record bundles fail before any write',async()=>{
  const h=harness();await h.renderCollaborationWorkspace({view:'queues',params:'status=anything'});assert.equal(h.calls.length,0);
  const invalid=harness(()=>bundle({recordId:'wrong-record'}));await open(invalid);assert.match(invalid.node('#modal-host').innerHTML,/could not be verified/);assert.equal(invalid.calls.filter(call=>call.method==='POST').length,0);
});
