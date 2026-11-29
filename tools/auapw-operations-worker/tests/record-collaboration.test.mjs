import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {SOURCE_COLUMNS} from '../src/schema.js';
import {readCollaborativeRecord,getRecordCollaboration,getCollaborationReceipt,mutateRecordCollaboration,getDepartmentSettings,saveDepartmentSettings,listHandoffs,assignAvailableHandoffs,decorateRecordRows} from '../src/record-collaboration.js';

const SALES={id:'collab-sales',name:'Synthetic Sales',email:'sales@example.invalid',role:'sales',is_active:1};
const A={id:'collab-staff-a',name:'Synthetic Buyer',email:'buyer@example.invalid',role:'staff',is_active:1};
const B={id:'collab-staff-b',name:'Synthetic Support',email:'support@example.invalid',role:'staff',is_active:1};
const MANAGER={id:'collab-manager',name:'Synthetic Manager',email:'manager@example.invalid',role:'manager',is_active:1};
const ADMIN={id:'collab-admin',name:'Synthetic Admin',email:'admin@example.invalid',role:'admin',is_active:1};
const NOW='2026-11-28T10:00:00.000Z';
const input=(action,module,recordId,fields={})=>({action,requestId:crypto.randomUUID(),module,recordId,...fields});

function fixture(t){
 const source=new DatabaseSync(':memory:'),ops=new DatabaseSync(':memory:');t.after(()=>{source.close();ops.close();});ops.exec('PRAGMA foreign_keys=ON');
 for(const table of ['users','parts_requests','orders'])source.exec('CREATE TABLE '+table+' ('+SOURCE_COLUMNS[table].map(c=>'"'+c.key+'" '+c.sqlType).join(',')+')');
 for(const person of [SALES,A,B,MANAGER,ADMIN])source.prepare('INSERT INTO users(id,name,email,role,is_active,must_change_password) VALUES(?,?,?,?,?,0)').run(person.id,person.name,person.email,person.role,person.is_active);
 for(const file of ['schema.sql','manual-records-schema.sql','routing-schema.sql','collaboration-schema.sql'])ops.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 const queries=[],state={failAudit:false,loseAck:false,beforeBatch:null,afterRead:null,delayPersonRead:0};
 function adapter(sql,readOnly){return {prepare(query){if(readOnly)assert.match(query,/^SELECT\b/,'Source commerce and identity are read-only');function bound(params=[]){
  const log=()=>{assert.ok(params.length<=100,'D1 parameter limit');queries.push({query,params,readOnly});};
  const run=()=>{log();if(state.failAudit&&query.startsWith('INSERT INTO events'))throw Error('SYNTHETIC_AUDIT_FAILURE');const value=sql.prepare(query).run(...params);return {meta:{changes:value.changes}};};
  const after=()=>{if(state.afterRead)state.afterRead(query,readOnly);};
  return {bind:(...next)=>bound(next),async first(){log();const value=sql.prepare(query).get(...params)||null;if(readOnly&&state.delayPersonRead&&query.includes('FROM users WHERE id='))await new Promise(r=>setTimeout(r,state.delayPersonRead));after();return value;},async all(){log();const value=sql.prepare(query).all(...params);after();return {results:value};},async run(){return run();},_run:run};
 }return bound();},async batch(statements){assert.equal(readOnly,false);if(state.beforeBatch){const fn=state.beforeBatch;state.beforeBatch=null;await fn();}sql.exec('BEGIN IMMEDIATE');let result;try{result=statements.map(s=>s._run());sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}if(state.loseAck){state.loseAck=false;throw Error('SYNTHETIC_LOST_ACK');}return result;}};}
 const env={OPS:adapter(ops,false),READ:adapter(source,true)};
 const record=(module,id,{owner=SALES.id,withState=true,manual=false,sourceValue='',extra={}}={})=>{
  const row={id,status:module==='leads'?'new':'pending',created_at:NOW,updated_at:NOW,...(module==='leads'?{name:'Synthetic customer',email:'qa@example.invalid',part_description:'Synthetic part',source:sourceValue}:{customer_name:'Synthetic buyer',payment_status:'unpaid',total_cents:50000,currency:'USD'}),...extra};
  if(manual)ops.prepare('INSERT INTO ops_manual_records(id,module,request_id,actor_id,actor_name,actor_role,payload_hash,record_json,receipt_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,module,crypto.randomUUID(),SALES.id,SALES.name,SALES.role,'a'.repeat(64),JSON.stringify({...row,origin:'manual',status:'new'}),'{}',NOW,NOW);
  else {const keys=Object.keys(row);source.prepare('INSERT INTO '+(module==='leads'?'parts_requests':'orders')+' ('+keys.map(k=>'"'+k+'"').join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').run(...keys.map(k=>row[k]));}
  if(withState)ops.prepare("INSERT INTO record_state(module,record_id,status,assigned_to,assigned_name,updated_at) VALUES(?,?,'unreviewed',?,?,?)").run(module,id,owner,owner,NOW);return row;
 };
 const mutate=(value,user=SALES,options={})=>mutateRecordCollaboration(env,user,value,{verifySession:async()=>user,...options});
 const close=(module,id,user=SALES,extra={})=>mutate(input('close_deal',module,id,{expectedUpdatedAt:ops.prepare('SELECT updated_at FROM record_state WHERE module=? AND record_id=?').get(module,id)?.updated_at||null,note:'Synthetic handoff note',...extra}),user);
 const departments=(members={buying:[A.id],support:[B.id]},extra={})=>saveDepartmentSettings(env,ADMIN,{requestId:crypto.randomUUID(),expectedRevision:ops.prepare('SELECT revision FROM ops_department_config WHERE id=1').get().revision,members,...extra},{verifySession:async()=>ADMIN});
 const available=(person,{online=true,optIn=true,expiresAt=new Date(Date.now()+300000).toISOString()}={})=>{ops.prepare('INSERT OR REPLACE INTO ops_work_availability(user_id,user_role,available,revision,last_request_id,heartbeat_at,lease_expires_at,updated_at) VALUES(?,?,?,1,?,?,?,?)').run(person.id,person.role,optIn?1:0,crypto.randomUUID(),NOW,expiresAt,NOW);if(online)ops.prepare('INSERT OR REPLACE INTO ops_staff_presence(user_id,user_role,heartbeat_at,lease_expires_at) VALUES(?,?,?,?)').run(person.id,person.role,NOW,expiresAt);};
 const count=table=>ops.prepare('SELECT count(*) AS n FROM '+table).get().n;
 return {source,ops,env,queries,state,record,mutate,close,departments,available,count};
}

test('closing an owned deal atomically creates both handoffs and preserves source commerce and sales ownership',async t=>{
 for(const manual of [false,true]){const f=fixture(t),id=manual?'manual-order:'+crypto.randomUUID():'source-order';f.record('orders',id,{manual});const before=manual?f.ops.prepare('SELECT record_json FROM ops_manual_records WHERE id=?').get(id).record_json:f.source.prepare('SELECT * FROM orders WHERE id=?').get(id);f.queries.length=0;
  const result=await f.close('orders',id);assert.equal(result.kind,'close_deal');assert.equal(result.result.workflowStatus,'confirmed');assert.deepEqual(result.current.handoffs.map(h=>h.department),['buying','support']);assert.equal(f.count('ops_deal_handoffs'),2);assert.equal(f.count('ops_collaboration_requests'),1);assert.equal(f.count('ops_record_messages'),1);const state=f.ops.prepare('SELECT * FROM record_state WHERE record_id=?').get(id);assert.equal(state.status,'confirmed');assert.equal(state.assigned_to,SALES.id);
  assert.deepEqual(manual?f.ops.prepare('SELECT record_json FROM ops_manual_records WHERE id=?').get(id).record_json:f.source.prepare('SELECT * FROM orders WHERE id=?').get(id),before);assert.equal(f.ops.prepare("SELECT count(*) AS n FROM events WHERE action='deal_closed_handoff'").get().n,1);assert.ok(f.queries.length<=50,'bounded close and canonical receipt');t.diagnostic((manual?'Manual':'Source')+' close-deal statements: '+f.queries.length);
 }
});

test('two concurrent close requests cannot create duplicate tasks or notes',async t=>{
 const f=fixture(t);f.record('leads','lead-one');const first=input('close_deal','leads','lead-one',{expectedUpdatedAt:NOW,note:'First note'}),second=input('close_deal','leads','lead-one',{expectedUpdatedAt:NOW,note:'Second note'});const results=await Promise.allSettled([f.mutate(first),f.mutate(second)]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected'&&x.reason.status===409).length,1);assert.equal(f.count('ops_deal_handoffs'),2);assert.equal(f.count('ops_record_messages'),1);assert.equal(f.count('ops_collaboration_requests'),1);
});

test('lost close acknowledgement and simultaneous same-UUID retries return the original receipt once',async t=>{
 const f=fixture(t);f.record('orders','order-one');const value=input('close_deal','orders','order-one',{expectedUpdatedAt:NOW,note:'Original note'});f.state.loseAck=true;const results=await Promise.all([f.mutate(value),f.mutate(value)]);assert.ok(results.every(result=>result.requestId===value.requestId));assert.equal(f.count('ops_deal_handoffs'),2);assert.equal(f.count('ops_record_messages'),1);assert.equal(f.count('ops_collaboration_requests'),1);const receipt=await getCollaborationReceipt(f.env,SALES,value.requestId);assert.equal(receipt.duplicate,true);await assert.rejects(f.mutate({...value,note:'Changed'}),e=>e.code==='COLLABORATION_REQUEST_CONFLICT');await assert.rejects(getCollaborationReceipt(f.env,B,value.requestId),e=>e.status===404);
});

test('audit failure rolls back the confirmed workflow, both tasks, note, and request receipt',async t=>{
 const f=fixture(t);f.record('orders','order-one');f.state.failAudit=true;await assert.rejects(f.close('orders','order-one'),e=>e.code==='COLLABORATION_SAVE_UNCERTAIN');assert.equal(f.ops.prepare("SELECT status FROM record_state WHERE record_id='order-one'").get().status,'unreviewed');for(const table of ['ops_deal_handoffs','ops_record_messages','ops_collaboration_requests'])assert.equal(f.count(table),0);
});

test('close and attribution require current native ownership or manager access, including the transaction race',async t=>{
 const f=fixture(t);f.record('orders','order-one');await f.departments();await f.close('orders','order-one');assert.equal((await getRecordCollaboration(f.env,A,'orders','order-one')).canCloseDeal,false);await assert.rejects(f.mutate(input('attribution','orders','order-one',{expectedRevision:0,platform:'google_ads'}),A),e=>e.status===403);
 f.record('orders','order-two');f.state.beforeBatch=()=>f.ops.prepare("UPDATE record_state SET assigned_to=? WHERE record_id='order-two'").run(B.id);await assert.rejects(f.close('orders','order-two'),e=>e.status===409);assert.equal(f.ops.prepare("SELECT count(*) AS n FROM ops_deal_handoffs WHERE record_id='order-two'").get().n,0);
 f.record('orders','manager-order',{owner:B.id});assert.equal((await f.close('orders','manager-order',MANAGER)).current.handoffs.length,2);
});

test('source and manual collaboration reads honor native ownership and configured department access',async t=>{
 const f=fixture(t);f.record('leads','lead-one');const manual='manual-order:'+crypto.randomUUID();f.record('orders',manual,{manual:true,extra:{password:'PRIVATE_VALUE',access_token:'PRIVATE_TOKEN'}});for(const [module,id] of [['leads','lead-one'],['orders',manual]]){await assert.rejects(readCollaborativeRecord(f.env,A,module,id),e=>e.status===403);await f.close(module,id);}await f.departments();
 for(const [module,id] of [['leads','lead-one'],['orders',manual]]){const result=await readCollaborativeRecord(f.env,A,module,id);assert.equal(result.id,id);assert.doesNotMatch(JSON.stringify(result),/PRIVATE_VALUE|PRIVATE_TOKEN|password|access_token/);}assert.equal((await listHandoffs(f.env,A)).rows.length,2);assert.equal((await listHandoffs(f.env,SALES)).rows.length,0);
});

test('changing department members requeues unfinished tasks and revokes old department access',async t=>{
 const f=fixture(t);f.record('orders','order-one');await f.departments({buying:[A.id],support:[]});const closed=await f.close('orders','order-one'),task=closed.current.handoffs.find(x=>x.department==='buying');await f.mutate(input('handoff','orders','order-one',{id:task.id,expectedRevision:task.revision,status:'in_progress'}),A);await f.departments({buying:[B.id],support:[]});
 const saved=f.ops.prepare('SELECT * FROM ops_deal_handoffs WHERE id=?').get(task.id);assert.equal(saved.assigned_to,'');assert.equal(saved.status,'queued');assert.equal(saved.revision,3);await assert.rejects(readCollaborativeRecord(f.env,A,'orders','order-one'),e=>e.status===403);assert.equal((await listHandoffs(f.env,A)).rows.length,0);assert.equal((await listHandoffs(f.env,B)).rows.length,1);
});

test('department membership requires active Staff accounts and administrative access',async t=>{
 const f=fixture(t);for(const user of [SALES,A,MANAGER,{...ADMIN,is_active:0}])await assert.rejects(getDepartmentSettings(f.env,user),e=>e.status===403);for(const id of [SALES.id,MANAGER.id,'missing'])await assert.rejects(f.departments({buying:[id],support:[]}),e=>e.status===400);f.source.prepare('UPDATE users SET is_active=0 WHERE id=?').run(A.id);await assert.rejects(f.departments({buying:[A.id],support:[]}),e=>e.status===400);assert.equal(f.count('ops_department_members'),0);
});

test('concurrent department revisions cannot overwrite the winning configuration',async t=>{
 const f=fixture(t),first={requestId:crypto.randomUUID(),expectedRevision:0,members:{buying:[A.id],support:[]}},second={requestId:crypto.randomUUID(),expectedRevision:0,members:{buying:[B.id],support:[]}},options={verifySession:async()=>ADMIN};const results=await Promise.allSettled([saveDepartmentSettings(f.env,ADMIN,first,options),saveDepartmentSettings(f.env,ADMIN,second,options)]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected'&&x.reason.status===409).length,1);assert.equal((await getDepartmentSettings(f.env,ADMIN)).revision,1);assert.equal(f.count('ops_department_members'),1);
});

test('handoff updates claim only an eligible own or unassigned task and enforce revision/status rules',async t=>{
 const f=fixture(t);f.record('orders','order-one');await f.departments({buying:[A.id,B.id],support:[]});const close=await f.close('orders','order-one'),task=close.current.handoffs.find(x=>x.department==='buying');const start=input('handoff','orders','order-one',{id:task.id,expectedRevision:1,status:'in_progress'}),saved=await f.mutate(start,A);assert.equal(saved.current.handoffs.find(x=>x.id===task.id).assignedTo,A.id);await assert.rejects(f.mutate(input('handoff','orders','order-one',{id:task.id,expectedRevision:2,status:'completed'}),B),e=>e.status===403);await assert.rejects(f.mutate(input('handoff','orders','order-one',{id:task.id,expectedRevision:1,status:'completed'}),A),e=>e.status===409);await f.mutate(input('handoff','orders','order-one',{id:task.id,expectedRevision:2,status:'completed'}),A);await assert.rejects(f.mutate(input('handoff','orders','order-one',{id:task.id,expectedRevision:3,status:'in_progress'}),A),e=>e.status===403);assert.equal(f.ops.prepare('SELECT status FROM ops_deal_handoffs WHERE id=?').get(task.id).status,'completed');
});

test('a membership change at the handoff transaction cannot update the old task',async t=>{
 const f=fixture(t);f.record('orders','order-one');await f.departments({buying:[A.id],support:[]});const close=await f.close('orders','order-one'),task=close.current.handoffs.find(x=>x.department==='buying');f.state.beforeBatch=()=>f.ops.prepare('DELETE FROM ops_department_members WHERE user_id=?').run(A.id);await assert.rejects(f.mutate(input('handoff','orders','order-one',{id:task.id,expectedRevision:1,status:'in_progress'}),A),e=>e.status===409);assert.equal(f.ops.prepare('SELECT revision FROM ops_deal_handoffs WHERE id=?').get(task.id).revision,1);
});

test('department tasks must be started before completion, and an old start receipt does not reopen them',async t=>{
 const f=fixture(t);f.record('orders','order-one');await f.departments({buying:[A.id],support:[]});const closed=await f.close('orders','order-one'),task=closed.current.handoffs.find(x=>x.department==='buying');await assert.rejects(f.mutate(input('handoff','orders','order-one',{id:task.id,expectedRevision:1,status:'completed'}),A),e=>e.code==='COLLABORATION_INVALID_TRANSITION');
 const start=input('handoff','orders','order-one',{id:task.id,expectedRevision:1,status:'in_progress'});await f.mutate(start,A);await assert.rejects(f.mutate(input('handoff','orders','order-one',{id:task.id,expectedRevision:2,status:'in_progress'}),A),e=>e.code==='COLLABORATION_INVALID_TRANSITION');await f.mutate(input('handoff','orders','order-one',{id:task.id,expectedRevision:2,status:'completed'}),A);const replay=await f.mutate(start,A);assert.equal(replay.duplicate,true);assert.equal(replay.result.status,'in_progress');assert.equal(replay.current.handoffs.find(x=>x.id===task.id).status,'completed');assert.equal(replay.current.handoffs.find(x=>x.id===task.id).revision,3);assert.equal(f.ops.prepare("SELECT count(*) AS n FROM events WHERE action='department_handoff_updated'").get().n,2);
});

test('internal messages are actor-bound, idempotent, auditable and never sent to a provider',async t=>{
 const f=fixture(t);f.record('orders','order-one');const value=input('message','orders','order-one',{body:'Synthetic internal update'}),first=await f.mutate(value),second=await f.mutate(value);assert.equal(second.result.id,first.result.id);assert.equal(second.duplicate,true);assert.equal(f.count('ops_record_messages'),1);assert.equal(f.ops.prepare("SELECT count(*) AS n FROM events WHERE action='record_message_added'").get().n,1);assert.equal(first.current.messages[0].actorId,SALES.id);assert.equal(first.current.messages[0].body,value.body);await assert.rejects(f.mutate({...value,body:'Different'}),e=>e.status===409);await assert.rejects(f.mutate({...value,requestId:crypto.randomUUID(),actorId:ADMIN.id}),e=>e.status===400);
 const other=input('message','orders','order-one',{body:'Must roll back'});f.state.failAudit=true;await assert.rejects(f.mutate(other),e=>e.code==='COLLABORATION_SAVE_UNCERTAIN');assert.equal(f.count('ops_record_messages'),1);f.state.failAudit=false;f.ops.prepare("UPDATE record_state SET assigned_to=? WHERE record_id='order-one'").run(B.id);await assert.rejects(getCollaborationReceipt(f.env,SALES,value.requestId),e=>e.status===403);
});

test('marketing attribution is explicit, revisioned, and never invents ads from page or popup source',async t=>{
 const f=fixture(t);for(const [id,source,label] of [['unknown','', 'Unknown / not captured'],['page','page','Website form'],['popup','popup','Website popup'],['other','mystery-channel','Unknown / not captured']]){f.record('leads',id,{sourceValue:source});const state=await getRecordCollaboration(f.env,SALES,'leads',id);assert.equal(state.attribution.label,label);assert.notEqual(state.attribution.platform,'google_ads');}
 const request=input('attribution','leads','unknown',{expectedRevision:0,platform:'google_ads',campaign:'Synthetic campaign',medium:'cpc'}),saved=await f.mutate(request);assert.equal(saved.current.attribution.origin,'staff_recorded');assert.equal(saved.current.attribution.revision,1);assert.equal(saved.current.attribution.platform,'google_ads');assert.equal(f.source.prepare("SELECT source FROM parts_requests WHERE id='unknown'").get().source,'');await assert.rejects(f.mutate(input('attribution','leads','unknown',{expectedRevision:0,platform:'facebook'})),e=>e.status===409);
 const decorated=await decorateRecordRows(f.env,SALES,'leads',[{id:'unknown',source:''},{id:'page',source:'page'}]);assert.equal(decorated[0].marketing_platform,'Google Ads');assert.equal(decorated[1].marketing_platform,'Website form');
});

test('fresh session and exact current actor are required immediately before every write',async t=>{
 for(const user of [null,{...SALES,id:B.id},{...SALES,role:'staff'},{...SALES,is_active:0}]){const f=fixture(t);f.record('orders','order-one');await assert.rejects(f.mutate(input('message','orders','order-one',{body:'Not saved'}),SALES,{verifySession:async()=>user}),e=>[401,403].includes(e.status));assert.equal(f.count('ops_record_messages'),0);}
});

test('department auto-assignment uses only online available eligible Staff and rotates fairly',async t=>{
 const f=fixture(t);await f.departments({buying:[A.id,B.id],support:[]});for(const id of ['order-one','order-two']){f.record('orders',id);await f.close('orders',id);}f.available(A);f.available(B);f.queries.length=0;const result=await assignAvailableHandoffs(f.env,{limit:2});assert.equal(result.assigned,2);assert.deepEqual(new Set(f.ops.prepare("SELECT assigned_to FROM ops_deal_handoffs WHERE department='buying'").all().map(x=>x.assigned_to)),new Set([A.id,B.id]));assert.equal(f.ops.prepare('SELECT last_sequence FROM ops_department_config WHERE id=1').get().last_sequence,2);assert.ok(f.ops.prepare('SELECT assigned_to FROM record_state').all().every(x=>x.assigned_to===SALES.id));assert.ok(f.queries.length<=50);assert.equal(f.ops.prepare("SELECT count(*) AS n FROM events WHERE action='department_task_assigned'").get().n,2);
});

test('offline, opted-out, inactive and security-incomplete staff cannot receive department tasks',async t=>{
 for(const condition of ['offline','opted_out','inactive','password']){const f=fixture(t);await f.departments({buying:[A.id],support:[]});f.record('orders','order-one');await f.close('orders','order-one');f.available(A,{online:condition!=='offline',optIn:condition!=='opted_out'});if(condition==='inactive')f.source.prepare('UPDATE users SET is_active=0 WHERE id=?').run(A.id);if(condition==='password')f.source.prepare('UPDATE users SET must_change_password=1 WHERE id=?').run(A.id);assert.equal((await assignAvailableHandoffs(f.env)).assigned,0,condition);assert.equal(f.ops.prepare('SELECT last_sequence FROM ops_department_config WHERE id=1').get().last_sequence,0);}
});

test('offline and membership races at the assignment transaction cannot claim a task',async t=>{
 for(const change of ['offline','membership']){const f=fixture(t);await f.departments({buying:[A.id],support:[]});f.record('orders','order-one');await f.close('orders','order-one');f.available(A);f.state.beforeBatch=()=>change==='offline'?f.ops.prepare('UPDATE ops_work_availability SET available=0,revision=revision+1 WHERE user_id=?').run(A.id):f.ops.prepare('DELETE FROM ops_department_members WHERE user_id=?').run(A.id);assert.equal((await assignAvailableHandoffs(f.env,{limit:1})).assigned,0);assert.equal(f.ops.prepare('SELECT last_sequence FROM ops_department_config WHERE id=1').get().last_sequence,0);}
});

test('a queue read does not return a task reassigned to another staff member during the read',async t=>{
 const f=fixture(t);await f.departments({buying:[A.id,B.id],support:[]});f.record('orders','order-one');const closed=await f.close('orders','order-one'),task=closed.current.handoffs.find(x=>x.department==='buying');f.ops.prepare('UPDATE ops_deal_handoffs SET assigned_to=? WHERE id=?').run(A.id,task.id);let changed=false;f.state.afterRead=query=>{if(!changed&&query.startsWith('SELECT h.* FROM ops_deal_handoffs')){changed=true;f.ops.prepare('UPDATE ops_deal_handoffs SET assigned_to=?,revision=revision+1 WHERE id=?').run(B.id,task.id);}};
 const result=await listHandoffs(f.env,A).catch(error=>{assert.equal(error.code,'COLLABORATION_SCOPE_CHANGED');return null;});if(result)assert.equal(result.rows.length,0,'stale prior-assignee task must be suppressed');
});

test('a lease that expires during the authoritative identity read is not assigned',async t=>{
 const f=fixture(t);await f.departments({buying:[A.id],support:[]});f.record('orders','order-one');await f.close('orders','order-one');f.available(A,{expiresAt:new Date(Date.now()+60).toISOString()});f.state.delayPersonRead=120;const result=await assignAvailableHandoffs(f.env,{limit:1});assert.equal(result.assigned,0,'expired presence and availability cannot be used after the identity read');
});

test('the manual schema blocks an embedded identifier mismatch before collaboration can read it',async t=>{
 const f=fixture(t),id='manual-order:'+crypto.randomUUID();f.record('orders',id,{manual:true});const record=JSON.parse(f.ops.prepare('SELECT record_json FROM ops_manual_records WHERE id=?').get(id).record_json);record.id='manual-order:'+crypto.randomUUID();assert.throws(()=>f.ops.prepare('UPDATE ops_manual_records SET record_json=? WHERE id=?').run(JSON.stringify(record),id),/CHECK constraint/);assert.equal((await readCollaborativeRecord(f.env,SALES,'orders',id)).id,id);
});

test('full collaboration reads recheck assignment after loading messages and activity',async t=>{
 const f=fixture(t);f.record('orders','order-one');let changed=false;f.state.afterRead=query=>{if(!changed&&query.includes('FROM ops_record_messages WHERE module=')){changed=true;f.ops.prepare("UPDATE record_state SET assigned_to=? WHERE record_id='order-one'").run(B.id);}};await assert.rejects(getRecordCollaboration(f.env,SALES,'orders','order-one'),e=>e.code==='COLLABORATION_RECORD_FORBIDDEN');
});

test('department routing audit failure rolls back task ownership and both fairness sequences',async t=>{
 const f=fixture(t);await f.departments({buying:[A.id],support:[]});f.record('orders','order-one');await f.close('orders','order-one');f.available(A);f.state.failAudit=true;await assert.rejects(assignAvailableHandoffs(f.env,{limit:1}));assert.equal(f.ops.prepare("SELECT assigned_to FROM ops_deal_handoffs WHERE department='buying'").get().assigned_to,'');assert.equal(f.ops.prepare('SELECT last_sequence FROM ops_department_config WHERE id=1').get().last_sequence,0);assert.equal(f.ops.prepare("SELECT last_assigned_sequence FROM ops_department_members WHERE department='buying'").get().last_assigned_sequence,0);
});

test('up to 200 configured department memberships use bounded JSON inserts and query counts',async t=>{
 const f=fixture(t),members={buying:[],support:[]};for(const department of ['buying','support'])for(let index=0;index<100;index++){const id='bulk-'+department+'-'+index;members[department].push(id);f.source.prepare("INSERT INTO users(id,name,email,role,is_active,must_change_password) VALUES(?,?,?,'staff',1,0)").run(id,'Synthetic staff',id+'@example.invalid');}f.queries.length=0;const saved=await f.departments(members);assert.equal(saved.current.members.buying.length,100);assert.equal(saved.current.members.support.length,100);assert.equal(f.count('ops_department_members'),200);assert.ok(f.queries.length<=50);assert.ok(f.queries.every(query=>query.params.length<=100));t.diagnostic('200-membership settings update: '+f.queries.length+' statements.');
});

test('collaboration migration can be replayed without resetting saved membership, handoffs or audit',async t=>{
 const f=fixture(t);await f.departments();f.record('orders','order-one');await f.close('orders','order-one');const counts=['ops_department_members','ops_deal_handoffs','ops_collaboration_requests','events'].map(f.count);f.ops.exec(readFileSync(new URL('../collaboration-schema.sql',import.meta.url),'utf8'));assert.deepEqual(['ops_department_members','ops_deal_handoffs','ops_collaboration_requests','events'].map(f.count),counts);
});
