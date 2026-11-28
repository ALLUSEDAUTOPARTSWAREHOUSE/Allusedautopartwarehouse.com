import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {SOURCE_COLUMNS} from '../src/schema.js';
import {listRecords,readRecord,reports} from '../src/data.js';

const sales={id:'derived-sales',name:'Synthetic Sales',role:'sales'};
const other={id:'derived-other',name:'Synthetic Other',role:'sales'};
const manager={id:'derived-manager',name:'Synthetic Manager',role:'manager'};

function fixture(){
 const source=new DatabaseSync(':memory:'),ops=new DatabaseSync(':memory:');
 for(const [table,columns] of Object.entries(SOURCE_COLUMNS))source.exec(`CREATE TABLE "${table}"(${columns.map(column=>`"${column.key}" ${column.sqlType||'TEXT'}`).join(',')})`);
 for(const name of ['schema.sql','manual-records-schema.sql','collaboration-schema.sql'])ops.exec(readFileSync(new URL('../'+name,import.meta.url),'utf8'));
 const calls=[];let readHook=null;
 function adapter(db,readOnly){return {prepare(query){function bind(args=[]){return {bind(...values){return bind(values);},async first(){return execute('first');},async all(){return execute('all');}};function execute(kind){
  assert.ok(args.length<=100,'D1 bind limit');assert.match(query,/^(SELECT|WITH)\b/i,'This review uses read-only queries');calls.push({query,args,readOnly});
  const statement=db.prepare(query),result=kind==='first'?statement.get(...args)||null:{results:statement.all(...args)};
  if(readHook?.when(query,readOnly)){const hook=readHook;readHook=null;hook.run();}
  return result;
 }}return bind();}};}
 return {source,ops,calls,env:{READ:adapter(source,true),OPS:adapter(ops,false)},close(){source.close();ops.close();},afterRead(when,run){readHook={when,run};},
  assign(id,user=sales){ops.prepare("INSERT INTO record_state(module,record_id,assigned_to,assigned_name) VALUES('leads',?,?,?) ON CONFLICT(module,record_id) DO UPDATE SET assigned_to=excluded.assigned_to,assigned_name=excluded.assigned_name").run(id,user.id,user.name);},
  manual(user=sales){const uuid=crypto.randomUUID(),id='manual-lead:'+uuid,time=new Date().toISOString(),record={id,name:'Synthetic private manual record',email:'private@example.invalid',part_description:'Synthetic part',origin:'manual',status:'new',created_at:time,updated_at:time};ops.prepare("INSERT INTO ops_manual_records(id,module,request_id,actor_id,actor_name,actor_role,payload_hash,record_json,receipt_json,created_at,updated_at) VALUES(?,'leads',?,?,?,?,?,?,'{}',?,?)").run(id,uuid,user.id,user.name,user.role,'a'.repeat(64),JSON.stringify(record),time,time);this.assign(id,user);return id;},
  sourceLead(id){source.prepare("INSERT INTO parts_requests(id,name,status,source,created_at,updated_at) VALUES(?,?,'new','page',?,?)").run(id,'Synthetic source lead',new Date().toISOString(),new Date().toISOString());},
  event(id,user,action,detail=''){ops.prepare("INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail) VALUES(?,?,?,?,?,'leads',?,'recorded',?)").run(crypto.randomUUID(),user.id,user.name,user.role,action,id,detail);},
 };
}
const attributionRead=(query,readOnly)=>!readOnly&&query.startsWith('SELECT * FROM ops_record_attribution WHERE module=');
const lostAccess=error=>[403,404,409].includes(error.status);

test('manual details recheck current assignment after derived metadata reads',async t=>{
 const f=fixture();t.after(()=>f.close());const id=f.manual();
 f.afterRead(attributionRead,()=>f.assign(id,other));
 await assert.rejects(readRecord(f.env,sales,'leads',id),lostAccess);
});

test('manual lists never return a former assignee record after metadata changes ownership',async t=>{
 const f=fixture();t.after(()=>f.close());const id=f.manual();
 f.afterRead(attributionRead,()=>f.assign(id,other));
 await assert.rejects(listRecords(f.env,sales,'leads',new URLSearchParams()),lostAccess);
});

test('manual assignment guard also protects list consumers that disable derived insights',async t=>{
 const f=fixture();t.after(()=>f.close());const id=f.manual();
 f.afterRead((query,readOnly)=>!readOnly&&query.startsWith('SELECT * FROM record_state WHERE module='),()=>f.assign(id,other));
 await assert.rejects(listRecords(f.env,sales,'leads',new URLSearchParams(),{insights:false}),lostAccess);
});

test('derived metadata keeps source role access and private messages separate, with bounded page queries',async t=>{
 const f=fixture();t.after(()=>f.close());
 for(let index=0;index<100;index++)f.sourceLead('source-'+index);
 f.assign('source-0',other);f.event('source-0',sales,'record_opened');f.event('source-0',other,'record_opened');f.event('source-0',other,'record_message_added','Private message text must not appear in decorations.');
 const privateId=f.manual(other);f.event(privateId,other,'record_opened');
 f.calls.length=0;const listed=await listRecords(f.env,sales,'leads',new URLSearchParams({pageSize:'100'}));
 assert.equal(listed.total,100);assert.equal(listed.rows.length,100);assert.ok(!listed.rows.some(row=>row.id===privateId));
 const viewed=listed.rows.find(row=>row.id==='source-0');assert.equal(viewed.activity_open_count,1);assert.equal(viewed.activity_last_opened_by,sales.name);assert.equal(viewed.activity_last_edited_by,'');assert.equal(viewed.marketing_platform,'Website form');
 assert.ok(!JSON.stringify(listed).includes('Private message text'));assert.ok(f.calls.length<=10,`100-row page used ${f.calls.length} queries`);assert.ok(f.calls.every(call=>call.args.length<=100));
 const managed=await readRecord(f.env,manager,'leads','source-0');assert.equal(managed.activity_open_count,2);assert.equal(managed.activity_last_edited_by,other.name);assert.ok(!JSON.stringify(managed).includes('Private message text'));
 const ownReport=await reports(f.env,sales,new URLSearchParams());assert.equal(ownReport.summary.record_views,1);assert.equal(ownReport.summary.updates,0);assert.deepEqual(ownReport.byAgent.map(row=>row.id),[sales.id]);
});

test('confirmed report filter includes deal handoffs counted as confirmed outcomes',async t=>{
 const f=fixture();t.after(()=>f.close());f.sourceLead('closed-deal');f.assign('closed-deal');
 // The collaboration audit currently writes outcome="recorded" for this event;
 // reporting normalizes it to "confirmed" and must use that same filter meaning.
 f.event('closed-deal',sales,'deal_closed_handoff','Deal marked confirmed and queued for Buying and Support.');
 const all=await reports(f.env,sales,new URLSearchParams());assert.equal(all.byOutcome.find(row=>row.outcome==='confirmed')?.count,1);
 const confirmed=await reports(f.env,sales,new URLSearchParams({outcome:'confirmed'}));assert.equal(confirmed.summary.total_events,1);assert.equal(confirmed.byAgent[0]?.confirmed,1);assert.equal(confirmed.byOutcome.find(row=>row.outcome==='confirmed')?.count,1);
});
