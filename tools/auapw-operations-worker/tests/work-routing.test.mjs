import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {workRoutingMeta,getWorkAvailability,setWorkAvailability,heartbeatWorkAvailability,getAvailabilityRequest,getTeamPresence,assignAvailableWork} from '../src/work-routing.js';
import {readManualRecord} from '../src/manual-records.js';

const A={id:'routing-a',name:'Synthetic Sales',email:'sales@example.invalid',role:'sales',is_active:1};
const B={id:'routing-b',name:'Synthetic Staff',email:'staff@example.invalid',role:'staff',is_active:1};
const MANAGER={id:'routing-manager',name:'Synthetic Manager',email:'manager@example.invalid',role:'manager',is_active:1};
const ADMIN={id:'routing-admin',name:'Synthetic Admin',email:'admin@example.invalid',role:'admin',is_active:1};
const request=(extra={})=>({requestId:crypto.randomUUID(),expectedRevision:0,available:true,...extra});

function fixture(t,{routing=true}={}){
 const source=new DatabaseSync(':memory:'),ops=new DatabaseSync(':memory:');t.after(()=>{source.close();ops.close();});
 source.exec('CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,is_active INTEGER,must_change_password INTEGER DEFAULT 0,totp_enabled INTEGER DEFAULT 1);CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT);CREATE TABLE parts_requests(id TEXT PRIMARY KEY,status TEXT,created_at TEXT,updated_at TEXT);CREATE TABLE orders(id TEXT PRIMARY KEY,status TEXT,assigned_to TEXT,created_at TEXT,updated_at TEXT);');
 for(const user of [A,B,MANAGER,ADMIN])source.prepare('INSERT INTO users(id,name,email,role,is_active) VALUES(?,?,?,?,?)').run(user.id,user.name,user.email,user.role,user.is_active);
 source.prepare('INSERT INTO settings VALUES(?,?)').run('require_2fa_sales','0');
 for(const file of ['schema.sql','manual-records-schema.sql',...(routing?['routing-schema.sql','collaboration-schema.sql']:[])])ops.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 const activated=new Date(Date.now()-3600000).toISOString();if(routing)ops.prepare('UPDATE ops_work_routing_config SET activated_at=? WHERE id=1').run(activated);
 const queries=[],state={failAudit:false,loseAck:false,beforeClaim:null,beforeHeartbeat:null,beforeSourceCheck:null,beforeCursor:null,beforeLeaseExpiry:null};
 function adapter(sql,readOnly){return {prepare(query){
  if(readOnly)assert.match(query,/^SELECT\b/,'identity and commerce writes are forbidden');
  function bound(params=[]){
   function record(){assert.ok(params.length<=100,'D1 parameter bound');queries.push({query,params,readOnly});if(readOnly&&query.includes('JOIN users u ON')&&state.beforeSourceCheck){const callback=state.beforeSourceCheck;state.beforeSourceCheck=null;callback();}}
   function run(){
    record();
    if(!readOnly&&/^(?:INSERT INTO|UPDATE) record_state\b/.test(query)&&state.beforeClaim){const callback=state.beforeClaim;state.beforeClaim=null;callback();}
    if(!readOnly&&query.startsWith('UPDATE ops_work_availability SET heartbeat_at=')&&state.beforeHeartbeat){const callback=state.beforeHeartbeat;state.beforeHeartbeat=null;callback();}
    if(!readOnly&&query.startsWith('UPDATE ops_work_availability SET lease_expires_at=')&&state.beforeLeaseExpiry){const callback=state.beforeLeaseExpiry;state.beforeLeaseExpiry=null;callback();}
    if(!readOnly&&query.startsWith('INSERT INTO ops_work_routing_cursors')&&state.beforeCursor){const callback=state.beforeCursor;state.beforeCursor=null;callback();}
    if(state.failAudit&&query.startsWith('INSERT INTO events')&&query.includes('record_auto_assigned'))throw Error('SYNTHETIC_AUDIT_FAILURE');
    const result=sql.prepare(query).run(...params);return {meta:{changes:result.changes}};
   }
   return {bind:(...next)=>bound(next),async first(){record();return sql.prepare(query).get(...params)||null;},async all(){record();return {results:sql.prepare(query).all(...params)};},async run(){return run();},_run:run};
  }return bound();
 },async batch(statements){assert.equal(readOnly,false);sql.exec('BEGIN IMMEDIATE');let result;try{result=statements.map(statement=>statement._run());sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}if(state.loseAck){state.loseAck=false;throw Error('SYNTHETIC_LOST_ACK');}return result;}};}
 const env={OPS:adapter(ops,false),READ:adapter(source,true)};
 const set=(value=request(),user=A,verifySession=async()=>user)=>setWorkAvailability(env,user,value,{verifySession});
 const heartbeat=(user=A,verifySession=async()=>user)=>heartbeatWorkAvailability(env,user,{verifySession});
 function record(module,id,{historical=false,status=module==='orders'?'pending':'new',assignedTo='',seconds=0}={}){
  const created=new Date(Date.parse(activated)+(historical?-60000:1000)+seconds*1000).toISOString();
  if(module==='leads')source.prepare('INSERT INTO parts_requests VALUES(?,?,?,?)').run(id,status,created,created);else source.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(id,status,assignedTo,created,created);return created;
 }
 function manual(module,{assignedTo='',status='unreviewed',historical=false}={}){
  const id='manual-'+(module==='leads'?'lead:':'order:')+crypto.randomUUID(),time=new Date(Date.parse(activated)+(historical?-1000:1000)).toISOString();
  const value={id,origin:'manual',status:'new',...(module==='orders'?{payment_status:'unpaid'}:{})};
  ops.prepare('INSERT INTO ops_manual_records(id,module,request_id,actor_id,actor_name,actor_role,payload_hash,record_json,receipt_json,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,module,crypto.randomUUID(),MANAGER.id,MANAGER.name,MANAGER.role,'a'.repeat(64),JSON.stringify(value),'{}',time,time);
  ops.prepare('INSERT INTO record_state(module,record_id,status,assigned_to,assigned_name,updated_at) VALUES(?,?,?,?,?,?)').run(module,id,status,assignedTo,assignedTo,time);return id;
 }
 return {env,source,ops,queries,state,activated,set,heartbeat,record,manual};
}

test('availability is initially off and only individual Sales/staff can opt in',async t=>{
 const f=fixture(t),state=await getWorkAvailability(f.env,A);assert.equal(state.available,false);assert.equal(state.online,false);assert.equal(state.revision,0);assert.equal(state.eligible,true);assert.equal(state.canSetAvailability,true);assert.equal(state.leaseSeconds,300);
 for(const user of [MANAGER,{...MANAGER,role:'admin'},{...A,email:'break-glass@local'},{...A,is_active:0},{...A,role:'customer'}])await assert.rejects(f.set(request(),user),error=>error.status===403);
 assert.equal((await workRoutingMeta(f.env,MANAGER)).eligible,false);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_availability').get().n,0);
});

test('missing routing storage reports unknown counts and disables controls',async t=>{
 const f=fixture(t,{routing:false}),state=await getWorkAvailability(f.env,A);assert.equal(state.storageReady,false);assert.equal(state.canSetAvailability,false);assert.equal(state.canHeartbeat,false);assert.equal(state.status,'storage_unavailable');assert.equal(state.assigned.total,null);assert.equal(state.recentAssignments,null);assert.equal(state.presence.online,null);
 await assert.rejects(getTeamPresence(f.env,ADMIN),error=>error.status===503);
});

test('availability mutation is actor-bound, revisioned, idempotent and recoverable after a lost acknowledgement',async t=>{
 const f=fixture(t),value=request();f.state.loseAck=true;const saved=await f.set(value);assert.equal(saved.availability.available,true);assert.equal(saved.availability.online,true);assert.equal(saved.availability.revision,1);assert.equal(saved.availability.lastRequestId,value.requestId);
 assert.equal((await f.set(value)).duplicate,true);assert.equal((await getAvailabilityRequest(f.env,A,value.requestId)).availability.lastRequestId,value.requestId);
 await assert.rejects(getAvailabilityRequest(f.env,B,value.requestId),error=>error.status===404);await assert.rejects(f.set({...value,available:false}),error=>error.code==='ROUTING_REQUEST_CONFLICT');
 assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_availability_requests').get().n,1);assert.equal(f.ops.prepare("SELECT count(*) AS n FROM events WHERE action='availability_changed'").get().n,1);
 const off=await f.set(request({expectedRevision:1,available:false}));assert.equal(off.current.available,false);const replay=await f.set(value);assert.equal(replay.availability.available,true);assert.equal(replay.current.available,false);assert.equal(replay.current.revision,2);
});

test('concurrent stale availability updates cannot overwrite the winning revision',async t=>{
 const f=fixture(t),results=await Promise.allSettled([f.set(request()),f.set(request({available:false}))]);assert.equal(results.filter(result=>result.status==='fulfilled').length,1);assert.equal(results.filter(result=>result.status==='rejected'&&result.reason.code==='ROUTING_REVISION_CONFLICT').length,1);assert.equal((await getWorkAvailability(f.env,A)).revision,1);
});

test('availability requires a current exact session and current active source identity',async t=>{
 for(const current of [null,{...A,id:B.id},{...A,role:'staff'}]){const f=fixture(t);await assert.rejects(f.set(request(),A,async()=>current),error=>error.code==='ROUTING_SESSION_CHANGED');assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_availability').get().n,0);}
 for(const change of ["is_active=0","must_change_password=1","role='manager'"]){const f=fixture(t);f.source.exec('UPDATE users SET '+change+" WHERE id='routing-a'");await assert.rejects(f.set(),error=>error.code==='ROUTING_SESSION_CHANGED');}
 const f=fixture(t);f.source.prepare('UPDATE users SET totp_enabled=0 WHERE id=?').run(A.id);f.source.prepare("UPDATE settings SET value='1' WHERE key='require_2fa_sales'").run();await assert.rejects(f.set(),error=>error.code==='ROUTING_SESSION_CHANGED');
});

test('heartbeat never opts in and cannot undo a concurrent unavailable toggle',async t=>{
 const f=fixture(t);assert.equal((await f.heartbeat()).available,false);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_availability').get().n,0);
 await f.set();f.ops.prepare("UPDATE ops_work_availability SET lease_expires_at='2000-01-01T00:00:00.000Z' WHERE user_id=?").run(A.id);
 assert.equal((await getWorkAvailability(f.env,A)).status,'offline');assert.equal((await f.heartbeat()).online,true);
 f.state.beforeHeartbeat=()=>f.ops.prepare('UPDATE ops_work_availability SET available=0,revision=revision+1,lease_expires_at=NULL WHERE user_id=?').run(A.id);
 const stopped=await f.heartbeat();assert.equal(stopped.available,false);assert.equal(stopped.online,false);assert.equal(stopped.leaseExpiresAt,null);
 assert.equal(stopped.presence.online,true,'staff presence is independent of receiving new work');
});

test('all individual staff roles can be present without opting in to new work, including while routing is paused',async t=>{
 const f=fixture(t);f.ops.prepare('UPDATE ops_work_routing_config SET enabled=0').run();
 for(const person of [A,B,MANAGER,ADMIN]){
  const before=await getWorkAvailability(f.env,person);assert.equal(before.canHeartbeat,true);assert.equal(before.presence.online,false);
  const state=await f.heartbeat(person);assert.equal(state.available,false);assert.equal(state.online,false);assert.equal(state.presence.online,true);assert.ok(state.presence.lastSeenAt);assert.ok(state.presence.leaseExpiresAt);
 }
 assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_availability').get().n,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_staff_presence').get().n,4);
 const shared={...ADMIN,id:'shared-admin',email:'break-glass@local'};assert.equal((await workRoutingMeta(f.env,shared)).canHeartbeat,false);assert.equal((await workRoutingMeta(f.env,shared)).canViewTeamPresence,true);
 await assert.rejects(f.heartbeat(shared),error=>error.status===403);
});

test('personal presence expires and never refreshes with a revoked or changed current identity',async t=>{
 const f=fixture(t);await f.heartbeat(A);f.ops.prepare("UPDATE ops_staff_presence SET lease_expires_at='2000-01-01T00:00:00.000Z' WHERE user_id=?").run(A.id);
 const expired=await getWorkAvailability(f.env,A);assert.equal(expired.presence.online,false);assert.ok(expired.presence.lastSeenAt);
 await assert.rejects(f.heartbeat(A,async()=>({...A,id:B.id})),error=>error.code==='ROUTING_SESSION_CHANGED');
 f.source.prepare('UPDATE users SET is_active=0 WHERE id=?').run(A.id);await assert.rejects(f.heartbeat(A),error=>error.code==='ROUTING_SESSION_CHANGED');assert.equal(f.ops.prepare('SELECT lease_expires_at FROM ops_staff_presence WHERE user_id=?').get(A.id).lease_expires_at,'2000-01-01T00:00:00.000Z');
});

test('administrators see current staff presence and recorded activity metadata without event contents or source secrets',async t=>{
 const f=fixture(t);await f.heartbeat(A);await f.heartbeat(MANAGER);f.source.prepare('UPDATE users SET is_active=0 WHERE id=?').run(B.id);
 const events=[['opened-old','record_opened','2026-01-01T00:00:00.000Z'],['opened-new','record_opened','2026-01-02T00:00:00.000Z'],['edited','note_added','2026-01-03T00:00:00.000Z'],['closed-deal','deal_closed_handoff','2026-01-04T00:00:00.000Z'],['unrelated','availability_changed','2026-01-05T00:00:00.000Z']];
 for(const [id,action,time] of events)f.ops.prepare('INSERT INTO events(id,actor_id,actor_role,action,module,record_id,detail,created_at) VALUES(?,?,?,?,?,?,?,?)').run(id,A.id,A.role,action,'leads','private-fixture-record','Private customer note not returned',time);
 for(const person of [A,B,MANAGER])await assert.rejects(getTeamPresence(f.env,person),error=>error.status===403);
 const response=await getTeamPresence(f.env,{...ADMIN,id:'shared-admin',email:'break-glass@local'});assert.equal(response.activityWindow,'all_recorded');assert.equal(response.staff.length,3);assert.equal(response.staff.some(person=>person.id===B.id),false);
 const sales=response.staff.find(person=>person.id===A.id);assert.equal(sales.online,true);assert.equal(sales.email,A.email);assert.equal(sales.viewCount,2);assert.equal(sales.lastOpenedAt,'2026-01-02T00:00:00.000Z');assert.equal(sales.lastEditedAt,'2026-01-04T00:00:00.000Z');
 const admin=response.staff.find(person=>person.id===ADMIN.id);assert.equal(admin.online,false);assert.equal(admin.lastSeenAt,null);assert.equal(admin.lastOpenedAt,null);assert.equal(admin.viewCount,0);
 assert.doesNotMatch(JSON.stringify(response),/private-fixture-record|Private customer|must_change_password|totp_enabled|require_2fa_sales/);
 f.source.prepare("UPDATE users SET role='staff' WHERE id=?").run(A.id);const changed=(await getTeamPresence(f.env,ADMIN)).staff.find(person=>person.id===A.id);assert.equal(changed.role,'staff');assert.equal(changed.online,false);assert.equal(changed.lastSeenAt,null);
});

test('expired and revoked availability never receives work',async t=>{
 for(const reason of ['offline','inactive','role','setup']){
  const f=fixture(t);await f.set();f.record('leads','lead-new');
  if(reason==='offline')f.ops.prepare("UPDATE ops_work_availability SET lease_expires_at='2000-01-01T00:00:00.000Z'").run();
  if(reason==='inactive')f.source.prepare('UPDATE users SET is_active=0 WHERE id=?').run(A.id);
  if(reason==='role')f.source.prepare("UPDATE users SET role='manager' WHERE id=?").run(A.id);
  if(reason==='setup')f.source.prepare('UPDATE users SET must_change_password=1 WHERE id=?').run(A.id);
  const result=await assignAvailableWork(f.env);assert.equal(result.assigned,0);assert.equal(result.reason,'no_available_staff');assert.equal(f.ops.prepare('SELECT count(*) AS n FROM record_state').get().n,0);
 }
});

test('no eligible assignee leaves new work untouched and does not advance its cursor',async t=>{
 const f=fixture(t);f.record('leads','lead-awaiting');assert.equal((await assignAvailableWork(f.env)).assigned,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_routing_cursors').get().n,0);
 await f.set();assert.equal((await assignAvailableWork(f.env)).assigned,1);assert.equal(f.ops.prepare('SELECT assigned_to FROM record_state WHERE record_id=?').get('lead-awaiting').assigned_to,A.id);
});

test('bounded routing rotates fairly between currently available staff and does not create a historical backlog',async t=>{
 const f=fixture(t);await f.set();await f.set(request(),B);f.record('leads','historical',{historical:true});
 for(let i=0;i<6;i++)f.record('leads','new-'+i,{seconds:i});
 const first=await assignAvailableWork(f.env,{limit:100});assert.equal(first.assigned,5);assert.equal((await assignAvailableWork(f.env)).assigned,1);
 const assigned=f.ops.prepare('SELECT assigned_to,sequence FROM ops_work_assignments ORDER BY sequence').all();assert.deepEqual(assigned.map(row=>row.assigned_to),[A.id,B.id,A.id,B.id,A.id,B.id]);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM record_state WHERE record_id=?').get('historical').n,0);
 const own=await getWorkAvailability(f.env,A);assert.deepEqual(own.assigned,{leads:3,orders:0,total:3});assert.equal(own.recentAssignments,3);assert.ok(f.queries.filter(query=>query.readOnly).every(query=>/^SELECT\b/.test(query.query)));
});

test('Buying and Support staff are reserved for their queues while Sales remains eligible',async t=>{
 const f=fixture(t);await f.set(request(),B);
 f.ops.prepare('INSERT INTO ops_department_members(user_id,department,updated_by,updated_at) VALUES(?,?,?,?)').run(B.id,'buying',ADMIN.id,new Date().toISOString());
 f.record('leads','sales-lead');f.record('orders','sales-order');assert.equal((await assignAvailableWork(f.env)).assigned,0);assert.equal((await f.heartbeat(B)).presence.online,true);assert.equal((await getWorkAvailability(f.env,B)).available,true,'department staff retain their explicit availability choice');
 await f.set();assert.equal((await assignAvailableWork(f.env)).assigned,2);assert.deepEqual(f.ops.prepare('SELECT DISTINCT assigned_to FROM ops_work_assignments').all().map(row=>row.assigned_to),[A.id]);
 // Source role remains authoritative if a former department member becomes Sales.
 f.ops.prepare('INSERT INTO ops_department_members(user_id,department,updated_by,updated_at) VALUES(?,?,?,?)').run(A.id,'support',ADMIN.id,new Date().toISOString());
 f.record('leads','sales-still-eligible');assert.equal((await assignAvailableWork(f.env)).assigned,1);
});

test('a department membership added during an assignment claim blocks generic work atomically',async t=>{
 const f=fixture(t);await f.set(request(),B);f.record('orders','department-race');
 f.state.beforeClaim=()=>f.ops.prepare('INSERT INTO ops_department_members(user_id,department,updated_by,updated_at) VALUES(?,?,?,?)').run(B.id,'support',ADMIN.id,new Date().toISOString());
 assert.equal((await assignAvailableWork(f.env)).assigned,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM record_state').get().n,0);
});

test('existing legacy source owners, OPS owners, and progressed records are never stolen',async t=>{
 const f=fixture(t);await f.set();f.record('orders','legacy-order',{assignedTo:'legacy-owner'});f.record('orders','owned-order');f.record('orders','closed-order',{status:'delivered'});f.record('leads','progressed-lead');
 f.ops.prepare("INSERT INTO record_state(module,record_id,status,assigned_to) VALUES('orders','owned-order','unreviewed',?)").run(B.id);
 f.ops.exec("INSERT INTO record_state(module,record_id,status) VALUES('leads','progressed-lead','confirmed')");
 assert.equal((await assignAvailableWork(f.env)).assigned,0);assert.equal(f.source.prepare('SELECT assigned_to FROM orders WHERE id=?').get('legacy-order').assigned_to,'legacy-owner');assert.equal(f.ops.prepare('SELECT assigned_to FROM record_state WHERE record_id=?').get('owned-order').assigned_to,B.id);
 assert.equal(f.ops.prepare('SELECT count(*) AS n FROM record_state WHERE record_id=?').get('legacy-order').n,0);
});

test('a legacy source assignment made after discovery is caught by the final read-only source check',async t=>{
 const f=fixture(t);await f.set();f.record('orders','legacy-race');f.state.beforeSourceCheck=()=>f.source.prepare('UPDATE orders SET assigned_to=? WHERE id=?').run('legacy-owner','legacy-race');
 assert.equal((await assignAvailableWork(f.env)).assigned,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,0);
});

test('manual assignment immediately uses existing owner-only visibility and preserves already assigned manual work',async t=>{
 const f=fixture(t);await f.set();const id=f.manual('orders'),owned=f.manual('leads',{assignedTo:B.id});
 await assert.rejects(readManualRecord(f.env,A,'orders',id),error=>error.status===404);
 assert.equal((await assignAvailableWork(f.env)).assigned,1);assert.equal((await readManualRecord(f.env,A,'orders',id)).id,id);await assert.rejects(readManualRecord(f.env,B,'orders',id),error=>error.status===404);
 assert.equal(f.ops.prepare('SELECT assigned_to FROM record_state WHERE record_id=?').get(owned).assigned_to,B.id);assert.equal((await getWorkAvailability(f.env,A)).assigned.orders,1);
});

test('availability and workflow compare-and-set guards survive concurrent changes at assignment time',async t=>{
 for(const kind of ['availability','owner']){
  const f=fixture(t);await f.set();f.record('leads','race');
  f.state.beforeClaim=()=>kind==='availability'?f.ops.prepare('UPDATE ops_work_availability SET available=0,revision=revision+1 WHERE user_id=?').run(A.id):f.ops.prepare("INSERT INTO record_state(module,record_id,status,assigned_to) VALUES('leads','race','unreviewed',?)").run(B.id);
  assert.equal((await assignAvailableWork(f.env)).assigned,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,0);
  if(kind==='owner')assert.equal(f.ops.prepare('SELECT assigned_to FROM record_state WHERE record_id=?').get('race').assigned_to,B.id);
 }
});

test('simultaneous routing runs cannot claim a record twice or break rotation',async t=>{
 const f=fixture(t);await f.set();await f.set(request(),B);for(let i=0;i<4;i++)f.record('orders','concurrent-'+i,{seconds:i});
 await Promise.all([assignAvailableWork(f.env),assignAvailableWork(f.env)]);
 const assignments=f.ops.prepare('SELECT assigned_to,sequence FROM ops_work_assignments ORDER BY sequence').all();assert.equal(assignments.length,4);assert.deepEqual(assignments.map(row=>row.assigned_to),[A.id,B.id,A.id,B.id]);assert.equal(f.ops.prepare("SELECT count(*) AS n FROM events WHERE action='record_auto_assigned'").get().n,4);
});

test('assignment, routing receipt, fair sequence and audit roll back together',async t=>{
 const f=fixture(t);await f.set();f.record('leads','audit-failure');f.state.failAudit=true;
 await assert.rejects(assignAvailableWork(f.env),error=>error.code==='ROUTING_STORAGE_ERROR');
 assert.equal(f.ops.prepare('SELECT count(*) AS n FROM record_state').get().n,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,0);assert.equal(f.ops.prepare('SELECT last_sequence FROM ops_work_routing_config').get().last_sequence,0);assert.equal(f.ops.prepare('SELECT last_assigned_sequence FROM ops_work_availability').get().last_assigned_sequence,0);
 f.state.failAudit=false;assert.equal((await assignAvailableWork(f.env)).assigned,1);
});

test('an interrupted routing acknowledgement cannot cause reassignment or duplicate audits',async t=>{
 const f=fixture(t);await f.set();f.record('leads','lost-ack');f.state.loseAck=true;await assert.rejects(assignAvailableWork(f.env),error=>error.code==='ROUTING_STORAGE_ERROR');
 assert.equal((await assignAvailableWork(f.env)).assigned,0);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,1);assert.equal(f.ops.prepare("SELECT count(*) AS n FROM events WHERE action='record_auto_assigned'").get().n,1);
 f.ops.prepare("UPDATE record_state SET assigned_to='',assigned_name='' WHERE record_id=?").run('lost-ack');assert.equal((await assignAvailableWork(f.env)).assigned,0,'explicit unassignment must not trigger automatic reassignment');
});

test('bounded cursors move past already owned work without losing the next new record',async t=>{
 const f=fixture(t);await f.set();for(let i=0;i<11;i++){const id='queue-'+String(i).padStart(2,'0');f.record('leads',id,{seconds:i});if(i<10)f.ops.prepare("INSERT INTO record_state(module,record_id,status,assigned_to) VALUES('leads',?,'unreviewed',?)").run(id,B.id);}
 assert.equal((await assignAvailableWork(f.env)).assigned,0);assert.equal((await assignAvailableWork(f.env)).assigned,1);assert.equal(f.ops.prepare('SELECT assigned_to FROM record_state WHERE record_id=?').get('queue-10').assigned_to,A.id);
});

test('cursor order matches SQLite BINARY for mixed-case and Unicode record identifiers',async t=>{
 const f=fixture(t);await f.set();const ids=['a','A','b','B','c','C','\ue000','\u{10000}'];
 for(const id of ids)f.record('leads',id);
 for(let pass=0;pass<ids.length+2;pass++)await assignAvailableWork(f.env,{limit:1});
 assert.deepEqual(f.ops.prepare('SELECT record_id FROM ops_work_assignments ORDER BY sequence').all().map(row=>row.record_id),['A','B','C','a','b','c','\ue000','\u{10000}']);
});

test('post-activation records inserted behind a completed creation-date cursor remain routable',async t=>{
 const f=fixture(t);await f.set();f.record('leads','later-created',{seconds:20});await assignAvailableWork(f.env);
 f.record('leads','late-arrival',{seconds:10});await assignAvailableWork(f.env);
 assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments WHERE record_id=?').get('late-arrival').n,1);
});

test('fixed cycle boundaries revisit late arrivals even while newer records keep arriving',async t=>{
 const f=fixture(t);await f.set();const first=f.record('leads','cycle-first',{seconds:10}),end=f.record('leads','cycle-last',{seconds:20});
 f.ops.prepare('INSERT INTO ops_work_routing_cursors(stream,after_jd,after_id,revision,cycle_until) VALUES(?,julianday(?),?,1,?)').run('source_leads',first,'cycle-first',end);
 f.record('leads','late-arrival',{seconds:5});
 for(let pass=0;pass<4;pass++){
  for(let item=0;item<12;item++)f.record('leads','incoming-'+pass+'-'+item,{seconds:30+pass*12+item});
  await assignAvailableWork(f.env,{limit:1});
 }
 assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments WHERE record_id=?').get('late-arrival').n,1);
});

test('an older cursor update cannot overwrite a concurrently completed cycle',async t=>{
 const f=fixture(t);await f.set();for(let index=0;index<12;index++)f.record('leads','revision-'+index,{seconds:index});
 await assignAvailableWork(f.env,{limit:1});
 const cursor=f.ops.prepare('SELECT * FROM ops_work_routing_cursors WHERE stream=?').get('source_leads');assert.equal(cursor.revision,1);assert.ok(cursor.cycle_until);
 f.state.beforeCursor=()=>f.ops.prepare('UPDATE ops_work_routing_cursors SET after_jd=0,after_id=\'\',revision=revision+1,cycle_until=NULL WHERE stream=?').run('source_leads');
 await assignAvailableWork(f.env,{limit:1});
 const current=f.ops.prepare('SELECT * FROM ops_work_routing_cursors WHERE stream=?').get('source_leads');assert.equal(current.revision,2);assert.equal(current.after_jd,0);assert.equal(current.after_id,'');assert.equal(current.cycle_until,null);
});

test('invalid first-page identities do not hide a valid available assignee',async t=>{
 const f=fixture(t);await f.set();const row=f.ops.prepare('SELECT * FROM ops_work_availability WHERE user_id=?').get(A.id);
 for(let index=0;index<100;index++){
  const id='blocked-'+String(index).padStart(3,'0');
  f.source.prepare('INSERT INTO users(id,name,email,role,is_active) VALUES(?,?,?,?,?)').run(id,'Inactive fixture','inactive@example.invalid','sales',0);
  f.ops.prepare('INSERT INTO ops_work_availability(user_id,user_role,available,revision,last_request_id,heartbeat_at,lease_expires_at,last_assigned_sequence,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,'sales',1,1,crypto.randomUUID(),row.heartbeat_at,row.lease_expires_at,0,row.updated_at);
 }
 f.record('leads','new-work');assert.equal((await assignAvailableWork(f.env)).assigned,1);
 assert.equal(f.ops.prepare('SELECT assigned_to FROM ops_work_assignments WHERE record_id=?').get('new-work').assigned_to,A.id);
 assert.equal(f.ops.prepare("SELECT count(*) AS n FROM ops_work_availability WHERE user_id LIKE 'blocked-%' AND available=1").get().n,100,'identity reconciliation preserves explicit opt-in');
});

test('invalid-identity reconciliation cannot expire a newer verified presence lease',async t=>{
 const f=fixture(t);await f.set();f.source.prepare('UPDATE users SET is_active=0 WHERE id=?').run(A.id);
 const lease=new Date(Date.now()+600000).toISOString();
 f.state.beforeLeaseExpiry=()=>{f.source.prepare('UPDATE users SET is_active=1 WHERE id=?').run(A.id);f.ops.prepare('UPDATE ops_work_availability SET lease_expires_at=? WHERE user_id=?').run(lease,A.id);};
 f.record('leads','revalidated');assert.equal((await assignAvailableWork(f.env)).assigned,1);assert.equal(f.ops.prepare('SELECT lease_expires_at FROM ops_work_availability WHERE user_id=?').get(A.id).lease_expires_at,lease);
});

test('reapplying the migration preserves activation, opt-in state and assignment rotation',async t=>{
 const f=fixture(t);await f.set();f.record('leads','migration');await assignAvailableWork(f.env);const before=f.ops.prepare('SELECT * FROM ops_work_routing_config').get();
 f.ops.exec(readFileSync(new URL('../routing-schema.sql',import.meta.url),'utf8'));assert.deepEqual(f.ops.prepare('SELECT * FROM ops_work_routing_config').get(),before);assert.equal((await getWorkAvailability(f.env,A)).available,true);assert.equal(f.ops.prepare('SELECT count(*) AS n FROM ops_work_assignments').get().n,1);
});

test('an interactive opt-in plus two dispatches stays within fifty D1 statements',async t=>{
 const f=fixture(t);f.record('leads','query-lead');f.record('orders','query-order');f.queries.length=0;
 await f.set();assert.equal((await assignAvailableWork(f.env,{limit:2})).assigned,2);
 assert.ok(f.queries.length<=50,`observed ${f.queries.length} D1 statements including each batch statement`);
});
