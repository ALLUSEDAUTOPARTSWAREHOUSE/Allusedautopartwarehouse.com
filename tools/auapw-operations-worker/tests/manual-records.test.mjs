import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {SOURCE_COLUMNS} from '../src/schema.js';
import {reportingPeriods} from '../src/periods.js';
import {createManualRecord,getManualRecordReceipt,manualCapabilities,countManualRecords} from '../src/manual-records.js';
import {listRecords,readRecord,relatedRecords,applyAction,recordActivity,activityList,reports,overview,metaModules} from '../src/data.js';

const users={
 sales:{id:'sales-1',name:'Synthetic Sales',role:'sales'},
 other:{id:'sales-2',name:'Other Sales',role:'sales'},
 staff:{id:'staff-1',name:'Synthetic Support',role:'staff'},
 manager:{id:'manager-1',name:'Synthetic Manager',role:'manager'},
 admin:{id:'admin-1',name:'Synthetic Admin',role:'admin'},
};
const lead=(changes={})=>({name:'Synthetic Customer',email:'example@example.invalid',phone:'',partDescription:'Requested used engine',...changes});
const order=(changes={})=>({customerName:'Synthetic Customer',email:'example@example.invalid',phone:'',items:[{name:'Manually described engine',sku:'MANUAL-PART',quantity:1,unitPrice:'1250.00'}],shippingAmount:'0.00',taxAmount:'0.00',...changes});
const request=(values,requestId=crypto.randomUUID())=>({requestId,values});
const params=input=>new URLSearchParams(input);

function fixture({schema=true}={}){
 const source=new DatabaseSync(':memory:'),ops=new DatabaseSync(':memory:');
 for(const [table,columns] of Object.entries(SOURCE_COLUMNS))source.exec(`CREATE TABLE "${table}"(${columns.map(column=>`"${column.key}" ${column.sqlType||'TEXT'}`).join(',')})`);
 for(const user of Object.values(users))source.prepare('INSERT INTO users(id,name,role,is_active) VALUES(?,?,?,1)').run(user.id,user.name,user.role);
 ops.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
 if(schema)ops.exec(readFileSync(new URL('../manual-records-schema.sql',import.meta.url),'utf8'));
 const calls=[];let failAudit=false,loseCommit=false,loseReceipt=false,offline=false,beforeBatch=null,mutex=Promise.resolve();
 function adapter(sql,readOnly){
  function execute(query,args,kind){
   calls.push({readOnly,query,args,kind});
   if(args.length>100)throw Error('D1 bound-parameter limit exceeded');
   if(readOnly&&!/^SELECT\b/i.test(query))throw Error('SOURCE WRITE ATTEMPT');
   if(!readOnly&&offline)throw Error('private-ops-connection-failure');
   if(!readOnly&&failAudit&&query.startsWith('INSERT INTO events'))throw Error('private-audit-insert-failure');
   if(!readOnly&&loseReceipt&&query.includes('r.request_id=?')){loseReceipt=false;throw Error('Receipt read unavailable');}
   const statement=sql.prepare(query);
   if(kind==='first')return statement.get(...args)||null;
   if(kind==='all')return {success:true,results:statement.all(...args)};
   const result=statement.run(...args);return {success:true,meta:{changes:result.changes}};
  }
  return {prepare(query){function bound(args=[]){return {query,args,bind(...values){return bound(values);},async first(){return execute(query,args,'first');},async all(){return execute(query,args,'all');},async run(){return execute(query,args,'run');}};}return bound();},
   async batch(statements){
    if(readOnly)throw Error('SOURCE BATCH WRITE ATTEMPT');
    const hook=beforeBatch;beforeBatch=null;if(hook)await hook();
    const previous=mutex;let unlock;mutex=new Promise(resolve=>{unlock=resolve;});await previous;
    try{
     sql.exec('BEGIN');let results;
     try{results=statements.map(statement=>execute(statement.query,statement.args,'run'));sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}
     if(loseCommit){const failRecovery=loseCommit==='recovery';loseCommit=false;loseReceipt=failRecovery;throw Error('Commit response lost');}
     return results;
    }finally{unlock();}
   }};
 }
 return {source,ops,calls,env:{READ:adapter(source,true),OPS:adapter(ops,false)},close(){source.close();ops.close();},count(table){return Number(ops.prepare(`SELECT count(*) AS n FROM ${table}`).get().n);},setFailAudit(value){failAudit=value;},setLoseCommit(recovery=false){loseCommit=recovery?'recovery':true;},setOffline(value){offline=value;},setBeforeBatch(hook){beforeBatch=hook;},
  insertSource(table,record){const fields=Object.keys(record);source.prepare(`INSERT INTO "${table}"(${fields.map(field=>`"${field}"`).join(',')}) VALUES(${fields.map(()=>'?').join(',')})`).run(...Object.values(record));}};
}
function checkNewReceipt(receipt,key,user){assert.equal(receipt.ok,true);assert.equal(receipt.origin,'manual');assert.equal(receipt.storage,'operations');assert.equal(receipt.module,key);assert.equal(receipt.createdBy.id,user.id);assert.equal(receipt.record.id,receipt.recordId);assert.equal(receipt.record.origin,'manual');assert.equal(receipt.record.status,'new');assert.equal(receipt.record.workflow_status,'unreviewed');assert.ok(Number.isFinite(Date.parse(receipt.createdAt)));}

test('calendar filters apply equally to source and manual leads while retaining Sales assignment scope',async t=>{
 const f=fixture();t.after(()=>f.close());
 const periods=reportingPeriods(),currentDate=new Date(Date.parse(periods.current.from)+1).toISOString(),previousDate=new Date(Date.parse(periods.previous.from)+86400000).toISOString();
 f.insertSource('parts_requests',{id:'source-current-month',name:'Source Current',status:'new',created_at:currentDate,updated_at:currentDate});
 f.insertSource('parts_requests',{id:'source-last-month',name:'Source Previous',status:'new',created_at:previousDate.replace('T',' ').replace('Z',''),updated_at:previousDate});
 const current=await createManualRecord(f.env,users.sales,'leads',request(lead()));
 const previous=await createManualRecord(f.env,users.sales,'leads',request(lead({name:'Previous manual'})));
 for(const [id,date]of [[current.recordId,currentDate],[previous.recordId,previousDate]]){
  f.ops.prepare("UPDATE ops_manual_records SET created_at=?,record_json=json_set(record_json,'$.created_at',?) WHERE id=?").run(date,date,id);
 }
 const ownCurrent=await listRecords(f.env,users.sales,'leads',params({period:'this_month'}));
 assert.deepEqual(new Set(ownCurrent.rows.map(row=>row.id)),new Set(['source-current-month',current.recordId]));
 assert.equal(ownCurrent.sourceCount,1);assert.equal(ownCurrent.manualCount,1);assert.equal(ownCurrent.period.timezone,'Asia/Kolkata');
 const ownPrevious=await listRecords(f.env,users.sales,'leads',params({period:'last_month'}));
 assert.deepEqual(new Set(ownPrevious.rows.map(row=>row.id)),new Set(['source-last-month',previous.recordId]));
 assert.equal(ownPrevious.total,2);
 f.ops.prepare("UPDATE record_state SET assigned_to=? WHERE module='leads' AND record_id=?").run('another-agent',previous.recordId);
 const reassigned=await listRecords(f.env,users.sales,'leads',params({period:'last_month'}));
 assert.deepEqual(reassigned.rows.map(row=>row.id),['source-last-month']);
 assert.equal((await listRecords(f.env,users.sales,'leads',params({period:'all'}))).total,3);
 await assert.rejects(listRecords(f.env,users.sales,'leads',params({period:'unknown'})),error=>error.status===400);
});

test('assigned-to-me filtering combines owned source and manual work and never broadens a limited user scope',async t=>{
 const f=fixture();t.after(()=>f.close());const date=new Date().toISOString();
 for(const id of ['owned-source','other-source','unassigned-source'])f.insertSource('parts_requests',{id,name:id,status:'new',created_at:date,updated_at:date});
 await applyAction(f.env,users.manager,'leads','owned-source',{action:'assign',assignedTo:users.sales.id});
 await applyAction(f.env,users.manager,'leads','other-source',{action:'assign',assignedTo:users.other.id});
 const manual=await createManualRecord(f.env,users.sales,'leads',request(lead()));
 await createManualRecord(f.env,users.other,'leads',request(lead()));
 const own=await listRecords(f.env,users.sales,'leads',params({scope:'mine'}));
 assert.equal(own.scope,'mine');assert.equal(own.total,2);assert.equal(own.sourceCount,1);assert.equal(own.manualCount,1);
 assert.deepEqual(new Set(own.rows.map(row=>row.id)),new Set(['owned-source',manual.recordId]));
 assert.equal((await listRecords(f.env,users.manager,'leads',params({scope:'mine'}))).total,0);
 assert.equal((await listRecords(f.env,users.sales,'leads',params({scope:'all'}))).total,4);
 await applyAction(f.env,users.manager,'leads','owned-source',{action:'assign',assignedTo:users.other.id});
 assert.deepEqual((await listRecords(f.env,users.sales,'leads',params({scope:'mine'}))).rows.map(row=>row.id),[manual.recordId]);
 await assert.rejects(listRecords(f.env,users.sales,'leads',params({scope:'someone-else'})),error=>error.status===400);
 f.setOffline(true);await assert.rejects(listRecords(f.env,users.sales,'leads',params({scope:'mine'})),error=>error.status===503);
});

test('automatic assignment history is visible to its current recipient and revoked after reassignment',async t=>{
 const f=fixture();t.after(()=>f.close());
 f.insertSource('parts_requests',{id:'automatic-source',name:'Synthetic lead',status:'new'});
 await applyAction(f.env,users.manager,'leads','automatic-source',{action:'assign',assignedTo:users.sales.id});
 f.ops.prepare("INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome,detail) VALUES('auto-fixture','availability-routing','Availability routing','system','record_auto_assigned','leads','automatic-source','assigned',?)").run(JSON.stringify({assignedTo:users.sales.id,assignedName:users.sales.name}));
 assert.equal((await recordActivity(f.env,users.sales,'leads','automatic-source')).some(event=>event.id==='auto-fixture'),true);
 assert.equal((await activityList(f.env,users.sales,params({}))).rows.some(event=>event.id==='auto-fixture'),true);
 assert.equal((await activityList(f.env,users.other,params({}))).rows.some(event=>event.id==='auto-fixture'),false);
 await applyAction(f.env,users.manager,'leads','automatic-source',{action:'assign',assignedTo:users.other.id});
 assert.equal((await recordActivity(f.env,users.sales,'leads','automatic-source')).some(event=>event.id==='auto-fixture'),false);
 assert.equal((await activityList(f.env,users.sales,params({}))).rows.some(event=>event.id==='auto-fixture'),false);
 assert.equal((await activityList(f.env,users.manager,params({}))).rows.some(event=>event.id==='auto-fixture'),true);
});

test('manual metadata uses the existing eligible roles and exposes provenance without altering source permissions',()=>{
 for(const user of Object.values(users))for(const key of ['leads','orders']){
  const capabilities=manualCapabilities(user,key);assert.equal(capabilities.canCreate,true);assert.equal(capabilities.canAssignOthers,['manager','admin'].includes(user.role));
  const metadata=metaModules(user).find(module=>module.key===key);assert.equal(metadata.sourceWritable,false);assert.equal(metadata.createMode,'manual');
  for(const field of ['origin','storage','manual_reference','created_by_name'])assert.ok(metadata.columns.some(column=>column.key===field));
 }
 for(const user of [null,{id:'customer',role:'customer'},{id:'unknown',role:'toString'},{...users.admin,is_active:0}])assert.equal(manualCapabilities(user,'leads').canCreate,false);
 assert.equal(manualCapabilities(users.admin,'parts').canCreate,false);
});

test('anonymous, inactive, customer and unknown-role creation fails before any database operation',async t=>{
 const f=fixture();t.after(()=>f.close());
 for(const user of [null,{id:'customer',role:'customer'},{id:'unknown',role:'toString'},{...users.admin,is_active:0}])await assert.rejects(createManualRecord(f.env,user,'leads',request(lead())),error=>[401,403].includes(error.status));
 assert.equal(f.calls.length,0);
});

test('a lead is persisted once with real actor, assignment, exact normalized fields and an atomic creation event',async t=>{
 const f=fixture();t.after(()=>f.close());const input=request(lead({email:' EXAMPLE@Example.Invalid ',phone:'+1 (555) 010-1234',make:' Toyota ',year:'2018',vin:'1hgcm82633a004352',note:' Internal request details '}));
 const receipt=await createManualRecord(f.env,users.sales,'leads',input);checkNewReceipt(receipt,'leads',users.sales);
 assert.match(receipt.recordId,/^manual-lead:/);assert.match(receipt.record.manual_reference,/^ML-/);
 assert.equal(receipt.values.email,'example@example.invalid');assert.equal(receipt.values.phone,'+1 (555) 010-1234');assert.equal(receipt.values.vin,'1HGCM82633A004352');assert.equal(receipt.values.note,'Internal request details');
 assert.equal(receipt.record.workflow_assigned_to,users.sales.id);assert.equal(receipt.record.workflow_assigned_name,users.sales.name);
 assert.equal(f.count('ops_manual_records'),1);assert.equal(f.count('record_state'),1);assert.equal(f.count('events'),1);
 const event=f.ops.prepare('SELECT * FROM events').get();assert.equal(event.actor_id,users.sales.id);assert.equal(event.action,'manual_record_created');assert.equal(event.record_id,receipt.recordId);assert.ok(!event.detail.includes(input.values.email));
 assert.equal(f.source.prepare('SELECT count(*) AS n FROM parts_requests').get().n,0);assert.ok(f.calls.filter(call=>call.readOnly).every(call=>/^SELECT\b/i.test(call.query)));
 assert.equal((await readRecord(f.env,users.sales,'leads',receipt.recordId)).admin_note,'Internal request details');
});

test('manual entry rejects forged actor/status/source/payment fields and validates reachable contact, VIN and year',async t=>{
 const f=fixture();t.after(()=>f.close());
 const invalid=[lead({email:'',phone:''}),lead({email:'bad@'}),lead({phone:'call me'}),lead({phone:'123456'}),lead({year:'18'}),lead({year:'2101'}),lead({vin:'partial'}),lead({vin:'I'.repeat(17)}),lead({name:'A'}),lead({partDescription:''}),lead({actor_id:users.admin.id}),lead({status:'paid'}),lead({origin:'staging'})];
 for(const values of invalid)await assert.rejects(createManualRecord(f.env,users.sales,'leads',request(values)),error=>error.status===400&&error.code==='INVALID_MANUAL_RECORD');
 await assert.rejects(createManualRecord(f.env,users.sales,'leads',{...request(lead()),createdBy:users.admin}),error=>error.status===400);
 await assert.rejects(createManualRecord(f.env,users.sales,'orders',request(order({payment_status:'paid'}))),error=>error.status===400);
 assert.equal(f.count('ops_manual_records'),0);assert.equal(f.count('events'),0);
});

test('order money uses exact decimal input, integer cents and complete persisted manual line items',async t=>{
 const f=fixture();t.after(()=>f.close());const values=order({items:[{name:'First part',quantity:3,unitPrice:'0.10'},{name:'Second part',sku:'SECOND',quantity:2,unitPrice:'0.2'}],shippingAmount:'0.05',taxAmount:'0.01',shipCountry:'us',vehicleNote:'Vehicle fitment remains unverified'});
 const receipt=await createManualRecord(f.env,users.staff,'orders',request(values));checkNewReceipt(receipt,'orders',users.staff);
 assert.match(receipt.recordId,/^manual-order:/);assert.equal(receipt.record.payment_status,'unpaid');assert.equal(receipt.record.payment_method,'not_collected');assert.equal(receipt.record.currency,'USD');
 assert.equal(receipt.record.subtotal_cents,70);assert.equal(receipt.record.shipping_cents,5);assert.equal(receipt.record.tax_cents,1);assert.equal(receipt.record.total_cents,76);assert.equal(receipt.values.items[1].unitPrice,'0.20');assert.equal(receipt.values.shipCountry,'US');
 const related=await relatedRecords(f.env,users.staff,'orders',receipt.recordId);assert.equal(related.length,1);assert.equal(related[0].rows.length,2);assert.deepEqual(related[0].rows.map(row=>row.line_cents),[30,40]);assert.ok(related[0].rows.every(row=>row.order_id===receipt.recordId&&row.product_id===null));
 assert.equal(f.source.prepare('SELECT count(*) AS n FROM orders').get().n,0);assert.equal(f.source.prepare('SELECT count(*) AS n FROM inventory_history').get().n,0);
});

test('fractional quantities, floating-point inputs, exponent notation, overflows and invalid line counts are rejected',async t=>{
 const f=fixture();t.after(()=>f.close());
 for(const price of [0,12.5,'0','-1','1e3','.10','01.00','1.001','100000000',' 1.00 '])await assert.rejects(createManualRecord(f.env,users.sales,'orders',request(order({items:[{name:'Part',quantity:1,unitPrice:price}]}))),error=>error.status===400);
 for(const quantity of [0,100,1.5,'2'])await assert.rejects(createManualRecord(f.env,users.sales,'orders',request(order({items:[{name:'Part',quantity,unitPrice:'1.00'}]}))),error=>error.status===400);
 for(const items of [[],Array.from({length:21},()=>({name:'Part',quantity:1,unitPrice:'1.00'})),[{name:'Part',quantity:2,unitPrice:'99999999.99'}]])await assert.rejects(createManualRecord(f.env,users.sales,'orders',request(order({items}))),error=>error.status===400);
 assert.equal(f.count('ops_manual_records'),0);
});

test('limited roles can assign only themselves while managers can choose active staff or leave an explicit unassigned record',async t=>{
 const f=fixture();t.after(()=>f.close());
 for(const assignedTo of ['',users.other.id])await assert.rejects(createManualRecord(f.env,users.sales,'leads',request(lead({assignedTo}))),error=>error.status===403);
 f.source.prepare('UPDATE users SET is_active=0 WHERE id=?').run(users.other.id);
 await assert.rejects(createManualRecord(f.env,users.admin,'leads',request(lead({assignedTo:users.other.id}))),error=>error.status===400);
 const unassigned=await createManualRecord(f.env,users.manager,'leads',request(lead({assignedTo:''})));assert.equal(unassigned.record.workflow_assigned_to,'');
 const assigned=await createManualRecord(f.env,users.admin,'leads',request(lead({assignedTo:users.staff.id})));assert.equal((await readRecord(f.env,users.staff,'leads',assigned.recordId)).id,assigned.recordId);
 await assert.rejects(readRecord(f.env,users.sales,'leads',assigned.recordId),error=>error.status===404);
 await assert.rejects(readRecord(f.env,users.staff,'leads',unassigned.recordId),error=>error.status===404);
 assert.equal((await countManualRecords(f.env,users.sales,'leads')).count,0);assert.equal((await countManualRecords(f.env,users.staff,'leads')).count,1);assert.equal((await countManualRecords(f.env,users.manager,'leads')).count,2);
});

test('same-request retries and exact status lookup return one actor-bound saved receipt',async t=>{
 const f=fixture();t.after(()=>f.close());const input=request(lead()),first=await createManualRecord(f.env,users.sales,'leads',input),again=await createManualRecord(f.env,users.sales,'leads',input);
 assert.equal(again.duplicate,true);assert.equal(again.recordId,first.recordId);assert.deepEqual(again.record,first.record);assert.deepEqual(again.values,first.values);
 assert.equal((await getManualRecordReceipt(f.env,users.sales,input.requestId)).recordId,first.recordId);assert.equal(await getManualRecordReceipt(f.env,users.other,input.requestId),null);assert.equal(await getManualRecordReceipt(f.env,users.sales,crypto.randomUUID()),null);
 await assert.rejects(createManualRecord(f.env,users.other,'leads',input),error=>error.status===409);await assert.rejects(createManualRecord(f.env,users.sales,'orders',request(order(),input.requestId)),error=>error.status===409);
 assert.equal(f.count('ops_manual_records'),1);assert.equal(f.count('events'),1);
});

test('concurrent identical requests commit one complete record and recover the same receipt',async t=>{
 const f=fixture();t.after(()=>f.close());const input=request(order()),results=await Promise.all([createManualRecord(f.env,users.sales,'orders',input),createManualRecord(f.env,users.sales,'orders',input)]);
 assert.equal(new Set(results.map(result=>result.recordId)).size,1);assert.equal(results.filter(result=>result.duplicate).length,1);assert.equal(f.count('ops_manual_records'),1);assert.equal(f.count('record_state'),1);assert.equal(f.count('events'),1);
});

test('request UUID letter case is canonical for creation, concurrent retries and receipt lookup',async t=>{
 const f=fixture();t.after(()=>f.close());const id=crypto.randomUUID(),values=lead();
 const [first,second]=await Promise.all([createManualRecord(f.env,users.sales,'leads',request(values,id.toUpperCase())),createManualRecord(f.env,users.sales,'leads',request(values,id))]);
 assert.equal(first.requestId,id);assert.equal(second.requestId,id);assert.equal(first.recordId,second.recordId);
 assert.equal((await getManualRecordReceipt(f.env,users.sales,id.toUpperCase())).recordId,first.recordId);assert.equal(f.count('ops_manual_records'),1);assert.equal(f.count('events'),1);
});

test('concurrent reuse of a UUID for different contents cannot create an orphan or overwrite the winning record',async t=>{
 const f=fixture();t.after(()=>f.close());const id=crypto.randomUUID(),results=await Promise.allSettled([createManualRecord(f.env,users.sales,'leads',request(lead(),id)),createManualRecord(f.env,users.sales,'leads',request(lead({name:'Different Customer'}),id))]);
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1);const failed=results.find(result=>result.status==='rejected');assert.equal(failed.reason.code,'MANUAL_REQUEST_CONFLICT');
 assert.equal(f.count('ops_manual_records'),1);assert.equal(f.count('record_state'),1);assert.equal(f.count('events'),1);
});

test('audit failure rolls back record and assignment; exact retry after recovery creates one complete result',async t=>{
 const f=fixture();t.after(()=>f.close());const input=request(lead());f.setFailAudit(true);
 await assert.rejects(createManualRecord(f.env,users.sales,'leads',input),error=>error.code==='MANUAL_SAVE_UNCERTAIN'&&!error.message.includes('private-audit'));
 assert.equal(f.count('ops_manual_records'),0);assert.equal(f.count('record_state'),0);assert.equal(f.count('events'),0);
 f.setFailAudit(false);assert.equal((await createManualRecord(f.env,users.sales,'leads',input)).ok,true);assert.equal(f.count('events'),1);
});

test('a lost commit acknowledgment recovers its durable receipt, while an unavailable receipt remains explicitly uncertain',async t=>{
 const f=fixture();t.after(()=>f.close());const first=request(lead());f.setLoseCommit();const recovered=await createManualRecord(f.env,users.sales,'leads',first);assert.equal(recovered.duplicate,true);
 const second=request(lead({name:'Another Customer'}));f.setLoseCommit(true);await assert.rejects(createManualRecord(f.env,users.sales,'leads',second),error=>error.code==='MANUAL_SAVE_UNCERTAIN');
 const lookup=await getManualRecordReceipt(f.env,users.sales,second.requestId);assert.ok(lookup.recordId);assert.equal((await createManualRecord(f.env,users.sales,'leads',second)).recordId,lookup.recordId);assert.equal(f.count('ops_manual_records'),2);assert.equal(f.count('events'),2);
});

test('a live source-account role or active-state change is rejected before the create batch',async t=>{
 const f=fixture();t.after(()=>f.close());
 f.source.prepare('UPDATE users SET role=? WHERE id=?').run('sales',users.admin.id);
 await assert.rejects(createManualRecord(f.env,users.admin,'leads',request(lead({assignedTo:users.sales.id}))),error=>error.code==='MANUAL_ACCESS_CHANGED');
 f.source.prepare('UPDATE users SET role=?,is_active=0 WHERE id=?').run('admin',users.admin.id);
 await assert.rejects(createManualRecord(f.env,users.admin,'leads',request(lead({assignedTo:users.sales.id}))),error=>error.status===403);
 assert.equal(f.count('ops_manual_records'),0);assert.equal(f.count('events'),0);
});

test('the shared lead index merges source/manual rows with exact counts, pagination, nulls, Unicode and deterministic sorts',async t=>{
 const f=fixture();t.after(()=>f.close());const all=[];
 for(const [index,name] of ['Alpha','Zulu','💡','\ue000',null,'Middle'].entries()){
  const record={id:`source-${index}`,name,email:`s${index}@example.invalid`,status:'new',created_at:index===4?null:`2026-11-28 ${String(8+index).padStart(2,'0')}:00:00`,updated_at:index===4?null:`2026-11-28 ${String(8+index).padStart(2,'0')}:00:00`};f.insertSource('parts_requests',record);all.push({...record,origin:'staging'});
 }
 for(const [index,name] of ['Alpha','Zebra','中文','💡'].entries()){
  const saved=await createManualRecord(f.env,users.sales,'leads',request(lead({name}))),row=JSON.parse(f.ops.prepare('SELECT record_json FROM ops_manual_records WHERE id=?').get(saved.recordId).record_json);row.created_at=`2026-11-28T${String(9+index).padStart(2,'0')}:30:00.000Z`;row.updated_at=row.created_at;f.ops.prepare('UPDATE ops_manual_records SET record_json=? WHERE id=?').run(JSON.stringify(row),row.id);all.push(row);
 }
 const oracle=new DatabaseSync(':memory:');t.after(()=>oracle.close());oracle.exec('CREATE TABLE records(id TEXT,name TEXT,email TEXT,created_at TEXT,updated_at TEXT,origin TEXT)');for(const record of all)oracle.prepare('INSERT INTO records VALUES(?,?,?,?,?,?)').run(record.id,record.name,record.email,record.created_at,record.updated_at,record.origin);
 for(const sort of ['name','email','updated_at','origin'])for(const direction of ['asc','desc']){
  const expression=sort==='updated_at'?"strftime('%Y-%m-%dT%H:%M:%fZ',updated_at)":sort,expected=oracle.prepare(`SELECT id FROM records ORDER BY ${expression} ${direction},id ASC`).all().map(row=>row.id),actual=[];
  for(let page=1;page<=4;page++){
   const result=await listRecords(f.env,users.sales,'leads',params({page:String(page),pageSize:'3',sort,direction}));assert.equal(result.total,10);assert.equal(result.sourceCount,6);assert.equal(result.manualCount,4);assert.equal(result.manualStorageReady,true);assert.equal(result.totalsComplete,true);actual.push(...result.rows.map(row=>row.id));assert.ok(result.rows.every(row=>!Object.hasOwn(row,'__sort')));
  }
  assert.deepEqual(actual,expected,`${sort} ${direction}`);
 }
 assert.equal((await listRecords(f.env,users.sales,'leads',params({page:'1000',pageSize:'3'}))).rows.length,0);
});

test('merged orders sort by exact numeric totals and source/new status without treating manual entries as paid',async t=>{
 const f=fixture();t.after(()=>f.close());f.insertSource('orders',{id:'source-order',order_number:'SOURCE',customer_name:'Source',status:'paid',total_cents:500,payment_status:'paid'});
 const a=await createManualRecord(f.env,users.sales,'orders',request(order({items:[{name:'Part',quantity:1,unitPrice:'1.01'}]}))),b=await createManualRecord(f.env,users.sales,'orders',request(order({items:[{name:'Part',quantity:1,unitPrice:'20.00'}]})));
 const sorted=await listRecords(f.env,users.sales,'orders',params({sort:'total_cents',direction:'asc',pageSize:'1',page:'2'}));assert.equal(sorted.rows[0].id,'source-order');assert.equal(sorted.total,3);
 assert.deepEqual((await listRecords(f.env,users.sales,'orders',params({status:'paid'}))).rows.map(row=>row.id),['source-order']);assert.deepEqual(new Set((await listRecords(f.env,users.sales,'orders',params({status:'new'}))).rows.map(row=>row.id)),new Set([a.recordId,b.recordId]));
});

test('literal search and parameterized filters cover manual references without broadening either queue',async t=>{
 const f=fixture();t.after(()=>f.close());f.insertSource('parts_requests',{id:'source-percent',name:'100% exact source',status:'new'});f.insertSource('parts_requests',{id:'source-other',name:'100x other',status:'new'});
 const saved=await createManualRecord(f.env,users.sales,'leads',request(lead({name:'100% exact manual'})));
 const result=await listRecords(f.env,users.sales,'leads',params({search:'100%'}));assert.equal(result.total,2);assert.ok(result.rows.every(row=>row.name.includes('100%')));
 assert.equal((await listRecords(f.env,users.sales,'leads',params({search:saved.record.manual_reference}))).rows[0].id,saved.recordId);
 assert.equal((await listRecords(f.env,users.sales,'leads',params({search:"%' OR 1=1 --"}))).total,0);
 const injection='id; DROP TABLE users;';await listRecords(f.env,users.sales,'leads',params({sort:injection}));assert.ok(f.calls.every(call=>!call.query.includes(injection)));assert.equal(f.source.prepare('SELECT count(*) AS n FROM users').get().n,5);
});

test('complete manual order IDs and long literal Unicode searches do not exceed D1 LIKE-pattern limits',async t=>{
 const f=fixture();t.after(()=>f.close());const customer='顧客'.repeat(40),saved=await createManualRecord(f.env,users.sales,'orders',request(order({customerName:customer})));
 assert.ok(saved.recordId.length+2>50);
 for(const search of [saved.recordId,customer]){const result=await listRecords(f.env,users.sales,'orders',params({search}));assert.equal(result.total,1);assert.equal(result.rows[0].id,saved.recordId);}
 const filters=f.calls.filter(call=>call.args.includes(customer)||call.args.includes(saved.recordId));
 assert.ok(filters.some(call=>call.query.includes('instr(lower(')));
 assert.ok(filters.filter(call=>call.query.includes('count(*)')).every(call=>!call.query.includes(' LIKE ')));
});

test('nonmanual inventory and activity searches accept long Unicode and full record IDs with literal wildcard characters',async t=>{
 const f=fixture();t.after(()=>f.close());const description='部品'.repeat(35)+' 100%_exact';
 f.insertSource('products',{id:'long-source-part',name:description,status:'draft'});f.insertSource('products',{id:'other-source-part',name:'100x-any',status:'draft'});
 for(const search of [description,'100%_']){const result=await listRecords(f.env,users.staff,'parts',params({search}));assert.equal(result.total,1);assert.equal(result.rows[0].id,'long-source-part');}
 const saved=await createManualRecord(f.env,users.staff,'orders',request(order()));await applyAction(f.env,users.staff,'orders',saved.recordId,{action:'add_note',note:description});
 const searched=await activityList(f.env,users.staff,params({search:description}));assert.equal(searched.total,1);assert.equal(searched.rows[0].action,'note_added');
 const exact=await activityList(f.env,users.staff,params({search:saved.recordId}));assert.equal(exact.total,2);assert.ok(exact.rows.every(row=>row.record_id===saved.recordId));
 assert.equal((await activityList(f.env,users.staff,params({search:'100%_'}))).total,1);
 assert.ok(f.calls.filter(call=>call.query.includes('FROM "products"')).every(call=>!call.query.includes(' LIKE ')));
 assert.ok(f.calls.filter(call=>call.query.includes('FROM events')).every(call=>!call.query.includes(' LIKE ?')));
});

test('large pages remain bounded and workflow overlays respect the D1 100-parameter limit',async t=>{
 const f=fixture();t.after(()=>f.close());for(let index=0;index<101;index++)f.insertSource('parts_requests',{id:`large-${index}`,name:`Source ${index}`,status:'new',created_at:'2026-11-28 10:00:00',updated_at:'2026-11-28 10:00:00'});
 const saved=await createManualRecord(f.env,users.sales,'leads',request(lead()));
 const first=await listRecords(f.env,users.sales,'leads',params({pageSize:'100'})),second=await listRecords(f.env,users.sales,'leads',params({pageSize:'100',page:'2'}));assert.equal(first.rows.length,100);assert.equal(second.rows.length,2);assert.equal(new Set([...first.rows,...second.rows].map(row=>row.id)).size,102);assert.ok([...first.rows,...second.rows].some(row=>row.id===saved.recordId));
 assert.ok(f.calls.every(call=>call.args.length<=100));const reads=f.calls.filter(call=>call.query.includes('LIMIT ? OFFSET ?'));assert.ok(reads.every(call=>call.args.at(-2)<=100));
});

test('missing manual storage remains explicitly partial, while a storage outage never becomes an empty queue',async t=>{
 const f=fixture({schema:false});t.after(()=>f.close());f.insertSource('parts_requests',{id:'source',name:'Existing source'});
 const page=await listRecords(f.env,users.sales,'leads',params({}));assert.equal(page.rows.length,1);assert.equal(page.manualStorageReady,false);assert.equal(page.totalsComplete,false);
 await assert.rejects(createManualRecord(f.env,users.sales,'leads',request(lead())),error=>error.code==='MANUAL_STORAGE_UNAVAILABLE');
 const full=fixture();t.after(()=>full.close());full.setOffline(true);await assert.rejects(listRecords(full.env,users.sales,'leads',params({})),error=>error.status===503);
});

test('manual workflow outcomes persist separately from new/unpaid business state and unchanged confirmation does not inflate history',async t=>{
 const f=fixture();t.after(()=>f.close());const saved=await createManualRecord(f.env,users.sales,'orders',request(order()));
 const confirmed=await applyAction(f.env,users.sales,'orders',saved.recordId,{action:'set_status',status:'confirmed'});assert.equal(confirmed.record.workflow_status,'confirmed');assert.equal(confirmed.record.status,'new');assert.equal(confirmed.record.payment_status,'unpaid');
 assert.equal((await applyAction(f.env,users.sales,'orders',saved.recordId,{action:'set_status',status:'confirmed'})).unchanged,true);
 await applyAction(f.env,users.sales,'orders',saved.recordId,{action:'add_note',note:'Contacted internally; customer message not sent'});
 const events=await recordActivity(f.env,users.sales,'orders',saved.recordId);assert.equal(events.filter(event=>event.action==='workflow_status_changed').length,1);assert.equal(events.filter(event=>event.action==='manual_record_created').length,1);assert.equal(f.source.prepare('SELECT count(*) AS n FROM orders').get().n,0);
});

test('manual reassignment revokes former assignee reads, history, workflow updates and saved-receipt access',async t=>{
 const f=fixture();t.after(()=>f.close());const input=request(lead()),saved=await createManualRecord(f.env,users.sales,'leads',input);
 await assert.rejects(applyAction(f.env,users.sales,'leads',saved.recordId,{action:'assign',assignedTo:users.other.id}),error=>error.status===403);
 await applyAction(f.env,users.manager,'leads',saved.recordId,{action:'assign',assignedTo:users.other.id});
 assert.equal((await readRecord(f.env,users.other,'leads',saved.recordId)).workflow_assigned_to,users.other.id);
 for(const work of [()=>readRecord(f.env,users.sales,'leads',saved.recordId),()=>recordActivity(f.env,users.sales,'leads',saved.recordId),()=>applyAction(f.env,users.sales,'leads',saved.recordId,{action:'add_note',note:'No longer mine'})])await assert.rejects(work,error=>error.status===404);
 await assert.rejects(getManualRecordReceipt(f.env,users.sales,input.requestId),error=>error.status===403);await assert.rejects(createManualRecord(f.env,users.sales,'leads',input),error=>error.status===403);assert.equal(f.count('ops_manual_records'),1);
});

test('global activity, report totals and dashboard history revoke retained manual notes after reassignment',async t=>{
 const f=fixture();t.after(()=>f.close());const saved=await createManualRecord(f.env,users.sales,'leads',request(lead()));
 await applyAction(f.env,users.sales,'leads',saved.recordId,{action:'add_note',note:'Private former-assignee fixture note'});
 assert.equal((await activityList(f.env,users.sales,params({search:saved.recordId}))).total,2);
 await applyAction(f.env,users.manager,'leads',saved.recordId,{action:'assign',assignedTo:users.other.id});
 assert.equal((await activityList(f.env,users.sales,params({search:saved.recordId}))).total,0);
 assert.equal((await activityList(f.env,users.sales,params({search:'Private former-assignee'}))).rows.length,0);
 assert.equal((await reports(f.env,users.sales,params({}))).summary.total_events,0);
 const dashboard=await overview(f.env,users.sales);assert.equal(dashboard.activity.length,0);assert.equal(dashboard.report.summary.total_events,0);
 const audit=await activityList(f.env,users.manager,params({search:saved.recordId}));assert.equal(audit.total,3);assert.ok(audit.rows.some(row=>row.detail==='Private former-assignee fixture note'));
});

test('global activity also respects current workspace permissions after a role downgrade',async t=>{
 const f=fixture();t.after(()=>f.close());
 f.ops.prepare('INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,detail) VALUES(?,?,?,?,?,?,?,?)').run('old-refund-note',users.sales.id,users.sales.name,'manager','note_added','refunds','refund-fixture','Restricted refund fixture note');
 f.ops.prepare('INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,detail) VALUES(?,?,?,?,?,?,?,?)').run('session-event',users.sales.id,users.sales.name,'sales','signed_out','','','Session action');
 const activity=await activityList(f.env,users.sales,params({}));assert.equal(activity.total,1);assert.equal(activity.rows[0].id,'session-event');
 assert.equal((await reports(f.env,users.sales,params({module:'refunds'}))).summary.total_events,0);
 assert.equal((await activityList(f.env,users.manager,params({}))).total,2);
});

test('source workflow saves preserve a concurrent owner change and report a conflict without a false audit',async t=>{
 const f=fixture();t.after(()=>f.close());f.insertSource('parts_requests',{id:'source-lead',name:'Source customer',status:'new'});
 await applyAction(f.env,users.sales,'leads','source-lead',{action:'assign',assignedTo:users.sales.id});
 f.setBeforeBatch(()=>f.ops.prepare('UPDATE record_state SET assigned_to=?,assigned_name=? WHERE module=? AND record_id=?').run(users.other.id,users.other.name,'leads','source-lead'));
 await assert.rejects(applyAction(f.env,users.sales,'leads','source-lead',{action:'set_status',status:'confirmed'}),error=>error.status===409);
 const state=f.ops.prepare('SELECT * FROM record_state WHERE module=? AND record_id=?').get('leads','source-lead');assert.equal(state.assigned_to,users.other.id);assert.equal(state.status,'unreviewed');assert.equal(f.count('events'),1);
 assert.equal(f.source.prepare('SELECT status FROM parts_requests WHERE id=?').get('source-lead').status,'new');
});

test('simultaneous first source-record claims cannot overwrite the winning owner',async t=>{
 const f=fixture();t.after(()=>f.close());f.insertSource('parts_requests',{id:'unclaimed-lead',name:'Unclaimed customer',status:'new'});
 const results=await Promise.allSettled([applyAction(f.env,users.sales,'leads','unclaimed-lead',{action:'assign',assignedTo:users.sales.id}),applyAction(f.env,users.other,'leads','unclaimed-lead',{action:'assign',assignedTo:users.other.id})]);
 assert.equal(results.filter(result=>result.status==='fulfilled').length,1);assert.equal(results.find(result=>result.status==='rejected').reason.status,409);
 const saved=results.find(result=>result.status==='fulfilled').value.record;assert.equal(f.ops.prepare('SELECT assigned_to FROM record_state WHERE record_id=?').get('unclaimed-lead').assigned_to,saved.workflow_assigned_to);assert.equal(f.count('events'),1);
});

test('a concurrent manager reassignment cannot be overwritten by a limited-role status change or note',async t=>{
 const f=fixture();t.after(()=>f.close());const saved=await createManualRecord(f.env,users.sales,'leads',request(lead()));
 for(const action of [{action:'set_status',status:'confirmed'},{action:'add_note',note:'Race note'}]){
  f.ops.prepare('UPDATE record_state SET assigned_to=?,assigned_name=? WHERE record_id=?').run(users.sales.id,users.sales.name,saved.recordId);
  f.setBeforeBatch(()=>f.ops.prepare('UPDATE record_state SET assigned_to=?,assigned_name=? WHERE record_id=?').run(users.other.id,users.other.name,saved.recordId));
  await assert.rejects(applyAction(f.env,users.sales,'leads',saved.recordId,action),error=>error.code==='MANUAL_STALE');assert.equal(f.ops.prepare('SELECT assigned_to FROM record_state WHERE record_id=?').get(saved.recordId).assigned_to,users.other.id);
 }
 assert.equal(f.count('events'),1);
});

test('overview counts use the same assigned manual scope and additive schema replay preserves saved work',async t=>{
 const f=fixture();t.after(()=>f.close());await createManualRecord(f.env,users.sales,'leads',request(lead()));await createManualRecord(f.env,users.other,'leads',request(lead()));await createManualRecord(f.env,users.admin,'orders',request(order({assignedTo:''})));
 assert.equal((await overview(f.env,users.sales)).counts.leads,1);assert.equal((await overview(f.env,users.sales)).counts.orders,0);const admin=await overview(f.env,users.admin);assert.equal(admin.counts.leads,2);assert.equal(admin.counts.orders,1);assert.equal(admin.manualStorageReady,true);
 f.ops.exec(readFileSync(new URL('../manual-records-schema.sql',import.meta.url),'utf8'));assert.equal(f.count('ops_manual_records'),3);assert.equal(f.count('events'),3);
});
