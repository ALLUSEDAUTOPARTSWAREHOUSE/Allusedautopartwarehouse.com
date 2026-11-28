import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {sanitizeAIContext,validateAIOutput,enqueueJob,processJobs,getJob,listJobs,getAIHealth,MANUAL_JOB_SCOPE_SQL} from '../src/ai.js';

function ops() {
  const sql=new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../ai-schema.sql',import.meta.url),'utf8'));
  sql.exec('CREATE TABLE events (id TEXT PRIMARY KEY,actor_id TEXT,actor_name TEXT,actor_role TEXT,action TEXT,module TEXT,record_id TEXT,outcome TEXT,detail TEXT,created_at TEXT)');
  sql.exec("CREATE TABLE settings (key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT INTO settings(key,value) VALUES('automation','{\"maxPerDay\":200,\"enabled\":true}')");
  return {sql,prepare(query){return {bind(...params){return {
    async first(){return sql.prepare(query).get(...params)||null;},
    async all(){return {results:sql.prepare(query).all(...params)};},
    async run(){const r=sql.prepare(query).run(...params);return {meta:{changes:r.changes}};}
  };},async first(){return sql.prepare(query).get()||null;},async all(){return {results:sql.prepare(query).all()};}};}};
}
const user={id:'staff-1',name:'Example agent',role:'sales'};
const base={team:'sales',module:'leads',recordId:'lead-1',user,record:{id:'lead-1',status:'new',make:'Toyota',model:'Camry',year:2018}};
function currentAccount(){
 return {prepare(query){
  assert.match(query,/^SELECT id,name,role,is_active,must_change_password,totp_enabled FROM users WHERE id=\?$/);
  return {bind(id){return {async first(){return id===user.id?{...user,is_active:1,must_change_password:0,totp_enabled:1}:null;}};}};
 }};
}
function answer(input){const context=input?JSON.parse(input.messages[1].content):null;return {response:{summary:'The lead is recorded as new.',suggestions:['Confirm the required part and fitment.'],draft:'Please confirm the part you need.',evidence:['record.status',...(context?.knowledge?.length?['knowledge.0.content']:[])],limitations:['The exact part is not recorded.']},usage:{prompt_tokens:100,completion_tokens:60,total_tokens:160}};}

test('context removes sensitive structured fields and contact details from free text',()=>{
  const c=sanitizeAIContext({recordId:'lead-1',record:{id:'lead-1',name:'Example person',email:'person@example.com',password_hash:'secret',session_token:'secret',address:'123 Main Street',status:'new',notes:'Email person@example.com or phone 212-555-0199. Deliver to 123 Main Street.'}});
  const s=JSON.stringify(c);
  for(const forbidden of ['person@example.com','212-555-0199','123 Main Street','password_hash','session_token','secret'])assert.ok(!s.includes(forbidden),forbidden);
  assert.equal(c.record.name,'Example person');assert.equal(c.record.id,'lead-1');
});

test('output evidence is resolved to supplied values and invented fields are rejected',()=>{
  const c=sanitizeAIContext(base);
  const result=validateAIOutput(answer().response,c);
  assert.equal(result.evidence[0],'record.status: new');assert.equal(result.draftOnly,true);
  assert.throws(()=>validateAIOutput({...answer().response,evidence:['record.paid']},c),/not in the record/);
  assert.throws(()=>validateAIOutput({...answer().response,sendEmail:true},c),/unexpected fields/);
});

test('exact monetary amounts and nested related parts survive with units and no contact fields',()=>{
  const c=sanitizeAIContext({recordId:'order-1',record:{order_number:'AU-1001',total_cents:12345,currency:'USD',stock_qty:7,part_description:'Used transmission',oem_part_number:'123-A',engine_code:'2AR',transmission_code:'U760E',related_records:[{label:'Line items',rows:[{id:'line-1',unit_cents:12345,qty:1,customer_email:'person@example.com',fitments:[{make:'Toyota'}]}]}]}});
  assert.equal(c.record.total_cents,12345);assert.equal(c.record.stock_qty,7);assert.equal(c.record.order_number,'AU-1001');
  assert.equal(c.record.related_records[0].rows[0].unit_cents,12345);
  assert.equal(c.record.related_records[0].rows[0].fitments[0].make,'Toyota');
  assert.ok(!JSON.stringify(c).includes('person@example.com'));
  assert.ok(c.evidencePaths.includes('record.related_records.0.rows.0.unit_cents'));
});

test('numeric order and part identifiers remain exact',()=>{
  const c=sanitizeAIContext({recordId:'123456789012',record:{order_number:'202611280001',oem_part_number:'1234567890123',customer_phone:'12125550199'}});
  assert.equal(c.record.id,'123456789012');assert.equal(c.record.order_number,'202611280001');assert.equal(c.record.oem_part_number,'1234567890123');assert.ok(!('customer_phone' in c.record));
});

test('same snapshot deduplicates, open events do not defeat deduplication, staff cannot enqueue a higher role team',async()=>{
  const env={OPS:ops(),READ:currentAccount()};
  const a=await enqueueJob(env,base);
  const b=await enqueueJob(env,{...base,activity:[{action:'record_opened',created_at:new Date().toISOString()}]});
  assert.equal(a.created,true);assert.equal(b.created,false);assert.equal(a.job.id,b.job.id);
  assert.equal(env.OPS.sql.prepare('SELECT COUNT(*) AS n FROM ai_jobs').get().n,1);
  await assert.rejects(enqueueJob(env,{...base,team:'buying'}),/role/);
});

test('automatic queue event records automation as actor and keeps staff ownership separately',async()=>{
  const env={OPS:ops(),READ:currentAccount()};
  const {job}=await enqueueJob(env,{...base,automatic:true});
  const e=env.OPS.sql.prepare("SELECT * FROM events WHERE action='ai_queued'").get();
  assert.equal(e.actor_id,'system');assert.equal(e.actor_name,'Automation');assert.equal(e.actor_role,'system');
  assert.equal(JSON.parse(e.detail).requestedBy,user.id);assert.equal(job.owner_id,user.id);
});

test('a successful model response persists actual output, token usage, and separate AI actor event',async()=>{
  let calls=0;const env={OPS:ops(),READ:currentAccount(),AI:{async run(model,input){calls++;assert.equal(input.stream,false);assert.equal(input.response_format.type,'json_schema');return answer(input);}}};
  const {job}=await enqueueJob(env,base);
  const summary=await processJobs(env,{jobId:job.id});
  assert.equal(calls,1);assert.equal(summary.completed,1);
  const result=await getJob(env,job.id);
  assert.equal(result.status,'completed');assert.equal(result.result.summary,answer().response.summary);assert.equal(result.usage.totalTokens,160);
  assert.ok(!('input_json' in result));assert.ok(!('lease_token' in result));
  assert.equal(env.OPS.sql.prepare("SELECT actor_id FROM events WHERE action='ai_completed'").get().actor_id,'ai:sales');
  const health=await getAIHealth(env);assert.equal(health.inferenceVerified,true);assert.equal(health.dailyAttempts,1);
});

test('concurrent processors acquire only one lease for a job',async()=>{
  let calls=0;const env={OPS:ops(),READ:currentAccount(),AI:{async run(_model,input){calls++;await new Promise(resolve=>setTimeout(resolve,15));return answer(input);}}};
  const {job}=await enqueueJob(env,base);
  await Promise.all([processJobs(env,{jobId:job.id}),processJobs(env,{jobId:job.id})]);
  assert.equal(calls,1);assert.equal((await getJob(env,job.id)).status,'completed');
});

test('invalid model output is retried at most three times and never becomes a recommendation',async()=>{
  let calls=0;const env={OPS:ops(),READ:currentAccount(),AI:{async run(_model,input){calls++;return {response:'not JSON'};}}};
  const {job}=await enqueueJob(env,base);
  for(let i=0;i<4;i++){
    env.OPS.sql.prepare('UPDATE ai_jobs SET next_attempt_at=NULL WHERE id=?').run(job.id);
    await processJobs(env,{jobId:job.id});
  }
  const result=await getJob(env,job.id);assert.equal(calls,3);assert.equal(result.status,'failed');assert.equal(result.result,null);assert.equal(result.attempts,3);assert.equal(result.error_code,'AI_INVALID_OUTPUT');
});

test('daily budget defers excess jobs without counting an unperformed attempt',async()=>{
  let calls=0;const env={OPS:ops(),READ:currentAccount(),AI_DAILY_BUDGET:'1',AI:{async run(_model,input){calls++;return answer(input);}}};
  await enqueueJob(env,base);
  const second=await enqueueJob(env,{...base,recordId:'lead-2'});
  const report=await processJobs(env,{limit:5});
  assert.equal(calls,1);assert.equal(report.budgetDeferred,1);
  const pending=await getJob(env,second.job.id);assert.equal(pending.status,'queued');assert.equal(pending.attempts,0);assert.equal(pending.error_code,'AI_DAILY_LIMIT');
  const visible=await listJobs(env,{ownerId:user.id,allowedModules:['leads']});assert.equal(visible.total,2);
  const hidden=await listJobs(env,{allowedModules:[]});assert.equal(hidden.total,0);
});

test('unavailable AI fails honestly without canned content',async()=>{
  const env={OPS:ops(),READ:currentAccount()};const {job}=await enqueueJob(env,base);
  await processJobs(env,{jobId:job.id});
  const result=await getJob(env,job.id);assert.equal(result.status,'failed');assert.equal(result.error_code,'AI_UNAVAILABLE');assert.equal(result.result,null);
});

test('saved automation daily limit is enforced and cannot exceed the environment cap',async()=>{
  let calls=0;const env={OPS:ops(),READ:currentAccount(),AI_DAILY_BUDGET:'5',AI:{async run(_model,input){calls++;return answer(input);}}};
  env.OPS.sql.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({maxPerDay:1,enabled:true}));
  await enqueueJob(env,base);await enqueueJob(env,{...base,recordId:'lead-2'});
  await processJobs(env,{limit:5});assert.equal(calls,1);assert.equal((await getAIHealth(env)).dailyLimit,1);
  env.OPS.sql.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({maxPerDay:200,enabled:true}));
  assert.equal((await getAIHealth(env)).dailyLimit,5);
});

test('manual-job assignment scope filters before count and pagination without a new-table dependency or provider call',async t=>{
  let providerCalls=0;const env={OPS:ops(),READ:currentAccount(),AI:{async run(){providerCalls++;throw Error('Inference is not part of this authorization test');}}};t.after(()=>env.OPS.sql.close());
  env.OPS.sql.exec('CREATE TABLE record_state(module TEXT,record_id TEXT,assigned_to TEXT,PRIMARY KEY(module,record_id))');
  const cases=[
    {recordId:'lead-source',assigned:undefined},
    {recordId:'manual-lead:owned',assigned:user.id},
    {recordId:'manual-lead:reassigned',assigned:'other-agent'},
    {recordId:'manual-order:unassigned',assigned:''},
    {recordId:'manual-lead:missing-state',assigned:undefined},
    {recordId:'manual-lead:wrong-module',assigned:user.id,stateModule:'orders'},
  ],jobs=[];
  for(const [index,entry] of cases.entries()){
    const module=entry.recordId.startsWith('manual-order:')?'orders':'leads',team=module==='orders'?'orders':'sales';
    const {job}=await enqueueJob(env,{...base,team,module,recordId:entry.recordId});jobs.push(job);
    env.OPS.sql.prepare('UPDATE ai_jobs SET created_at=? WHERE id=?').run(`2026-11-28T10:00:0${index}.000Z`,job.id);
    if(entry.assigned!==undefined)env.OPS.sql.prepare('INSERT INTO record_state VALUES(?,?,?)').run(entry.stateModule||module,entry.recordId,entry.assigned);
  }
  const filters={ownerId:user.id,allowedModules:['leads','orders'],manualScopeUserId:user.id,pageSize:1};
  const first=await listJobs(env,filters),second=await listJobs(env,{...filters,page:2});
  assert.equal(first.total,2);assert.equal(first.rows.length,1);assert.equal(first.rows[0].id,jobs[1].id);assert.equal(second.rows[0].id,jobs[0].id);
  assert.equal(env.OPS.sql.prepare(`SELECT count(*) AS n FROM ai_jobs WHERE owner_id=? AND ${MANUAL_JOB_SCOPE_SQL}`).get(user.id,user.id).n,first.total);
  assert.equal((await listJobs(env,{ownerId:user.id,allowedModules:['leads','orders']})).total,6);
  env.OPS.sql.prepare('UPDATE record_state SET assigned_to=? WHERE record_id=?').run('other-agent','manual-lead:owned');
  const after=await listJobs(env,filters);assert.equal(after.total,1);assert.equal(after.rows[0].id,jobs[0].id);
  assert.equal(providerCalls,0);assert.equal(env.OPS.sql.prepare("SELECT name FROM sqlite_master WHERE name='ops_manual_records'").get(),undefined);
});

test('manual-job scope cannot be disabled with a blank identity or widened using an owner argument',async t=>{
  const env={OPS:ops(),READ:currentAccount()};t.after(()=>env.OPS.sql.close());env.OPS.sql.exec('CREATE TABLE record_state(module TEXT,record_id TEXT,assigned_to TEXT,PRIMARY KEY(module,record_id))');
  await enqueueJob(env,{...base,recordId:'manual-lead:private'});
  env.OPS.sql.prepare('INSERT INTO record_state VALUES(?,?,?)').run('leads','manual-lead:private','someone-else');
  assert.equal((await listJobs(env,{ownerId:user.id,manualScopeUserId:user.id})).total,0);
  await assert.rejects(listJobs(env,{ownerId:user.id,manualScopeUserId:''}),error=>error.status===403);
  assert.equal((await listJobs(env,{manualScopeUserId:user.id,allowedModules:[]})).total,0);
});
