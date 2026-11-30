import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {deskTick,deskAction,deskView,deskAlerts,receiveDeskEmail} from '../src/operations-desk.js';
import {SOURCE_COLUMNS} from '../src/schema.js';
function binding(db){
  return {prepare(sql){
    const stmt=db.prepare(sql);
    return {bind(...args){return {first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};}};
  },batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
}
function fixture(t){
  const source=new DatabaseSync(':memory:'),ops=new DatabaseSync(':memory:');
  for(const [table,cols] of Object.entries(SOURCE_COLUMNS))source.exec('CREATE TABLE '+table+' ('+cols.map(c=>'"'+c.key+'" '+c.sqlType).join(',')+')');
  for(const file of ['schema','crm-schema','routing-schema','manual-records-schema','operations-desk'])ops.exec(readFileSync(new URL('../'+file+'.sql',import.meta.url),'utf8'));
  t.after(()=>{source.close();ops.close();});
  return {source,ops,env:{OPS:binding(ops),READ:binding(source),OPS_DESK_ENABLED:'true',RESEND_API_KEY:'fixture',EMAIL_FROM:'ops@example.test'}};
}
const admin={id:'admin-1',role:'admin',name:'Admin'},staff={id:'agent-1',role:'sales',name:'Sales agent'};
test('scheduler, presence handoff, report windows, deduplication and manual send',async t=>{
  const {source,ops,env}=fixture(t),now=Date.parse('2026-11-30T10:00:00Z'),sent=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{sent.push(JSON.parse(init.body));return Response.json({id:'mail-'+sent.length});});
  env.OPS_REPORT_EMAIL='owner@example.test';
  await deskTick(env,now);
  await deskAction(env,admin,{action:'mode',team:'sales',mode:'auto'});
  source.exec("INSERT INTO parts_requests(id,status,email,part_description,created_at) VALUES ('lead-1','new','customer@example.test','transmission','2026-11-30 10:05:00')");
  ops.exec("INSERT INTO record_state(module,record_id,assigned_to) VALUES ('leads','lead-1','agent-1');INSERT INTO ops_work_availability(user_id,user_role,available,revision,last_request_id,lease_expires_at,updated_at) VALUES('agent-1','sales',1,1,'r','2026-11-30T11:00:00Z','2026-11-30T10:00:00Z')");
  await deskTick(env,now+900000);
  assert.equal(sent.length,1);
  const desk=await deskView(env,staff);
  assert.equal(desk.jobs[0].state,'pending');assert.equal(desk.reports.length,0);
  await assert.rejects(()=>deskAction(env,{...staff,id:'other'},{action:'send',id:'sales/lead-1',body:'Hello'}),{status:404});
  ops.exec("UPDATE ops_work_availability SET available=0");
  await deskTick(env,now+1800000);await deskTick(env,now+1800000);
  assert.equal(sent.filter(m=>m.to[0]==='customer@example.test').length,1);
  assert.equal(sent.filter(m=>m.to[0]===env.OPS_REPORT_EMAIL).length,2);
  assert.match((await deskView(env,admin)).reports[0].body,/Leads created 1/);
  assert.equal((await deskAction(env,staff,{action:'send',id:'sales/lead-1',body:'another reply'})).state,'already_handled');
  assert.ok(Array.isArray((await deskAlerts(env,staff)).items));
});
test('daily shipment emails use recorded tracking and stop after delivery',async t=>{
  const {source,env}=fixture(t),now=Date.parse('2026-11-30T18:00:00Z'),sent=[];
  t.mock.method(globalThis,'fetch',async(_,init)=>{sent.push(JSON.parse(init.body));return Response.json({id:'receipt'});});
  source.exec("INSERT INTO orders(id,email,order_number,tracking_number,status,created_at) VALUES('o','customer@example.test','A-100','TRACK123','shipped','2026-11-20')");
  await deskAction(env,admin,{action:'mode',team:'orders',mode:'auto'});
  await deskTick(env,now);await deskTick(env,now+900000);await deskTick(env,now+1800000);
  assert.equal(sent.length,2);assert.match(sent[1].text,/TRACK123/);
  source.exec("UPDATE orders SET status='delivered',delivered_at='2026-12-01'");
  await deskTick(env,now+86400000);assert.equal(sent.length,2);
});
test('bank imports require admin, reject conflicting references atomically and report flags',async t=>{
  const {env,ops}=fixture(t),row={reference:'t1',date:'2026-11-28',currency:'USD',amountMinor:-100,flagged:true},input={action:'bank-import',entries:[row]};
  await assert.rejects(()=>deskAction(env,staff,input),{status:403});
  await deskAction(env,admin,input);await deskAction(env,admin,input);
  await assert.rejects(()=>deskAction(env,admin,{...input,entries:[{...row,reference:'t2'},{...row,amountMinor:10}]}));
  assert.equal(ops.prepare('SELECT COUNT(*) AS n FROM desk_bank_entries').get().n,1);
  await deskTick(env,Date.parse('2026-11-30T18:30:00Z'));
  assert.match((await deskView(env,admin)).reports[0].body,/Daily total/);
  assert.match((await deskView(env,admin)).reports[0].body,/debits 100 minor units · statement flags 1/);
});
test('incoming mail must have a valid signed event',async t=>{
  const {env}=fixture(t);
  env.RESEND_WEBHOOK_SECRET='whsec_Zml4dHVyZQ==';env.OPS_REPLY_DOMAIN='reply.example.test';
  await assert.rejects(()=>receiveDeskEmail(env,new Request('https://example.test',{method:'POST',body:'{}'})),{status:401});
});
test('signed customer reply is linked once and an unknown request stays in review',async t=>{
  const {source,env,ops}=fixture(t),stamp=String(Math.floor(Date.now()/1000)),raw=JSON.stringify({type:'email.received',data:{email_id:'mail-test',to:['00000000-0000-4000-8000-000000000001@reply.example.test']}});
  env.RESEND_WEBHOOK_SECRET='whsec_Zml4dHVyZQ==';env.OPS_REPLY_DOMAIN='reply.example.test';
  source.exec("INSERT INTO parts_requests(id,email,status) VALUES('l','customer@example.test','new')");
  ops.exec("INSERT INTO desk_work(id,team,module,record_id,recipient,subject,body,created_at,state) VALUES('sales/l','sales','leads','l','customer@example.test','Parts request','Welcome','2026-11-30','accepted');INSERT INTO desk_reply_routes VALUES('00000000-0000-4000-8000-000000000001','sales/l')");
  let reads=0;
  t.mock.method(globalThis,'fetch',async()=>{reads++;return Response.json({from:'Customer <customer@example.test>',text:'Can you offer another price?',headers:{}});});
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('fixture'),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const mac=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('delivery.'+stamp+'.'+raw))).toString('base64');
  const req=()=>new Request('https://example.test/api/desk/inbound',{method:'POST',headers:{'svix-id':'delivery','svix-timestamp':stamp,'svix-signature':'v1,'+mac},body:raw});
  await receiveDeskEmail(env,req());await receiveDeskEmail(env,req());
  assert.equal(reads,1);assert.equal(ops.prepare('SELECT needs_review FROM desk_inbound').get().needs_review,1);
  await deskAction(env,admin,{action:'mode',team:'sales',mode:'auto'});await deskTick(env);
  assert.equal(reads,1);assert.equal((await deskView(env,admin)).jobs[0].incoming,'Can you offer another price?');
});
