import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {retrieveAssistantKnowledge,getKnowledgeArticle,assistantKnowledgeCurrent} from '../src/knowledge.js';
import {enqueueJob,processJobs,getJob,listJobs,validateAIOutput,sanitizeAIContext} from '../src/ai.js';

const sales={id:'sales-grounding',name:'Synthetic sales',role:'sales',is_active:1};
const staff={id:'support-grounding',name:'Synthetic support',role:'staff',is_active:1};
const admin={id:'admin-grounding',name:'Synthetic admin',role:'admin',is_active:1};
const values=(change={})=>({title:'FAQ: solenoidmatrix transmission guidance',category:'transmissions',partType:'transmission',brand:null,summary:'Published solenoidmatrix company reference',content:'PUBLISHED_SOLENOID_GUIDANCE: verify the exact solenoidmatrix transmission code before quoting.',audience:['sales_agent','support_team'],sourceLabel:'Synthetic published company source',...change});
const work=(change={})=>({team:'sales',module:'leads',recordId:'lead-grounding',user:sales,record:{id:'lead-grounding',status:'new',part_description:'solenoidmatrix transmission'},instruction:'Explain solenoidmatrix transmission guidance',...change});

function fixture({knowledge=true}={}){
 const sql=new DatabaseSync(':memory:'),source=new DatabaseSync(':memory:');
 sql.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));sql.exec(readFileSync(new URL('../ai-schema.sql',import.meta.url),'utf8'));
 if(knowledge)sql.exec(readFileSync(new URL('../knowledge-schema.sql',import.meta.url),'utf8'));
 source.exec('CREATE TABLE users(id TEXT PRIMARY KEY,name TEXT,role TEXT,is_active INTEGER,must_change_password INTEGER DEFAULT 0,totp_enabled INTEGER DEFAULT 1);CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT)');for(const user of [sales,staff,admin])source.prepare('INSERT INTO users(id,name,role,is_active) VALUES(?,?,?,?)').run(user.id,user.name,user.role,user.is_active);
 const queries=[],prompts=[];let beforeInference=null,beforeComplete=null;
 function database(db,readOnly=false){
  function execute(query,args,kind){
   queries.push({query,args,readOnly});assert.ok(args.length<=100,'D1 parameter limit');if(readOnly)assert.match(query,/^SELECT /);
   if(!readOnly&&query.startsWith("UPDATE ai_jobs SET status='completed'")&&beforeComplete){const fn=beforeComplete;beforeComplete=null;fn();}
   const prepared=db.prepare(query);if(kind==='first')return prepared.get(...args)||null;if(kind==='all')return {results:prepared.all(...args)};const result=prepared.run(...args);return {meta:{changes:result.changes}};
  }
  return {prepare(query){function bound(args=[]){return {bind(...next){return bound(next);},async first(){return execute(query,args,'first');},async all(){return execute(query,args,'all');},async run(){return execute(query,args,'run');}};}return bound();}};
 }
 const env={OPS:database(sql),READ:database(source,true),AI:{async run(_model,input){
  const context=JSON.parse(input.messages[1].content);prompts.push(context);if(beforeInference)await beforeInference(context);
  return {response:{summary:context.knowledge[0]?.content||'No published company guidance was available.',suggestions:['Review the cited company guidance and verify source facts.'],draft:'Confirm the recorded part code before making a commitment.',evidence:['record.status',...(context.knowledge.length?['knowledge.0.content']:[])],limitations:['Guidance is not a verified customer transaction.']},usage:{prompt_tokens:10,completion_tokens:10,total_tokens:20}};
 }}};
 function article(content=values(),{id=crypto.randomUUID(),status='published',draft=null,publishedAt='2026-11-28T12:00:00.000Z'}={}){
  sql.prepare('INSERT INTO ops_knowledge_articles(id,status,draft_json,published_json,revision,created_at,updated_at,published_at) VALUES(?,?,?,?,?,?,?,?)').run(id,status,draft?JSON.stringify(draft):status==='draft'?JSON.stringify(content):null,status==='draft'?null:JSON.stringify(content),crypto.randomUUID(),publishedAt,publishedAt,status==='draft'?null:publishedAt);return id;
 }
 return {sql,source,env,queries,prompts,article,setInference(fn){beforeInference=fn;},setBeforeComplete(fn){beforeComplete=fn;},close(){sql.close();source.close();}};
}

test('assistant retrieval ranks bounded published guidance and excludes private drafts and other audiences',async t=>{
 const f=fixture();t.after(()=>f.close());const publicId=f.article(values(),{draft:values({content:'PRIVATE_DRAFT_MARKER'})});
 f.article(values({content:'NEVER_PUBLISHED_MARKER'}),{status:'draft'});f.article(values({content:'WITHDRAWN_MARKER'}),{status:'unpublished'});f.article(values({content:'FINANCE_ONLY_MARKER',audience:['finance_team']}));
 const result=await retrieveAssistantKnowledge(f.env,sales,work());assert.equal(result.storageReady,true);assert.ok(result.articles.length>0&&result.articles.length<=4);assert.equal(result.articles[0].id,publicId);assert.ok(result.articles.every(article=>article.content.length<=1500));
 assert.doesNotMatch(JSON.stringify(result),/PRIVATE_DRAFT_MARKER|NEVER_PUBLISHED_MARKER|WITHDRAWN_MARKER|FINANCE_ONLY_MARKER/);
 const all=await retrieveAssistantKnowledge(f.env,admin,work());assert.match(JSON.stringify(all),/FINANCE_ONLY_MARKER/);assert.doesNotMatch(JSON.stringify(all),/PRIVATE_DRAFT_MARKER|NEVER_PUBLISHED_MARKER/);
});

test('FAQ, rebuttal and history playbooks remain current-role published references',async t=>{
 const f=fixture();t.after(()=>f.close());const collections=[['FAQ: uniquegearhelp', 'general','faq'],['Objection: uniquepricehelp','sales_objections','rebuttal'],['uniquehistoryhelp','part_history','history']];
 for(const [title,category,collection] of collections){const id=f.article(values({title,category,summary:title,content:title+' published guidance'}));const result=await retrieveAssistantKnowledge(f.env,sales,{team:'sales',record:{},instruction:title});assert.ok(result.articles.some(article=>article.id===id&&article.collection===collection));}
});

test('queued jobs retain only IDs and versions, then use current published guidance with verified citations',async t=>{
 const f=fixture();t.after(()=>f.close());const id=f.article();const queued=await enqueueJob(f.env,work());const raw=f.sql.prepare('SELECT input_json FROM ai_jobs WHERE id=?').get(queued.job.id).input_json;
 assert.doesNotMatch(raw,/PUBLISHED_SOLENOID_GUIDANCE|publicationGuard|publishedJson/);assert.match(raw,/knowledgeRefs/);
 const result=await processJobs(f.env,{jobId:queued.job.id});assert.equal(result.completed,1);assert.equal(f.prompts.length,1);assert.doesNotMatch(JSON.stringify(f.prompts[0]),/publicationGuard|publishedJson|draft_json/);
 const job=await getJob(f.env,queued.job.id,sales),source=job.output.knowledge_sources.find(item=>item.id===id),current=await getKnowledgeArticle(f.env,sales,id);
 assert.equal(source.version,current.version);assert.equal(source.sourceUrl,current.sourceUrl);assert.equal(source.title,current.title);assert.equal(source.cited,true);assert.equal(job.knowledgeState,'current');assert.ok(job.output.evidence_refs.includes('knowledge.0.content'));
});

test('published changes between enqueue and execution replace queued references rather than reuse stale text',async t=>{
 const f=fixture();t.after(()=>f.close());const id=f.article();const queued=await enqueueJob(f.env,work());
 f.sql.prepare('UPDATE ops_knowledge_articles SET published_json=?,published_at=? WHERE id=?').run(JSON.stringify(values({content:'CURRENT_SOLENOID_GUIDANCE: check the current supplier document.'})),'2026-11-28T13:00:00.000Z',id);
 const next=await enqueueJob(f.env,work());assert.equal(next.created,true);assert.notEqual(next.job.id,queued.job.id);
 await processJobs(f.env,{jobId:queued.job.id});assert.match(JSON.stringify(f.prompts[0]),/CURRENT_SOLENOID_GUIDANCE/);assert.doesNotMatch(JSON.stringify(f.prompts[0]),/PUBLISHED_SOLENOID_GUIDANCE/);
 const output=(await getJob(f.env,queued.job.id,sales)).output;assert.equal(output.knowledge_sources.find(source=>source.id===id).version,(await getKnowledgeArticle(f.env,sales,id)).version);
});

test('inactive or changed-role owners are rejected before inference and before paid budget reservation',async t=>{
 for(const change of [{is_active:0,role:'sales'},{is_active:1,role:'staff'}]){
  const f=fixture();t.after(()=>f.close());f.article();const queued=await enqueueJob(f.env,work());f.source.prepare('UPDATE users SET is_active=?,role=? WHERE id=?').run(change.is_active,change.role,sales.id);
  await processJobs(f.env,{jobId:queued.job.id});assert.equal(f.prompts.length,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM ai_daily_usage').get().n,0);const job=await getJob(f.env,queued.job.id);assert.equal(job.status,'failed');assert.equal(job.error_code,'AI_ACCESS_CHANGED');assert.equal(job.output,null);
 }
});

test('required password and sales two-factor setup are rechecked without reading authentication secrets',async t=>{
 for(const reason of ['password','totp']){
  const f=fixture();t.after(()=>f.close());f.article();const queued=await enqueueJob(f.env,work());
  if(reason==='password')f.source.prepare('UPDATE users SET must_change_password=1 WHERE id=?').run(sales.id);else{f.source.prepare('UPDATE users SET totp_enabled=0 WHERE id=?').run(sales.id);f.source.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('require_2fa_sales','1');}
  await processJobs(f.env,{jobId:queued.job.id});assert.equal(f.prompts.length,0);assert.equal((await getJob(f.env,queued.job.id)).error_code,'AI_ACCESS_CHANGED');assert.ok(f.queries.filter(query=>query.readOnly).every(query=>!/password_hash|totp_secret|session|cookie/i.test(query.query)));
 }
});

const shared={id:'break-glass',email:'break-glass@local',name:'Shared admin',role:'admin'};
test('shared-key jobs retain no session credentials and only an exact live-session run can complete them',async t=>{
 const f=fixture();t.after(()=>f.close());f.article();delete f.env.READ;
 const queued=await enqueueJob(f.env,work({user:{...shared,cookie:'private-session-fixture',authorization:'private-key-fixture'}}));assert.equal(queued.job.requiresLiveSession,true);
 const raw=f.sql.prepare('SELECT input_json FROM ai_jobs WHERE id=?').get(queued.job.id).input_json;assert.equal(JSON.parse(raw).authenticationMode,'shared-session');assert.doesNotMatch(raw,/private-session-fixture|private-key-fixture|cookie|authorization|verifySession/);
 assert.equal((await processJobs(f.env)).processed,0);assert.equal((await processJobs(f.env,{jobId:queued.job.id})).processed,0);assert.equal(f.prompts.length,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM ai_daily_usage').get().n,0);
 assert.equal((await listJobs(f.env,{status:'queued',backgroundOnly:true})).total,0);
 await assert.rejects(processJobs(f.env,{verifySession:async()=>shared}),/one exact assistant job/);
 let verified=0;const result=await processJobs(f.env,{jobId:queued.job.id,verifySession:async()=>{verified++;return shared;}});assert.equal(result.completed,1);assert.equal(verified,2);assert.equal(f.prompts.length,1);assert.equal((await getJob(f.env,queued.job.id,shared)).knowledgeState,'current');
});

test('expired, changed, inactive or unverifiable shared sessions defer before inference or budget reservation',async t=>{
 for(const current of [null,{...shared,id:'different-admin'},{...shared,role:'manager'},{...shared,email:'individual@example.invalid'},{...shared,is_active:0},{...shared,is_active:false},'throw']){
  const f=fixture();t.after(()=>f.close());const queued=await enqueueJob(f.env,work({user:shared}));
  const result=await processJobs(f.env,{jobId:queued.job.id,verifySession:async()=>{if(current==='throw')throw Error('Session verification unavailable');return current;}});
  assert.equal(result.sessionDeferred,1);assert.equal(f.prompts.length,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM ai_daily_usage').get().n,0);
  const job=await getJob(f.env,queued.job.id);assert.equal(job.status,'queued');assert.equal(job.error_code,'AI_SESSION_REQUIRED');assert.equal(job.attempts,0);assert.equal(job.output,null);
 }
});

test('shared session expiry during inference discards the result and a current exact-session retry can recover',async t=>{
 const f=fixture();t.after(()=>f.close());f.article();const queued=await enqueueJob(f.env,work({user:shared}));let checks=0;
 const deferred=await processJobs(f.env,{jobId:queued.job.id,verifySession:async()=>++checks===1?shared:null});assert.equal(deferred.sessionDeferred,1);assert.equal(f.prompts.length,1);
 let job=await getJob(f.env,queued.job.id);assert.equal(job.status,'queued');assert.equal(job.error_code,'AI_SESSION_REQUIRED');assert.equal(job.output,null);assert.equal(f.sql.prepare('SELECT result_json FROM ai_jobs WHERE id=?').get(queued.job.id).result_json,null);
 assert.equal((await processJobs(f.env,{jobId:queued.job.id})).processed,0);assert.equal(f.prompts.length,1);
 const recovered=await processJobs(f.env,{jobId:queued.job.id,verifySession:async()=>shared});assert.equal(recovered.completed,1);assert.equal(f.prompts.length,2);job=await getJob(f.env,queued.job.id,shared);assert.equal(job.status,'completed');assert.equal(job.error_code,null);assert.equal(job.knowledgeState,'current');assert.equal(f.sql.prepare('SELECT sum(attempts) n FROM ai_daily_usage').get().n,2);
});

test('a bounded request-lifetime inference timeout releases the lease and ignores a late model response',async t=>{
 const f=fixture();t.after(()=>f.close());const queued=await enqueueJob(f.env,work({user:shared}));let finish;
 f.env.AI={run(){return new Promise(resolve=>{finish=resolve;});}};
 const result=await processJobs(f.env,{jobId:queued.job.id,verifySession:async()=>shared,inferenceTimeoutMs:5});assert.equal(result.requeued,1);
 const row=f.sql.prepare('SELECT status,error_code,result_json,lease_token,next_attempt_at FROM ai_jobs WHERE id=?').get(queued.job.id);assert.equal(row.status,'queued');assert.equal(row.error_code,'AI_TIMEOUT');assert.equal(row.lease_token,null);assert.equal(row.result_json,null);assert.ok(Date.parse(row.next_attempt_at)>Date.now());
 finish({response:{summary:'Late response must not be retained'}});await Promise.resolve();assert.equal((await getJob(f.env,queued.job.id)).output,null);
});

test('manual assignment is rechecked both before inference and after a running model response',async t=>{
 for(const during of [false,true]){
  const f=fixture();t.after(()=>f.close());f.article();const id='manual-lead:'+crypto.randomUUID();f.sql.prepare('INSERT INTO record_state(module,record_id,assigned_to) VALUES(?,?,?)').run('leads',id,sales.id);
  const queued=await enqueueJob(f.env,work({recordId:id}));const revoke=()=>f.sql.prepare('UPDATE record_state SET assigned_to=? WHERE record_id=?').run(staff.id,id);if(during)f.setInference(revoke);else revoke();
  await processJobs(f.env,{jobId:queued.job.id});assert.equal(f.prompts.length,during?1:0);const job=await getJob(f.env,queued.job.id);assert.equal(job.status,'failed');assert.equal(job.error_code,'AI_ACCESS_CHANGED');assert.equal(job.output,null);
 }
});

test('unpublication during generation or immediately before commit cannot persist an answer',async t=>{
 for(const afterCheck of [false,true]){
  const f=fixture();t.after(()=>f.close());const id=f.article(),queued=await enqueueJob(f.env,work());const unpublish=()=>f.sql.prepare("UPDATE ops_knowledge_articles SET status='unpublished' WHERE id=?").run(id);
  if(afterCheck)f.setBeforeComplete(unpublish);else f.setInference(unpublish);
  await processJobs(f.env,{jobId:queued.job.id});assert.equal(f.prompts.length,1);const job=await getJob(f.env,queued.job.id);assert.equal(job.status,'failed');assert.equal(job.error_code,'AI_KNOWLEDGE_CHANGED');assert.equal(job.output,null);assert.equal(f.sql.prepare('SELECT result_json FROM ai_jobs WHERE id=?').get(queued.job.id).result_json,null);
 }
});

test('saved direct and queue responses hide old answer text after publication or audience changes',async t=>{
 for(const change of ['unpublish','revise','audience']){
  const f=fixture();t.after(()=>f.close());const id=f.article(),queued=await enqueueJob(f.env,work());await processJobs(f.env,{jobId:queued.job.id});assert.match(JSON.stringify((await getJob(f.env,queued.job.id,sales)).output),/PUBLISHED_SOLENOID_GUIDANCE/);
  if(change==='unpublish')f.sql.prepare("UPDATE ops_knowledge_articles SET status='unpublished' WHERE id=?").run(id);else f.sql.prepare('UPDATE ops_knowledge_articles SET published_json=? WHERE id=?').run(JSON.stringify(values(change==='audience'?{audience:['finance_team']}:{content:'REVISED_GUIDANCE'})),id);
  const direct=await getJob(f.env,queued.job.id,sales),queue=await listJobs(f.env,{viewer:sales,ownerId:sales.id});assert.equal(direct.output,null);assert.equal(direct.knowledgeState,'unavailable');assert.equal(queue.rows[0].output,null);assert.doesNotMatch(JSON.stringify([direct,queue]),/PUBLISHED_SOLENOID_GUIDANCE/);
 }
});

test('missing managed knowledge storage preserves permitted built-ins with an explicit limitation',async t=>{
 const f=fixture({knowledge:false});t.after(()=>f.close());const retrieved=await retrieveAssistantKnowledge(f.env,sales,work());assert.equal(retrieved.storageReady,false);assert.ok(retrieved.articles.length>0);assert.ok(retrieved.articles.every(article=>article.id.startsWith('builtin-')));
 const queued=await enqueueJob(f.env,work());await processJobs(f.env,{jobId:queued.job.id});const job=await getJob(f.env,queued.job.id,sales);assert.equal(job.status,'completed');assert.ok(job.output.limitations.some(item=>item.includes('Managed knowledge storage was unavailable')));
});

test('unsupported model citations and uncited guidance are rejected, while sources are server-authored',async t=>{
 const f=fixture();t.after(()=>f.close());f.article();const guidance=await retrieveAssistantKnowledge(f.env,sales,work()),context={...sanitizeAIContext(work()),knowledge:guidance.articles};
 const output={summary:'Fixture answer',suggestions:[],draft:'',evidence:['record.status'],limitations:[]};assert.throws(()=>validateAIOutput(output,context),/did not cite/);
 assert.throws(()=>validateAIOutput({...output,evidence:['https://unverified.example/source']},context),/not in the record/);
 assert.throws(()=>validateAIOutput({...output,evidence:['knowledge.99.content']},context),/not in the record/);
 assert.throws(()=>validateAIOutput({...output,evidence:['knowledge.0.content'],knowledge_sources:[{id:'invented'}]},context),/unexpected fields/);
 const valid=validateAIOutput({...output,evidence:['knowledge.0.content']},context);assert.equal(valid.knowledge_sources[0].version,guidance.articles[0].version);assert.equal(valid.knowledge_sources[0].cited,true);
});

test('100 saved jobs with 400 different articles recheck publication in bounded batches',async t=>{
 const f=fixture();t.after(()=>f.close());const insert=f.sql.prepare('INSERT INTO ai_jobs(id,team,module,record_id,owner_id,owner_name,owner_role,status,dedup_key,input_json,result_json,model) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
 for(let jobIndex=0;jobIndex<100;jobIndex++){
  const sources=[];for(let articleIndex=0;articleIndex<4;articleIndex++){const id=f.article(values({title:`Published fixture ${jobIndex}-${articleIndex}`})),current=await getKnowledgeArticle(f.env,sales,id);sources.push({id,version:current.version,title:current.title,sourceLabel:current.sourceLabel,sourceUrl:current.sourceUrl,publishedAt:current.publishedAt,cited:true});}
  insert.run('job-'+jobIndex,'sales','leads','lead-'+jobIndex,sales.id,sales.name,sales.role,'completed','dedup-'+jobIndex,'{}',JSON.stringify({summary:'Safe fixture output',knowledge_sources:sources}),'fixture-model');
 }
 f.queries.length=0;const result=await listJobs(f.env,{viewer:sales,ownerId:sales.id,pageSize:100});assert.equal(result.rows.length,100);assert.ok(result.rows.every(job=>job.knowledgeState==='current'));
 const lookups=f.queries.filter(item=>item.query.includes('FROM ops_knowledge_articles'));assert.equal(lookups.length,5);assert.ok(lookups.every(item=>item.args.length<=92));
});

test('current article checks reject malformed reference lists without widening access',async t=>{
 const f=fixture();t.after(()=>f.close());const id=f.article(values({audience:['finance_team']})),article=await getKnowledgeArticle(f.env,admin,id);
 assert.equal(await assistantKnowledgeCurrent(f.env,sales,[{id,version:article.version}]),false);assert.equal(await assistantKnowledgeCurrent(f.env,sales,[{id,version:'invalid'}]),false);assert.equal(await assistantKnowledgeCurrent(f.env,sales,Array(5).fill({id,version:article.version})),false);
});
