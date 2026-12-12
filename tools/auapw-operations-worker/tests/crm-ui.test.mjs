import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';

const source=readFileSync(new URL('../src/crm-ui.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/crm-ui.css',import.meta.url),'utf8');
const recordId='a395b3ee-f918-48f4-a470-273ec2801131',taskId='82514522-d554-4219-9046-39e31d1347b1';
const plain=value=>JSON.parse(JSON.stringify(value));
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function preferences(extra={}){return {emailClient:'system',displayName:'Fixture Agent',signature:'Fixture Agent\nAUAPW',justcallEmail:'agent@example.invalid',justcallLine:'Sales line',...extra};}
function settings(extra={}){return {ok:true,storageReady:true,revision:0,preferences:preferences(),updatedAt:null,connections:{justcall:{dialerReady:true,apiConnected:false},email:{composeReady:true,inboxConnected:false}},officialLinks:{justcallDialer:'https://app.justcall.io/dialer',gmailInbox:'https://mail.google.com/mail/u/0/#inbox',outlookInbox:'https://outlook.office.com/mail/'},canManageTeam:false,...extra};}
function followup(extra={}){return {id:taskId,module:'leads',recordId,kind:'call',title:'Call about fitment',note:'Confirm the vehicle details.',dueAt:'2026-11-29T12:30:00.000Z',status:'open',revision:1,createdAt:'2026-11-28T20:00:00.000Z',updatedAt:'2026-11-28T20:00:00.000Z',overdue:false,...extra};}
function record(extra={}){return {id:recordId,name:'Fixture Customer',email:'customer@example.invalid',phone:'+15551234567',year:2018,make:'Fixture Make',model:'Fixture Model',part_description:'Engine',status:'new',origin:'staging',workflow_status:'in_progress',workflow_assigned_to:'fixture-sales',...extra};}
function crmData(extra={}){return {ok:true,storageReady:true,scope:'assigned_to_you',asOf:'2026-11-28T20:00:00Z',period:{key:'all',dateField:'due_at'},followups:{rows:[followup()],total:1,page:1,pageSize:25},settings:settings(),...extra};}
function taskReceipt(payload,extra={}){const row=followup({...Object.fromEntries(Object.entries(payload).filter(([key])=>['kind','title','note','dueAt','status'].includes(key))),revision:payload.expectedRevision+1});return {ok:true,requestId:payload.requestId,duplicate:false,followup:row,currentFollowup:row,...extra};}
function settingsReceipt(payload,extra={}){const value=settings({revision:payload.expectedRevision+1,preferences:payload.preferences,updatedAt:'2026-11-28T20:01:00Z'});return {ok:true,requestId:payload.requestId,duplicate:false,settings:value,currentSettings:value,...extra};}
function tagList(tags=[]){return {ok:true,scope:'assigned_to_you',tags};}
function statusError(status,message='Fixture unavailable'){return Object.assign(new Error(message),{status});}
function harness(responder){
  const nodes=new Map(),calls=[],navigations=[],notices=[],copies=[];
  const node=selector=>{if(!nodes.has(selector))nodes.set(selector,{innerHTML:'',textContent:'',value:'',dataset:{},remove(){this.removed=true;},focus(){this.focused=true;}});return nodes.get(selector);};
  const S={user:{id:'fixture-sales',email:'agent@example.invalid',role:'sales'},request:1,meta:{identityMode:'individual account'}};
  const defaultReply=call=>call.path==='/api/crm/tags'?tagList():call.path==='/api/crm/settings'?settings():call.path.startsWith('/api/crm?')?crmData():call.path.includes('?')?{rows:[record()],total:1}:{record:record()};
  let exported;
  const context=vm.createContext({S,Map,Set,Object,Array,JSON,Intl,Date,Number,URLSearchParams,crypto:{randomUUID},console,$:node,esc:escape,icon:key=>'<svg data-icon="'+escape(key)+'"></svg>',companyText:String,
    pageHeader:(title,description)=>'<h1>'+escape(title)+'</h1><p>'+escape(description)+'</p>',empty:(title,description)=>'<div class="empty">'+escape(title)+' '+escape(description)+'</div>',
    showModal:(title,body,footer)=>{node('#modal-host').innerHTML='<h2>'+escape(title)+'</h2>'+body+(footer||'');},closeModal:()=>{exported.pauseCrmModal();node('#modal-host').innerHTML='';},
    navigate:route=>navigations.push(route),toast:(message,isError)=>notices.push({message,isError}),navigator:{clipboard:{writeText:async text=>copies.push(text)}},
    api:async(path,options={})=>{const call={path,method:options.method||'GET',body:options.body?plain(options.body):undefined};calls.push(call);return responder?responder(call,calls.length):defaultReply(call);},
  });
  vm.runInContext(source+'\nglobalThis.crm={CRM,S,renderCrmWorkspace,clearCrmSession,pauseCrmView,pauseCrmModal,crmRecordActions,handleCrmRecordAction,openCrmFollowup,crmSaveFollowup,crmQuickStatus,crmSaveSettings,crmCheckRequest,crmRetryRequest,crmReviewRejected,crmDueUtc,crmDueInput,crmPhone,crmDialerLink,crmMailto,crmEmailPreview,crmRenderEmail,crmReceipt,crmPreferences,openCrmActivity,crmReadSchedule,crmActivityCheck};',context);
  exported=context.crm;return {...exported,node,calls,navigations,notices,copies};
}
function enterTask(h,values={title:'Email the fitment checklist',kind:'email',due:'2026-11-29T18:00',note:'Use confirmed vehicle information.',status:'open'}){for(const [key,value] of Object.entries(values))h.node('#crm-followup-'+key).value=value;}
function enterSettings(h,prefs=preferences()){for(const [key,id] of [['emailClient','email-client'],['displayName','display-name'],['signature','signature'],['justcallEmail','justcall-email'],['justcallLine','justcall-line']])h.node('#crm-'+id).value=prefs[key];}

test('My CRM loads actual assigned records and persisted follow-ups with explicit mine scope and no writes',async()=>{
  const h=harness();await h.renderCrmWorkspace({view:'home',params:new URLSearchParams({period:'this_month',status:'open'}),requestId:1});
  assert.equal(h.calls.length,4);assert.ok(h.calls.some(call=>call.path==='/api/crm/tags'));assert.ok(h.calls.some(call=>call.path==='/api/records/leads?scope=mine&period=this_month&page=1&pageSize=25'));assert.ok(h.calls.some(call=>call.path==='/api/records/orders?scope=mine&period=this_month&page=1&pageSize=25'));
  const html=h.node('#page').innerHTML;for(const text of ['My CRM','Your follow-ups','Call about fitment','Fixture Customer','Assigned leads','Overdue on this page','data-open-module="leads"','data-crm-action="call"','data-crm-action="followup"'])assert.ok(html.includes(text),text);
  assert.equal(h.calls.filter(call=>call.method==='POST').length,0);assert.match(html,/Follow-ups are filtered by their due date, including upcoming dates/);assert.match(css,/@media\(max-width:480px\)/);
});

test('record cards escape contact details and exact-record links without leaking values into executable handlers',async()=>{
  const hostile='<img src=x onerror=alert(1)>',h=harness(call=>call.path.startsWith('/api/crm?')?crmData():{rows:[record({name:hostile,email:'\"><svg onload=alert(1)>',phone:hostile})],total:1});
  await h.renderCrmWorkspace({view:'home'});const html=h.node('#page').innerHTML;
  assert.doesNotMatch(html,/<img|<svg onload/);assert.match(html,/&lt;img/);assert.match(html,new RegExp('data-open-id="'+recordId+'"'));assert.doesNotMatch(source,/localStorage|sessionStorage|on(?:click|submit)=['"]/);
});

test('India-time follow-up inputs convert to exact UTC and reject impossible calendar dates',()=>{
  const h=harness();assert.equal(h.crmDueUtc('2026-11-29T18:00'),'2026-11-29T12:30:00.000Z');assert.equal(h.crmDueInput('2026-11-29T12:30:00.000Z'),'2026-11-29T18:00');assert.equal(h.crmDueUtc('2028-02-29T00:15'),'2028-02-28T18:45:00.000Z');
  for(const value of ['2026-02-29T12:00','2026-04-31T12:00','2026-11-29T24:00','2026-11-29T12:60','2026-11-29','2026-11-29T12:00Z'])assert.throws(()=>h.crmDueUtc(value));
});

test('creating a follow-up performs one explicit persistent task request, with no provider call or email',async()=>{
  const h=harness(call=>taskReceipt(call.body));h.openCrmFollowup('leads',recordId);enterTask(h);const modal=h.CRM.modal;await h.crmSaveFollowup(modal);
  assert.equal(h.calls.length,1);const post=h.calls[0];assert.equal(post.path,'/api/crm/followups');assert.equal(post.method,'POST');assert.equal(post.body.action,'create');assert.equal(post.body.module,'leads');assert.equal(post.body.recordId,recordId);assert.equal(post.body.dueAt,'2026-11-29T12:30:00.000Z');assert.equal(post.body.expectedRevision,0);assert.equal(Object.hasOwn(post.body,'status'),false);assert.match(post.body.requestId,/^[a-f0-9-]{36}$/);
  assert.equal(h.CRM.pending.size,0);assert.match(h.node('#modal-host').innerHTML,/Follow-up saved and verified/);assert.match(h.node('#modal-host').innerHTML,/No customer call or email was sent/);
});

test('explicit complete action updates only status at the current revision',async()=>{
  const h=harness(call=>taskReceipt(call.body));await h.crmQuickStatus(followup(),'completed');
  assert.equal(h.calls.length,1);assert.deepEqual({...h.calls[0].body,requestId:'uuid'},{action:'update',requestId:'uuid',id:taskId,expectedRevision:1,status:'completed'});assert.match(h.node('#modal-host').innerHTML,/completed/);
});

test('invalid follow-up fields do not create a request',async()=>{
  const h=harness();h.openCrmFollowup('leads',recordId);enterTask(h,{title:'',kind:'email',due:'2026-11-29T18:00',note:''});await h.crmSaveFollowup(h.CRM.modal);assert.equal(h.calls.length,0);assert.match(h.node('#crm-followup-error').textContent,/title/);
});

test('interrupted follow-up creation preserves a frozen payload and recovers its receipt with GET only',async()=>{
  let saved;
  const h=harness(call=>{if(call.method==='POST'){saved=taskReceipt(call.body);throw new Error('Connection interrupted');}return {...saved,duplicate:true};});
  h.openCrmFollowup('leads',recordId);enterTask(h);await h.crmSaveFollowup(h.CRM.modal);const pending=[...h.CRM.pending.values()][0];assert.equal(Object.isFrozen(pending.payload),true);assert.equal(pending.phase,'uncertain');
  await h.crmCheckRequest(pending);assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.equal(h.calls.at(-1).path,'/api/crm/requests/'+pending.payload.requestId);assert.equal(h.CRM.pending.size,0);assert.match(h.node('#modal-host').innerHTML,/No duplicate task was created/);
});

test('missing follow-up receipt enables only a deliberate same-request retry',async()=>{
  let posts=0;
  const h=harness(call=>{if(call.method==='GET')throw statusError(404);if(++posts===1)throw new Error('Interrupted');return taskReceipt(call.body);});
  h.openCrmFollowup('leads',recordId);enterTask(h);await h.crmSaveFollowup(h.CRM.modal);const pending=[...h.CRM.pending.values()][0],original=plain(pending.payload);await h.crmCheckRequest(pending);assert.equal(posts,1);assert.equal(pending.canRetry,true);await h.crmRetryRequest(pending);
  assert.deepEqual(h.calls.filter(call=>call.method==='POST').map(call=>call.body),[original,original]);assert.equal(h.CRM.pending.size,0);
});

test('a mismatched task or binding in a receipt is never reported as saved',async()=>{
  const h=harness(call=>taskReceipt(call.body,{followup:followup({recordId:'different-record'})}));h.openCrmFollowup('leads',recordId);enterTask(h);await h.crmSaveFollowup(h.CRM.modal);
  const pending=[...h.CRM.pending.values()][0];assert.equal(pending.phase,'uncertain');assert.doesNotMatch(h.node('#modal-host').innerHTML,/saved and verified/);
});

test('settings persist exactly the five supported preferences and report later canonical revisions',async()=>{
  const h=harness(call=>call.method==='POST'?settingsReceipt(call.body,{currentSettings:settings({revision:2,preferences:preferences({displayName:'Newer saved name'})})}):settings());
  await h.renderCrmWorkspace({view:'settings'});enterSettings(h,preferences({displayName:' Updated agent ',justcallEmail:' AGENT@EXAMPLE.INVALID '}));await h.crmSaveSettings(h.CRM.view);
  const post=h.calls.find(call=>call.method==='POST');assert.equal(post.path,'/api/crm/settings');assert.equal(post.body.expectedRevision,0);assert.deepEqual(Object.keys(post.body.preferences),['emailClient','displayName','signature','justcallEmail','justcallLine']);assert.equal(post.body.preferences.displayName,'Updated agent');assert.equal(post.body.preferences.justcallEmail,'agent@example.invalid');
  assert.equal(h.CRM.settings.revision,2);assert.equal(h.CRM.settingsDraft.displayName,'Newer saved name');assert.match(h.node('#page').innerHTML,/later saved revision is now current/);assert.match(h.node('#page').innerHTML,/API connection not configured/);assert.match(h.node('#page').innerHTML,/Inbox synchronization is not connected/);
});

test('rejected preference revision reloads current state while retaining proposed inputs for explicit review',async()=>{
  let rejected=false;
  const h=harness(call=>{if(call.method==='POST'){rejected=true;throw statusError(409,'Settings changed');}return settings({revision:rejected?3:0,preferences:preferences({displayName:rejected?'Other tab name':'Fixture Agent'})});});
  await h.renderCrmWorkspace({view:'settings'});enterSettings(h,preferences({displayName:'My proposed name'}));await h.crmSaveSettings(h.CRM.view);const pending=h.CRM.pending.get('settings');assert.equal(pending.rejected,true);assert.equal(h.calls.filter(call=>call.method==='POST').length,1);
  await h.crmReviewRejected(pending);assert.equal(h.CRM.settings.revision,3);assert.equal(h.CRM.settingsDraft.displayName,'My proposed name');assert.match(h.node('#page').innerHTML,/Other tab name/);assert.match(h.node('#page').innerHTML,/Compare the current saved preferences/);assert.equal(h.calls.filter(call=>call.method==='POST').length,1);
});

test('rejected task edits retain proposed fields and require a current task revision before another write',async()=>{
  const h=harness(()=>{throw statusError(409,'Task changed');});h.openCrmFollowup('leads',recordId,followup());enterTask(h);await h.crmSaveFollowup(h.CRM.modal);const pending=h.CRM.pending.get('followup:'+taskId);assert.equal(pending.rejected,true);
  await h.crmReviewRejected(pending);assert.equal(h.CRM.pending.size,0);assert.deepEqual(h.navigations,['crm/home?status=all&period=all&page=1']);
  h.openCrmFollowup('leads',recordId,followup({revision:3,title:'Newer title'}));assert.equal(h.CRM.modal.followup.revision,3);assert.match(h.node('#modal-host').innerHTML,/Email the fitment checklist/);assert.match(h.node('#crm-followup-error').textContent,/current saved revision is 3/);assert.equal(h.calls.length,1);
});

test('JustCall accepts only validated international numbers and opens the official dialer without calling',async()=>{
  const h=harness();assert.equal(h.crmPhone('+1 (555) 123-4567'),'+15551234567');assert.equal(h.crmDialerLink('+15551234567'),'https://app.justcall.io/dialer?numbers=%2B15551234567');
  for(const value of ['5551234567','javascript:alert(1)','+012345678','+15551234567?autocall=1','+15551234567 ext 4','+1234567890123456'])assert.throws(()=>h.crmDialerLink(value));
  await h.handleCrmRecordAction('call','leads',recordId);h.node('#crm-call-phone').value='+15551234567';h.node('#crm-preview-call').onclick();
  const html=h.node('#modal-host').innerHTML;assert.match(html,/href="https:\/\/app.justcall.io\/dialer\?numbers=%2B15551234567"/);assert.match(html,/choose Call there/);assert.match(html,/No call is started by this portal/);assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
});

test('email previews use the editable signature and recipient only in the local client',async()=>{
  const h=harness();await h.handleCrmRecordAction('email','leads',recordId);assert.equal(h.CRM.modal.draft.body,'\n\nFixture Agent\nAUAPW');
  h.node('#crm-draft-to').value='other@example.invalid';h.node('#crm-draft-subject').value='Confirmed fitment';h.node('#crm-draft-body').value='Please verify the details.\n\nEdited signature';h.node('#crm-preview-email').onclick();
  const html=h.node('#modal-host').innerHTML;assert.match(html,/mailto:other%40example.invalid/);assert.match(html,/Edited signature/);assert.match(html,/choose Send yourself/);assert.equal(h.calls.filter(call=>call.method==='POST').length,0);assert.equal(h.calls.some(call=>JSON.stringify(call).includes('other@example.invalid')),false);
});

test('Gmail and Outlook preferences open official inboxes with copy instructions instead of fabricated OAuth or send links',async()=>{
  for(const [client,url] of [['gmail','https://mail.google.com/mail/u/0/#inbox'],['outlook','https://outlook.office.com/mail/']]){
    const h=harness(call=>call.path==='/api/crm/settings'?settings({preferences:preferences({emailClient:client})}):{record:record()});await h.handleCrmRecordAction('email','leads',recordId);
    h.node('#crm-draft-to').value='customer@example.invalid';h.node('#crm-draft-subject').value='Subject';h.node('#crm-draft-body').value='Message';h.node('#crm-preview-email').onclick();const html=h.node('#modal-host').innerHTML;
    assert.ok(html.includes('href="'+url+'"'));assert.match(html,/Copy the subject and message/);assert.doesNotMatch(html,/mailto:|oauth|sendMail|messages\/send/);assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
  }
});

test('email validation and mailto length limit preserve complete drafts and avoid header injection',()=>{
  const h=harness(),draft={to:'person@example.invalid',subject:'Part #42 & shipping',body:'Hello\nDetails'};
  assert.match(h.crmMailto(draft),/subject=Part%20%2342%20%26%20shipping/);assert.throws(()=>h.crmMailto({...draft,to:'one@example.invalid,two@example.invalid'}));assert.throws(()=>h.crmMailto({...draft,subject:'Subject\r\nBcc: other'}));assert.throws(()=>h.crmMailto({...draft,body:'X'.repeat(2500)}),/Copy the subject and message/);
  const html=h.crmEmailPreview({draft:{...draft,body:'X'.repeat(2500)},preferences:preferences()});assert.ok(html.includes('X'.repeat(2500)));assert.match(html,/too long for a reliable/);assert.doesNotMatch(html,/href="mailto:/);
});

test('email text and recipient values are escaped, including closing textarea tags',async()=>{
  const h=harness();await h.handleCrmRecordAction('email','leads',recordId);h.CRM.modal.draft={to:'\"><img src=x>',subject:'<script>x</script>',body:'</textarea><img src=x onerror=alert(1)>'};h.crmRenderEmail(h.CRM.modal);
  const html=h.node('#modal-host').innerHTML;assert.doesNotMatch(html,/<img|<script>/);assert.match(html,/&lt;\/textarea&gt;/);
});

test('current assignment is rechecked before opening contact actions for limited users',async()=>{
  const h=harness(call=>call.path==='/api/crm/settings'?settings():{record:record({workflow_assigned_to:'another-user'})});await h.handleCrmRecordAction('email','leads',recordId);
  assert.equal(h.CRM.modal,null);assert.match(h.node('#modal-host').innerHTML,/no longer available to your account/);assert.doesNotMatch(h.node('#modal-host').innerHTML,/customer@example.invalid/);
});

test('closing a modal prevents a late record read from reopening it and does not disable the CRM page',async()=>{
  let complete;
  const h=harness(call=>call.path==='/api/crm/tags'?tagList():call.path==='/api/crm/settings'?settings():call.path.startsWith('/api/crm?')?crmData():call.path.includes('?')?{rows:[record()],total:1}:new Promise(resolve=>{complete=resolve;}));
  await h.renderCrmWorkspace({view:'home'});const view=h.CRM.view,waiting=h.handleCrmRecordAction('call','leads',recordId);h.pauseCrmModal();h.node('#modal-host').innerHTML='<p>Closed dialog</p>';complete({record:record()});await waiting;
  assert.equal(h.CRM.view,view);assert.equal(h.node('#modal-host').innerHTML,'<p>Closed dialog</p>');h.node('#crm-filter-status').value='all';h.node('#crm-filter-period').value='last_month';h.node('#crm-filter-form').onsubmit({preventDefault(){}});assert.deepEqual(h.navigations,['crm/home?status=all&period=last_month&page=1']);
});

test('late task and settings responses cannot leak into another account or resurrect closed dialogs',async()=>{
  let complete,payload;
  const h=harness(call=>call.method==='POST'?new Promise(resolve=>{complete=resolve;payload=call.body;}):settings());
  await h.renderCrmWorkspace({view:'settings'});enterSettings(h);const waiting=h.crmSaveSettings(h.CRM.view);h.S.user={id:'other',email:'other@example.invalid',role:'staff'};h.S.request++;await h.renderCrmWorkspace({view:'settings'});const owner=h.CRM.owner;
  complete(settingsReceipt(payload));await waiting;assert.equal(h.CRM.owner,owner);assert.equal(h.CRM.settings.revision,0);assert.equal(h.CRM.pending.size,0);
  h.clearCrmSession();assert.equal(h.CRM.settings,null);assert.equal(h.CRM.settingsDraft,null);assert.equal(h.CRM.rejected.size,0);
});

test('permission loss during receipt recovery clears customer details, drafts and pending requests',async()=>{
  const h=harness(call=>call.method==='POST'?Promise.reject(new Error('Interrupted')):Promise.reject(statusError(403,'No longer assigned')));h.openCrmFollowup('leads',recordId);enterTask(h);await h.crmSaveFollowup(h.CRM.modal);const pending=[...h.CRM.pending.values()][0];await h.crmCheckRequest(pending);
  assert.equal(h.CRM.pending.size,0);assert.equal(h.CRM.modal,null);assert.match(h.node('#modal-host').innerHTML,/No message was sent/);
});

test('switching to a different workspace ignores late CRM page results',async()=>{
  let complete;
  const h=harness(call=>call.path==='/api/crm/settings'?new Promise(resolve=>{complete=resolve;}):settings());const waiting=h.renderCrmWorkspace({view:'settings'});h.pauseCrmView();h.S.request++;h.node('#page').innerHTML='<h1>Orders</h1>';complete(settings());await waiting;await flush();assert.equal(h.node('#page').innerHTML,'<h1>Orders</h1>');
});

const tagId='0b6f3c1e-5d2a-4c8e-9f10-2a3b4c5d6e7f',callId='3c1d2e4f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',callbackId='5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b';
function activity(extra={}){return {ok:true,module:'leads',recordId,asOf:'2026-11-28T20:00:00Z',tags:[{id:tagId,label:'Hot lead'}],catalog:[{id:tagId,label:'Hot lead'}],calls:[{id:callId,disposition:'voicemail',dispositionLabel:'Left voicemail',note:'Left a message',callbackId:null,actorName:'Fixture Agent',createdAt:'2026-11-28T19:00:00Z'}],followups:[followup()],followupHistory:[{id:'f:x',followupId:taskId,action:'snoozed',fromDueAt:'2026-11-29T12:00:00.000Z',toDueAt:'2026-11-29T12:30:00.000Z',fromStatus:'open',toStatus:'open',timezone:'America/New_York',revision:2,actorName:'Fixture Agent',createdAt:'2026-11-28T19:30:00Z'}],tagHistory:[{id:'a:y',tagId,label:'Hot lead',action:'added',actorName:'Fixture Agent',createdAt:'2026-11-28T19:10:00Z'}],dispositions:[],schedulePresets:[],tomorrowHour:10,...extra};}
const activityPath='/api/crm/records/leads/'+recordId;
function click(h,selector,dataset){h.node('#crm-modal-workspace').onclick({target:{closest:wanted=>wanted===selector?{dataset}:null}});}

test('record actions offer call logging and tags & history; the panel escapes stored text',async()=>{
  const hostile='<img src=x onerror=alert(1)>',h=harness(call=>call.path===activityPath?activity({tags:[{id:tagId,label:'Hot lead'}],calls:[{...activity().calls[0],note:hostile}]}):settings());
  assert.match(h.crmRecordActions('leads',record()),/data-crm-action="log"[\s\S]*data-crm-action="activity"/);
  await h.handleCrmRecordAction('activity','leads',recordId);
  const html=h.node('#modal-host').innerHTML;
  for(const text of ['Record activity','Hot lead','Log a call','Callback requested','Snooze','Reschedule','Follow-up snoozed','America/New_York','No call, text or email is sent'])assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/<img src=x/);assert.match(html,/&lt;img src=x/);assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
});

test('a callback outcome needs a time; the custom time and timezone are sent and verified',async()=>{
  let posted;
  const h=harness(call=>{
    if(call.method==='POST'){posted=call.body;const callback=followup({id:callbackId,dueAt:'2026-11-30T14:30:00.000Z'});return {ok:true,requestId:call.body.requestId,duplicate:false,action:'call_log',module:'leads',recordId,call:{id:callId,disposition:'callback',callbackId},callback,schedule:{preset:'custom',timezone:'America/New_York',dueAt:callback.dueAt},currentFollowup:callback};}
    return activity();
  });
  await h.openCrmActivity('leads',recordId,'call');
  h.node('#crm-call-disposition').value='callback';h.node('#crm-call-note').value='Call after work';h.node('#crm-call-callback-preset').value='';h.node('#crm-call-callback-zone').value='America/New_York';
  h.node('#crm-call-form').onsubmit({preventDefault(){}});await flush();
  assert.equal(posted,undefined);assert.match(h.node('#modal-host').innerHTML,/Choose when to call back/);
  h.node('#crm-call-callback-preset').value='custom';h.node('#crm-call-callback-local').value='2026-11-30T09:30';
  h.node('#crm-call-form').onsubmit({preventDefault(){}});await flush();await flush();
  assert.deepEqual({...posted,requestId:'x'},{action:'call_log',module:'leads',recordId,disposition:'callback',note:'Call after work',callback:{preset:'custom',timezone:'America/New_York',localDateTime:'2026-11-30T09:30'},requestId:'x'});
  assert.match(h.node('#modal-host').innerHTML,/Callback scheduled for/);assert.equal(h.calls.filter(call=>call.path===activityPath).length,2,'the panel reloads after a verified save');
});

test('an unacknowledged tag save is checked by receipt and resent only with the same request reference',async()=>{
  const posts=[];let check=0;
  const h=harness(call=>{
    if(call.method==='POST'){posts.push(call.body);if(posts.length===1)return Promise.reject(new Error('Network interrupted'));return {ok:true,requestId:call.body.requestId,duplicate:false,action:'tag_add',module:'leads',recordId,tag:{id:tagId,label:'Needs VIN'},created:true,tags:[]};}
    if(call.path.startsWith('/api/crm/activity/requests/')){check++;return Promise.reject(statusError(404,'Not found'));}
    return activity();
  });
  await h.openCrmActivity('leads',recordId);h.node('#crm-tag-input').value='  Needs   VIN ';
  h.node('#crm-tag-form').onsubmit({preventDefault(){}});await flush();await flush();
  assert.match(h.node('#modal-host').innerHTML,/Check saved result/);assert.equal(posts[0].label,'Needs VIN');
  await h.crmActivityCheck(h.CRM.modal);assert.equal(check,1);assert.match(h.node('#modal-host').innerHTML,/Send the same request again/);
  h.node('#crm-activity-resend').onclick();await flush();await flush();
  assert.equal(posts.length,2);assert.equal(posts[1].requestId,posts[0].requestId);assert.match(h.node('#modal-host').innerHTML,/Tag added/);
});

test('snooze sends the follow-up revision and refuses a custom time; status buttons use the follow-up endpoint',async()=>{
  const posts=[];
  const h=harness(call=>{if(call.method==='POST'){posts.push(call);return Promise.reject(statusError(409,'This follow-up changed.'));}return activity();});
  await h.openCrmActivity('leads',recordId);
  h.node('#crm-move-'+taskId+'-preset').value='custom';h.node('#crm-move-'+taskId+'-zone').value='Asia/Kolkata';h.node('#crm-move-'+taskId+'-local').value='2026-12-01T10:00';
  click(h,'[data-crm-move]',{crmMove:'snooze',crmFollowup:taskId});await flush();
  assert.equal(posts.length,0);assert.match(h.node('#modal-host').innerHTML,/Use Reschedule for a custom time/);
  h.node('#crm-move-'+taskId+'-preset').value='m30';click(h,'[data-crm-move]',{crmMove:'snooze',crmFollowup:taskId});await flush();await flush();
  assert.equal(posts[0].path,'/api/crm/activity');assert.equal(posts[0].body.action,'followup_snooze');assert.equal(posts[0].body.expectedRevision,1);assert.deepEqual(posts[0].body.schedule,{preset:'m30',timezone:'Asia/Kolkata'});
  assert.match(h.node('#modal-host').innerHTML,/Nothing was saved/);
  click(h,'[data-crm-status]',{crmStatus:'completed',crmFollowup:taskId});await flush();
  assert.equal(posts[1].path,'/api/crm/followups');assert.deepEqual({...posts[1].body,requestId:'x'},{action:'update',id:taskId,expectedRevision:1,status:'completed',requestId:'x'});
});

test('permission loss while loading activity clears the panel without showing record details',async()=>{
  const h=harness(()=>Promise.reject(statusError(403,'No longer assigned')));
  await h.openCrmActivity('leads',recordId);
  assert.equal(h.CRM.modal,null);assert.match(h.node('#modal-host').innerHTML,/no longer available to your account/);assert.doesNotMatch(h.node('#modal-host').innerHTML,/Hot lead/);
});

test('My CRM filters follow-ups by tag and keeps the tag across pages',async()=>{
  const h=harness(call=>call.path==='/api/crm/tags'?tagList([{id:tagId,label:'Hot lead',records:3}]):call.path.startsWith('/api/crm?')?crmData({followups:{rows:[followup()],total:40,page:1,pageSize:25}}):call.path.includes('?')?{rows:[record()],total:1}:settings());
  await h.renderCrmWorkspace({view:'home',params:new URLSearchParams({tag:tagId}),requestId:1});
  assert.ok(h.calls.some(call=>call.path==='/api/crm?status=open&period=all&page=1&tag='+tagId));
  const html=h.node('#page').innerHTML;assert.match(html,/Hot lead \(3\)/);assert.ok(html.includes('tag='+tagId+'&amp;page=2'));assert.match(html,/Snooze &amp; history/);
  h.node('#crm-filter-status').value='all';h.node('#crm-filter-period').value='all';h.node('#crm-filter-tag').value=tagId;h.node('#crm-filter-form').onsubmit({preventDefault(){}});
  assert.deepEqual(h.navigations,['crm/home?status=all&period=all&tag='+tagId+'&page=1']);
  const bad=harness();await bad.renderCrmWorkspace({view:'home',params:new URLSearchParams({tag:'nope'}),requestId:1});assert.match(bad.node('#page').innerHTML,/not valid/);assert.equal(bad.calls.length,0);
});

function justcall(extra={}){return {configured:true,available:true,lastSyncedAt:'2026-11-28T19:45:00.000Z',calls:[{id:'9001',contactNumber:'15551234567',direction:'outgoing',callType:'Answered',disposition:null,agentName:'<b>Agent</b>',agentEmail:'agent@example.invalid',lineNumber:'+1 555 010 0000',calledAt:'2026-11-28T19:40:00.000Z',durationSeconds:125,lastSyncedAt:'2026-11-28T19:45:00.000Z'}],...extra};}

test('JustCall calls show in tags & history and Sync posts only the record reference',async()=>{
  const posts=[];
  const h=harness(call=>{if(call.method==='POST'){posts.push(call);return {ok:true,module:'leads',recordId,number:'15551234567',received:3,saved:2,added:1,unmatched:1,complete:true,syncedAt:'2026-11-28T20:00:00.000Z',justcall:justcall({calls:[...justcall().calls,{...justcall().calls[0],id:'9002',direction:'incoming'}]})};}return activity({justcall:justcall()});});
  await h.openCrmActivity('leads',recordId);
  let html=h.node('#modal-host').innerHTML;
  for(const text of ['JustCall calls','Outgoing · Answered','2 min 5 s','Last synced','Nothing is dialled','JustCall call · outgoing'])assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/<b>Agent/);assert.match(html,/&lt;b&gt;Agent/);
  assert.doesNotMatch(html,/id="crm-justcall-sync" disabled/);
  h.node('#crm-justcall-sync').onclick();await flush();await flush();
  assert.equal(posts.length,1);assert.equal(posts[0].path,'/api/crm/justcall');assert.deepEqual(posts[0].body,{module:'leads',recordId});
  html=h.node('#modal-host').innerHTML;
  assert.match(html,/2 JustCall calls matched this lead \(1 new\)\. Nothing was dialled\./);assert.ok(html.includes('Incoming · Answered'));
});

test('JustCall sync is disabled until secrets and storage exist, and failures are shown without saving anything',async()=>{
  const off=harness(call=>activity({justcall:justcall({configured:false,calls:[],lastSyncedAt:null})}));
  await off.openCrmActivity('leads',recordId);
  assert.match(off.node('#modal-host').innerHTML,/JustCall is not connected[\s\S]*id="crm-justcall-sync" disabled/);
  const unmigrated=harness(call=>activity({justcall:justcall({available:false,calls:[],lastSyncedAt:null})}));
  await unmigrated.openCrmActivity('leads',recordId);
  assert.match(unmigrated.node('#modal-host').innerHTML,/crm-justcall-schema\.sql[\s\S]*id="crm-justcall-sync" disabled/);
  const failing=harness(call=>call.method==='POST'?Promise.reject(statusError(429,'JustCall rate limit reached. Wait a minute before syncing again.')):activity({justcall:justcall()}));
  await failing.openCrmActivity('leads',recordId);
  failing.node('#crm-justcall-sync').onclick();await flush();await flush();
  const html=failing.node('#modal-host').innerHTML;
  assert.match(html,/JustCall rate limit reached/);assert.ok(html.includes('Outgoing · Answered'));assert.doesNotMatch(html,/matched this lead/);
});

test('unverifiable JustCall history fails the activity read instead of rendering it',async()=>{
  for(const bad of [justcall({calls:[{...justcall().calls[0],id:'not-a-number'}]}),justcall({calls:[{...justcall().calls[0],contactNumber:'123'}]}),justcall({configured:'yes'}),justcall({calls:new Array(51).fill(justcall().calls[0])})]){
    const h=harness(()=>activity({justcall:bad}));
    await h.openCrmActivity('leads',recordId);
    assert.match(h.node('#modal-host').innerHTML,/Record activity unavailable/);assert.doesNotMatch(h.node('#modal-host').innerHTML,/Agent/);
  }
});
