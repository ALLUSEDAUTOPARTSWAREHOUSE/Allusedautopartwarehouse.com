import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {SOURCE_COLUMNS} from '../src/schema.js';
import {AUTH_RPC,encodeAuthPayload} from '../src/staging-auth.js';
import {TEAMS} from '../src/ai.js';
import {reportingPeriods} from '../src/periods.js';

const workerUrl=new URL('../src/worker.js',import.meta.url);
const source=readFileSync(workerUrl,'utf8').replace(/import\s*\{\s*UI_HTML\s*\}\s*from\s*['"]\.\/ui\.js['"];?/,'const UI_HTML="<title>Workspace route fixture</title>";')
 .replace(/from\s*(['"])\.\/([^'"]+)\1/g,(_,quote,file)=>'from '+JSON.stringify(new URL(file,workerUrl).href)).replace(/import\((['"])\.\/([^'"]+)\1\)/g,(_,quote,file)=>'import('+JSON.stringify(new URL(file,workerUrl).href)+')');
const {default:worker,scheduledRun}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const ORIGIN='https://portal.example',TOKEN='c'.repeat(64);
const SALES={id:'workspace-sales',name:'Synthetic Sales',email:'sales@example.invalid',role:'sales',is_active:1};
const OTHER={id:'workspace-other',name:'Other Staff',email:'other@example.invalid',role:'staff',is_active:1};
const MANAGER={id:'workspace-manager',name:'Synthetic Manager',email:'manager@example.invalid',role:'manager',is_active:1};
const ADMIN={id:'workspace-admin',name:'Synthetic Administrator',email:'admin@example.invalid',role:'admin',is_active:1};
const preference={emailClient:'gmail',displayName:'Staff signature',signature:'Kind regards,\nAUAPW',justcallEmail:'staff@example.invalid',justcallLine:'Sales line'};
const costInput=()=>({requestId:crypto.randomUUID(),expectedRevision:0,purchaseCents:10000,shippingCents:500,otherCents:200,note:'Verified fixture costs'});
const taskInput=(extra={})=>({action:'create',requestId:crypto.randomUUID(),module:'leads',recordId:'own-lead',kind:'call',title:'Confirm the part details',note:'Internal follow-up',dueAt:new Date(Date.now()+3600000).toISOString(),...extra});

function fixture(t,user=SALES){
 const source=new DatabaseSync(':memory:'),ops=new DatabaseSync(':memory:');t.after(()=>{source.close();ops.close();});
 for(const [table,columns] of Object.entries(SOURCE_COLUMNS))source.exec(`CREATE TABLE "${table}" (${columns.map(column=>'"'+column.key+'" '+(column.sqlType||'TEXT')).join(',')})`);
 source.exec('CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT)');
 for(const file of ['schema.sql','ai-schema.sql','manual-records-schema.sql','knowledge-schema.sql','reviews-schema.sql','chat-schema.sql','dashboard-schema.sql','routing-schema.sql','crm-schema.sql','crm-activity-schema.sql','crm-justcall-schema.sql','collaboration-schema.sql'])ops.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 const queries=[],queued=[],state={afterRead:null,onAuth:null,authCalls:0,modelCalls:0},pending=[];
 const created=new Date((Date.parse(reportingPeriods().current.from)+Date.now())/2).toISOString();
 function insert(table,row){const fields=Object.keys(row);source.prepare(`INSERT INTO "${table}" (${fields.map(field=>'"'+field+'"').join(',')}) VALUES(${fields.map(()=>'?').join(',')})`).run(...Object.values(row));}
 for(const person of [SALES,OTHER,MANAGER,ADMIN])insert('users',{...person,must_change_password:0,totp_enabled:1});
 for(const [id,total] of [['own-order',30000],['other-order',900000]])insert('orders',{id,order_number:id,status:'paid',payment_status:'paid',currency:'USD',subtotal_cents:total,shipping_cents:0,tax_cents:0,total_cents:total,created_at:created,updated_at:created,paid_at:created,assigned_to:''});
 insert('parts_requests',{id:'own-lead',status:'new',created_at:created,updated_at:created});insert('parts_requests',{id:'other-lead',status:'new',created_at:created,updated_at:created});
 const assign=(module,id,owner)=>ops.prepare('INSERT INTO record_state(module,record_id,assigned_to) VALUES(?,?,?) ON CONFLICT(module,record_id) DO UPDATE SET assigned_to=excluded.assigned_to,updated_at=strftime(\'%Y-%m-%dT%H:%M:%fZ\',\'now\')').run(module,id,owner);
 assign('orders','own-order',SALES.id);assign('orders','other-order',OTHER.id);assign('leads','own-lead',SALES.id);assign('leads','other-lead',OTHER.id);
 let session={user,mustChangePassword:false,mustEnrolTotp:false};
 function adapter(sql,readOnly=false){return {prepare(query){if(readOnly)assert.match(query,/^SELECT\b/);function bound(params=[]){function record(){queries.push({query,readOnly});assert.ok(params.length<=100);}function after(value){if(state.afterRead)state.afterRead(query,readOnly);return value;}function run(){record();const result=sql.prepare(query).run(...params);return {meta:{changes:result.changes}};}return {bind:(...next)=>bound(next),async first(){record();return after(sql.prepare(query).get(...params)||null);},async all(){record();return after({results:sql.prepare(query).all(...params)});},async run(){return run();},_run:run};}return bound();},async batch(statements){assert.equal(readOnly,false);ops.exec('BEGIN IMMEDIATE');try{const result=statements.map(statement=>statement._run());ops.exec('COMMIT');return result;}catch(error){ops.exec('ROLLBACK');throw error;}}};}
 const env={OPS:adapter(ops),READ:adapter(source,true),STAGING:{async fetch(request){state.authCalls++;if(state.onAuth)state.onAuth(state.authCalls);assert.equal(new URL(request.url).pathname.split('/').at(-1),AUTH_RPC.session);return new Response(JSON.stringify(encodeAuthPayload({result:session,error:undefined,context:{}}).t),{headers:{'content-type':'application/json','x-tss-serialized':'true'}});}},AI_QUEUE:{async send(value){queued.push(value);}},AI:{async run(_model,input){state.modelCalls++;const context=JSON.parse(input.messages[1].content);return {response:{summary:'Synthetic bounded result',suggestions:[],draft:'',evidence:[context.evidencePaths[0],...(context.knowledge?.length?['knowledge.0.content']:[])],limitations:[]}};}}};
 async function call(path,{method='GET',body,origin=ORIGIN,csrf=true,contentType='application/json'}={}){const headers=new Headers({'cookie':`auapw_admin=synthetic-session; __Host-auapw_ops_csrf=${TOKEN}`});if(!['GET','HEAD'].includes(method)){if(origin!==null)headers.set('origin',origin);if(csrf)headers.set('x-csrf-token',TOKEN);headers.set('content-type',contentType);}const response=await worker.fetch(new Request(ORIGIN+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env,{waitUntil(promise){pending.push(promise);}});const data=await response.json();await Promise.all(pending.splice(0));return {response,data};}
 return {source,ops,env,state,queries,queued,call,insert,assign,created,setSession(next){session={...session,...next};}};
}

test('all new workspace read and mutation routes require current staff authentication and security setup',async t=>{
 for(const blocked of [{user:null},{user:{...SALES,role:'customer'}},{user:SALES,mustChangePassword:true},{user:SALES,mustEnrolTotp:true}]){
  const f=fixture(t);f.setSession(blocked);
  for(const path of ['/api/dashboard/metrics','/api/work/availability','/api/work/team-presence','/api/crm','/api/crm/settings','/api/crm/tags','/api/crm/records/leads/own-lead','/api/collaboration/departments','/api/collaboration/queues','/api/collaboration/records/leads/own-lead'])assert.ok([401,403].includes((await f.call(path)).response.status));
  for(const path of ['/api/work/availability','/api/work/heartbeat','/api/crm/settings','/api/crm/followups','/api/crm/activity','/api/crm/justcall','/api/dashboard/order-costs/own-order','/api/collaboration/departments','/api/collaboration/actions'])assert.ok([401,403].includes((await f.call(path,{method:'POST',body:{}})).response.status));
  assert.equal(f.queries.length,0);
 }
});

test('workspace writes reject foreign origins, missing CSRF, invalid content types and foreign actor fields',async t=>{
 const f=fixture(t,ADMIN);
 for(const path of ['/api/work/availability','/api/work/heartbeat','/api/crm/settings','/api/crm/followups','/api/crm/activity','/api/crm/justcall','/api/dashboard/order-costs/own-order','/api/collaboration/departments','/api/collaboration/actions']){
  assert.equal((await f.call(path,{method:'POST',body:{},origin:'https://foreign.example'})).response.status,403);
  assert.equal((await f.call(path,{method:'POST',body:{},csrf:false})).response.status,403);
  assert.equal((await f.call(path,{method:'POST',body:{},contentType:'text/plain'})).response.status,415);
 }
 assert.equal(f.queries.length,0);
 assert.equal((await f.call('/api/crm/settings',{method:'POST',body:{requestId:crypto.randomUUID(),expectedRevision:0,preferences:preference,userId:OTHER.id}})).response.status,400);
 assert.equal((await f.call('/api/work/heartbeat',{method:'POST',body:{available:true}})).response.status,400);
});

test('dashboard routes expose only currently assigned Sales finances and manager-only cost CRUD',async t=>{
 const f=fixture(t,MANAGER),input=costInput();const save=await f.call('/api/dashboard/order-costs/own-order',{method:'POST',body:input});assert.equal(save.response.status,200);assert.equal(save.data.cost.totalCents,10700);
 f.setSession({user:SALES});const metrics=await f.call('/api/dashboard/metrics?period=this_month');assert.equal(metrics.response.status,200);assert.equal(metrics.data.scope,'assigned_to_you');assert.equal(metrics.data.current.source.orders.total,1);assert.equal(metrics.data.current.financials.paidRevenueCents,30000);assert.equal(metrics.data.current.financials.margin.amountCents,19300);assert.equal(metrics.data.costTracking.canManage,false);assert.doesNotMatch(JSON.stringify(metrics.data),/other-order|own-order|900000|purchaseCents/);
 for(const path of ['/api/dashboard/order-costs/own-order','/api/dashboard/cost-requests/'+input.requestId])assert.equal((await f.call(path)).response.status,403);
 assert.equal((await f.call('/api/dashboard/order-costs/own-order',{method:'POST',body:costInput()})).response.status,403);
 f.state.afterRead=(query,readOnly)=>{if(readOnly&&query.includes('GROUP BY o.id')){f.state.afterRead=null;f.assign('orders','own-order',OTHER.id);}};
 const changed=await f.call('/api/dashboard/metrics');assert.equal(changed.response.status,409);assert.equal(changed.data.code,'DASHBOARD_SCOPE_CHANGED');assert.equal(changed.data.current,undefined);
});

test('cost route revalidates the final session before its atomic mutation',async t=>{
 const f=fixture(t,MANAGER);f.state.onAuth=number=>{if(number===3)f.setSession({user:SALES});};
 const saved=await f.call('/api/dashboard/order-costs/own-order',{method:'POST',body:costInput()});assert.equal(saved.response.status,403);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_order_costs').get().n,0);
});

test('availability route receipts stay personal and heartbeats cannot opt in or change another account',async t=>{
 const f=fixture(t);const heartbeat=await f.call('/api/work/heartbeat',{method:'POST',body:{}});assert.equal(heartbeat.response.status,200);assert.equal(heartbeat.data.available,false);
 const input={requestId:crypto.randomUUID(),expectedRevision:0,available:true},saved=await f.call('/api/work/availability',{method:'POST',body:input});assert.equal(saved.response.status,200);assert.equal(saved.data.current.online,true);assert.equal(saved.data.availability.lastRequestId,input.requestId);
 assert.equal((await f.call('/api/work/availability/requests/'+input.requestId)).data.duplicate,true);assert.equal((await f.call('/api/work/availability',{method:'POST',body:input})).data.duplicate,true);
 f.setSession({user:OTHER});assert.equal((await f.call('/api/work/availability/requests/'+input.requestId)).response.status,404);assert.equal((await f.call('/api/work/availability')).data.available,false);
});

test('individual manager presence works with availability off and only administrators can read team activity metadata',async t=>{
 const f=fixture(t,MANAGER),heartbeat=await f.call('/api/work/heartbeat',{method:'POST',body:{}});
 assert.equal(heartbeat.response.status,200);assert.equal(heartbeat.data.available,false);assert.equal(heartbeat.data.online,false);assert.equal(heartbeat.data.presence.online,true);assert.equal(heartbeat.data.canHeartbeat,true);
 assert.equal((await f.call('/api/work/team-presence')).response.status,403);
 f.setSession({user:SALES});assert.equal((await f.call('/api/work/team-presence')).response.status,403);
 f.ops.prepare("INSERT INTO events(id,actor_id,actor_role,action,module,record_id,detail) VALUES('presence-route-open',?,'sales','record_opened','leads','private-record','Private fixture note')").run(SALES.id);
 f.setSession({user:ADMIN});const team=await f.call('/api/work/team-presence');assert.equal(team.response.status,200);assert.equal(team.data.activityWindow,'all_recorded');assert.equal(team.data.staff.find(person=>person.id===MANAGER.id).online,true);assert.equal(team.data.staff.find(person=>person.id===SALES.id).viewCount,1);assert.doesNotMatch(JSON.stringify(team.data),/private-record|Private fixture note|totp_enabled|must_change_password/);
 f.setSession({user:{...ADMIN,id:'shared-admin',email:'break-glass@local'}});assert.equal((await f.call('/api/work/team-presence')).response.status,200);assert.equal((await f.call('/api/work/heartbeat',{method:'POST',body:{}})).response.status,403);
});

test('collaboration GET rechecks record access after recording and reading its open activity',async t=>{
 const f=fixture(t);let totalsReads=0;
 f.state.afterRead=(query,readOnly)=>{if(!readOnly&&query.startsWith("SELECT sum(action='record_opened') AS total FROM events")){totalsReads++;if(totalsReads===2){f.state.afterRead=null;f.assign('leads','own-lead',OTHER.id);}}};
 const result=await f.call('/api/collaboration/records/leads/own-lead');
 assert.equal(result.response.status,403);assert.equal(result.data.record,undefined);assert.equal(totalsReads,2);
});

test('manual record detail never returns former-owner data after its final assistant job read',async t=>{
 const f=fixture(t),requestId=crypto.randomUUID(),id='manual-lead:'+requestId,time=new Date().toISOString();
 const record={id,name:'Private synthetic manual record',email:'private-manual@example.invalid',part_description:'Synthetic part',origin:'manual',status:'new',created_at:time,updated_at:time};
 f.ops.prepare("INSERT INTO ops_manual_records(id,module,request_id,actor_id,actor_name,actor_role,payload_hash,record_json,receipt_json,created_at,updated_at) VALUES(?,'leads',?,?,?,?,?,?,'{}',?,?)").run(id,requestId,SALES.id,SALES.name,SALES.role,'a'.repeat(64),JSON.stringify(record),time,time);f.assign('leads',id,SALES.id);
 f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:false,onOpen:false,maxPerRun:1,maxPerDay:2}));let revoked=false;
 f.state.afterRead=(query,readOnly)=>{if(!readOnly&&query.startsWith('SELECT * FROM ai_jobs')){f.state.afterRead=null;revoked=true;f.assign('leads',id,OTHER.id);}};
 const result=await f.call('/api/records/leads/'+encodeURIComponent(id));
 assert.equal(revoked,true,'the race must occur after the final job-list read');assert.ok([403,404,409].includes(result.response.status));assert.equal(result.data.record,undefined);assert.doesNotMatch(JSON.stringify(result.data),/Private synthetic manual record|private-manual@example/);assert.equal(f.state.modelCalls,0);
});

test('actual collaboration record, save and department queue routes preserve Sales ownership within separate D1 budgets',async t=>{
 const f=fixture(t);
 async function checked(label,path,options){f.queries.length=0;const result=await f.call(path,options);assert.equal(result.response.status,200,label);t.diagnostic(`${label}: ${f.queries.length} D1 statements.`);assert.ok(f.queries.length<=50,`${label} used ${f.queries.length} statements`);return result.data;}
 const record=await checked('Collaboration record GET','/api/collaboration/records/leads/own-lead');assert.equal(record.activity.totalOpens,1);assert.equal(record.canCloseDeal,true);
 assert.equal((await f.call('/api/collaboration/records/leads/other-lead')).response.status,403);
 assert.equal((await f.call('/api/collaboration/departments')).response.status,403);
 await checked('Internal message save','/api/collaboration/actions',{method:'POST',body:{action:'message',requestId:crypto.randomUUID(),module:'leads',recordId:'own-lead',body:'Internal synthetic coordination'}});
 const attribution=await checked('Marketing attribution save','/api/collaboration/actions',{method:'POST',body:{action:'attribution',requestId:crypto.randomUUID(),module:'leads',recordId:'own-lead',expectedRevision:0,platform:'google_ads',campaign:'Synthetic campaign',medium:'cpc'}});assert.equal(attribution.current.attribution.platform,'google_ads');
 const close=await checked('Close deal with both handoffs','/api/collaboration/actions',{method:'POST',body:{action:'close_deal',requestId:crypto.randomUUID(),module:'leads',recordId:'own-lead',expectedUpdatedAt:record.workflowUpdatedAt,note:'Synthetic handoff note'}});assert.equal(close.current.handoffs.length,2);assert.equal(close.current.record.workflow_assigned_to,SALES.id);assert.equal(f.source.prepare('SELECT status FROM parts_requests WHERE id=?').get('own-lead').status,'new');
 f.setSession({user:ADMIN});await checked('Department membership save','/api/collaboration/departments',{method:'POST',body:{requestId:crypto.randomUUID(),expectedRevision:0,members:{buying:[OTHER.id],support:[OTHER.id]}}});
 f.setSession({user:OTHER});await checked('Department staff availability','/api/work/availability',{method:'POST',body:{requestId:crypto.randomUUID(),expectedRevision:0,available:true}});await checked('Department staff heartbeat','/api/work/heartbeat',{method:'POST',body:{}});
 f.queries.length=0;let acknowledged=false;await worker.queue({messages:[{body:{kind:'department-routing'},ack(){acknowledged=true;},retry(){assert.fail('Valid synthetic handoffs should not retry');}}]},f.env,{});assert.equal(acknowledged,true);t.diagnostic(`Separate department queue invocation: ${f.queries.length} D1 statements.`);assert.ok(f.queries.length<=50);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_deal_handoffs WHERE assigned_to=?').get(OTHER.id).n,2);assert.equal(f.ops.prepare('SELECT assigned_to FROM record_state WHERE module=? AND record_id=?').get('leads','own-lead').assigned_to,SALES.id);
 const departmentRecord=await checked('Assigned department record GET','/api/collaboration/records/leads/own-lead');assert.equal(departmentRecord.canCloseDeal,false);assert.equal(departmentRecord.messages.length,2);assert.equal(f.state.modelCalls,0);
});

test('collaboration mutation routes revalidate the current session before any write',async t=>{
 const f=fixture(t);f.state.onAuth=number=>{if(number===2)f.setSession({user:OTHER});};
 const result=await f.call('/api/collaboration/actions',{method:'POST',body:{action:'message',requestId:crypto.randomUUID(),module:'leads',recordId:'own-lead',body:'Unsaved synthetic message'}});
 assert.equal(result.response.status,403);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_record_messages').get().n,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_collaboration_requests').get().n,0);
});

test('CRM settings and receipts remain personal and follow-ups transfer only with current record assignment',async t=>{
 const f=fixture(t),settings={requestId:crypto.randomUUID(),expectedRevision:0,preferences:preference};
 const saved=await f.call('/api/crm/settings',{method:'POST',body:settings});assert.equal(saved.response.status,200);assert.equal(saved.data.settings.connections.justcall.apiConnected,false);assert.equal(saved.data.settings.connections.email.inboxConnected,false);
 const input=taskInput(),created=await f.call('/api/crm/followups',{method:'POST',body:input});assert.equal(created.response.status,200);assert.equal(created.data.followup.title,input.title);assert.equal((await f.call('/api/crm')).data.followups.rows.length,1);
 assert.equal((await f.call('/api/crm/followups',{method:'POST',body:taskInput({recordId:'other-lead'})})).response.status,403);
 f.assign('leads','own-lead',OTHER.id);assert.equal((await f.call('/api/crm')).data.followups.rows.length,0);assert.equal((await f.call('/api/crm/requests/'+input.requestId)).response.status,403);
 f.setSession({user:OTHER});assert.equal((await f.call('/api/crm')).data.followups.rows.length,1);assert.equal((await f.call('/api/crm/settings')).data.preferences.signature,'');assert.equal((await f.call('/api/crm/requests/'+settings.requestId)).response.status,404);
});

test('CRM activity routes tag, log calls with callbacks, snooze and filter only within current record access',async t=>{
 const f=fixture(t),tagRequest={action:'tag_add',requestId:crypto.randomUUID(),module:'leads',recordId:'own-lead',label:'Hot lead'};
 const tagged=await f.call('/api/crm/activity',{method:'POST',body:tagRequest});assert.equal(tagged.response.status,200);assert.equal(tagged.data.tags[0].label,'Hot lead');
 assert.equal((await f.call('/api/crm/activity',{method:'POST',body:tagRequest})).data.duplicate,true);
 const logged=await f.call('/api/crm/activity',{method:'POST',body:{action:'call_log',requestId:crypto.randomUUID(),module:'leads',recordId:'own-lead',disposition:'callback',note:'Asked for a call tomorrow',callback:{preset:'tomorrow',timezone:'America/Chicago'}}});
 assert.equal(logged.response.status,200);assert.equal(logged.data.callback.kind,'call');assert.equal(logged.data.schedule.timezone,'America/Chicago');
 const snoozed=await f.call('/api/crm/activity',{method:'POST',body:{action:'followup_snooze',requestId:crypto.randomUUID(),id:logged.data.callback.id,expectedRevision:1,schedule:{preset:'m60',timezone:'America/Chicago'}}});
 assert.equal(snoozed.response.status,200);assert.equal(snoozed.data.followup.revision,2);
 const record=await f.call('/api/crm/records/leads/own-lead');assert.equal(record.response.status,200);assert.deepEqual(record.data.followupHistory.map(row=>row.action).sort(),['created','snoozed']);assert.equal(record.data.calls[0].disposition,'callback');
 assert.equal((await f.call('/api/crm?status=open&tag='+tagged.data.tag.id)).data.followups.rows.length,1);
 assert.equal((await f.call('/api/crm/tags')).data.tags[0].records,1);
 assert.equal((await f.call('/api/crm/activity/requests/'+tagRequest.requestId)).data.tag.label,'Hot lead');
 assert.equal((await f.call('/api/crm/records/leads/other-lead')).response.status,403);
 assert.equal((await f.call('/api/crm/activity',{method:'POST',body:{...tagRequest,requestId:crypto.randomUUID(),recordId:'other-lead'}})).response.status,403);
 assert.equal((await f.call('/api/crm/records/leads/own-lead',{method:'POST',body:{}})).response.status,405);
 const failed=await f.call('/api/crm/activity',{method:'POST',body:{action:'call_log',requestId:crypto.randomUUID(),module:'leads',recordId:'own-lead',disposition:'callback',note:''}});
 assert.equal(failed.response.status,400);assert.match(failed.data.error,/Schedule the requested callback/);
 f.assign('leads','own-lead',OTHER.id);assert.equal((await f.call('/api/crm/activity/requests/'+tagRequest.requestId)).response.status,403);
 assert.equal(f.state.modelCalls,0);assert.equal(f.queued.length,0);
});

test('CRM activity saves revalidate the live session before writing',async t=>{
 const f=fixture(t);f.state.onAuth=number=>{if(number===2)f.setSession({user:OTHER});};
 const result=await f.call('/api/crm/activity',{method:'POST',body:{action:'tag_add',requestId:crypto.randomUUID(),module:'leads',recordId:'own-lead',label:'Hot lead'}});
 assert.equal(result.response.status,403);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_crm_tags').get().n+f.ops.prepare('SELECT count(*) AS n FROM ops_crm_record_tags').get().n,0);
});

test('CRM mutation routes use live session revalidation and never send a customer message',async t=>{
 const f=fixture(t);f.state.onAuth=number=>{if(number===2)f.setSession({user:OTHER});};
 const result=await f.call('/api/crm/followups',{method:'POST',body:taskInput()});assert.equal(result.response.status,403);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_crm_followups').get().n,0);assert.equal(f.state.modelCalls,0);assert.equal(f.queued.length,0);
});

test('interactive availability save plus two routing assignments stays within fifty D1 statements',async t=>{
 const f=fixture(t);f.ops.prepare('UPDATE ops_work_routing_config SET activated_at=?').run(new Date(Date.now()-3600000).toISOString());
 const created=new Date(Date.now()-60000).toISOString();f.insert('parts_requests',{id:'new-routed-lead',status:'new',created_at:created,updated_at:created});f.insert('orders',{id:'new-routed-order',status:'pending',assigned_to:'',created_at:created,updated_at:created});f.queries.length=0;
 const result=await f.call('/api/work/availability',{method:'POST',body:{requestId:crypto.randomUUID(),expectedRevision:0,available:true}});assert.equal(result.response.status,200);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,2);
 t.diagnostic(`Interactive availability + routing: ${f.queries.length} D1 statements.`);assert.ok(f.queries.length<=50,`observed ${f.queries.length} statements`);
});

test('scheduler enqueues routing and its separate queue invocation stays within the D1 budget even with AI paused',async t=>{
 const f=fixture(t);await f.call('/api/work/availability',{method:'POST',body:{requestId:crypto.randomUUID(),expectedRevision:0,available:true}});
 f.ops.prepare('UPDATE ops_work_routing_config SET activated_at=?').run(new Date(Date.now()-3600000).toISOString());
 f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:true,onOpen:false,maxPerRun:1,maxPerDay:2}));
 f.ops.prepare("INSERT INTO deploy_checks(id,status,details) VALUES('data-runtime','passed','{}')").run();
 const future=new Date(Date.now()+86400000).toISOString().replace('T',' ').slice(0,19);for(const team of TEAMS)f.ops.prepare('INSERT INTO scans(team,cursor) VALUES(?,?)').run(team.key,JSON.stringify({time:future,id:''}));
 const created=new Date(Date.now()-60000).toISOString();f.insert('parts_requests',{id:'scheduled-routing-lead',status:'new',created_at:created,updated_at:created});f.insert('orders',{id:'scheduled-routing-order',status:'pending',assigned_to:'',created_at:created,updated_at:created});f.queries.length=0;f.queued.length=0;
 await scheduledRun(f.env);t.diagnostic(`Scheduler with seven empty scans: ${f.queries.length} D1 statements.`);assert.ok(f.queries.length<=50,`observed ${f.queries.length} scheduler statements`);assert.deepEqual(f.queued,[{kind:'work-routing'},{kind:'department-routing'}]);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,0);assert.equal(f.state.modelCalls,0);
 f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:false,onOpen:false,maxPerRun:1,maxPerDay:2}));f.queries.length=0;let acknowledgements=0,retries=0;
 await worker.queue({messages:[{body:f.queued[0],ack(){acknowledgements++;},retry(){retries++;}}]},f.env,{});
 t.diagnostic(`Separate routing queue invocation: ${f.queries.length} D1 statements.`);assert.ok(f.queries.length<=50,`observed ${f.queries.length} routing queue statements`);assert.equal(acknowledgements,1);assert.equal(retries,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,2);assert.equal(f.state.modelCalls,0);
});

test('a queue delivery with multiple messages processes one and retries the rest without spending another D1 budget',async t=>{
 const f=fixture(t);await f.call('/api/work/availability',{method:'POST',body:{requestId:crypto.randomUUID(),expectedRevision:0,available:true}});
 f.ops.prepare('UPDATE ops_work_routing_config SET activated_at=?').run(new Date(Date.now()-3600000).toISOString());
 const created=new Date(Date.now()-60000).toISOString();f.insert('parts_requests',{id:'queue-batch-lead',status:'new',created_at:created,updated_at:created});f.insert('orders',{id:'queue-batch-order',status:'pending',assigned_to:'',created_at:created,updated_at:created});f.queries.length=0;
 const acknowledgements=[],retries=[];let firstFinished=0,retryStatements=-1;
 await worker.queue({messages:[{body:{kind:'work-routing'},ack(){acknowledgements.push('first');firstFinished=f.queries.length;},retry(){retries.push('first');}},{body:{kind:'work-routing'},ack(){acknowledgements.push('second');},retry(options){retries.push('second');retryStatements=f.queries.length;assert.deepEqual(options,{delaySeconds:60});}}]},f.env,{});
 assert.deepEqual(acknowledgements,['first']);assert.deepEqual(retries,['second']);assert.equal(retryStatements,firstFinished);assert.equal(f.queries.length,firstFinished);assert.ok(firstFinished<=50,`observed ${firstFinished} queue statements`);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,2);
});

test('JustCall sync route reads call history for an assigned record and never dials',async t=>{
 const f=fixture(t);
 const missing=await f.call('/api/crm/justcall',{method:'POST',body:{module:'leads',recordId:'own-lead'}});
 assert.equal(missing.response.status,503);assert.equal(missing.data.code,'JUSTCALL_NOT_CONFIGURED');
 assert.equal((await f.call('/api/crm/justcall')).response.status,405);
 f.env.JUSTCALL_API_KEY='fixture-key';f.env.JUSTCALL_API_SECRET='fixture-secret';
 f.source.prepare("UPDATE parts_requests SET phone='(555) 010-1234' WHERE id IN ('own-lead','other-lead')").run();
 const requests=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{requests.push({url:String(url),init});return new Response(JSON.stringify({data:[{id:9301,contact_number:'15550101234',call_date:'2026-11-14',call_time:'09:30:00',call_info:{direction:'Incoming',type:'Answered'},call_duration:{total_duration:42}}],next_page_link:null}),{headers:{'content-type':'application/json'}});});
 const synced=await f.call('/api/crm/justcall',{method:'POST',body:{module:'leads',recordId:'own-lead'}});
 assert.equal(synced.response.status,200);assert.equal(synced.data.saved,1);assert.equal(synced.data.justcall.calls[0].id,'9301');
 assert.equal(requests.length,1);assert.equal(requests[0].init.method,'GET');assert.equal(new URL(requests[0].url).hostname,'api.justcall.io');
 const record=await f.call('/api/crm/records/leads/own-lead');assert.equal(record.data.justcall.calls[0].durationSeconds,42);
 const settings=await f.call('/api/crm/settings');assert.equal(settings.data.connections.justcall.apiConnected,true);
 assert.equal((await f.call('/api/crm/justcall',{method:'POST',body:{module:'leads',recordId:'other-lead'}})).response.status,403);
 assert.equal((await f.call('/api/crm/justcall',{method:'POST',body:{module:'leads',recordId:'own-lead',number:'15550109999'}})).response.status,400);
 assert.equal(requests.length,1);
});
