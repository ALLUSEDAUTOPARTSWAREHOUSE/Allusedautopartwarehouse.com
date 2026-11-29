import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { chatMeta, listChatThreads, getChatThread, getChatReceipt, sendChatMessage } from '../src/chat.js';
import { reserveBudget } from '../src/ai.js';

const SALES={id:'chat-sales',name:'Synthetic Sales',email:'sales@example.invalid',role:'sales',is_active:1};
const OTHER={...SALES,id:'chat-other',email:'other@example.invalid'};
const SHARED={id:'break-glass',name:'Shared Administrator',email:'break-glass@local',role:'admin',is_active:1};
const input=(extra={})=>({requestId:crypto.randomUUID(),message:'Help me draft a clear internal note.',mode:'chat',tone:'professional',...extra});
const articleValues=(extra={})=>({title:'FAQ: solenoidmatrix reference',category:'general',partType:'transmission',brand:null,summary:'Published solenoidmatrix guidance.',content:'CURRENT_GUIDANCE_MARKER: verify the solenoidmatrix code before making a commitment.',audience:['sales_agent','support_team'],sourceLabel:'Synthetic approved guidance',...extra});

function fixture(t,{knowledge=true,chat=true}={}){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec('PRAGMA foreign_keys=ON');
 for(const file of ['schema.sql','ai-schema.sql',...(knowledge?['knowledge-schema.sql']:[]),...(chat?['chat-schema.sql']:[])])sql.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 const queries=[],prompts=[],calls=[],state={failTurn:false,loseClaimAck:false,loseCompletionAck:false,beforeComplete:null,model:null};
 const db={prepare(query){
  function bound(params=[]){
   function record(){assert.ok(params.length<=100,'D1 parameter limit');queries.push({query,params});}
   function run(){
    record();
    if(state.failTurn&&/^INSERT INTO portal_chat_turns/.test(query))throw Error('PRIVATE_STORAGE_DETAIL');
    if(/^UPDATE portal_chat_turns SET status='completed'/.test(query)&&state.beforeComplete){const fn=state.beforeComplete;state.beforeComplete=null;fn();}
    const result=sql.prepare(query).run(...params);
    if(/^UPDATE portal_chat_turns SET status='completed'/.test(query)&&state.loseCompletionAck){state.loseCompletionAck=false;throw Error('PRIVATE_LOST_COMPLETION_ACK');}
    return {meta:{changes:result.changes}};
   }
   return {bind:(...next)=>bound(next),async first(){record();return sql.prepare(query).get(...params)||null;},async all(){record();return {results:sql.prepare(query).all(...params)};},async run(){return run();},_run:run};
  }
  return bound();
 },async batch(statements){
  sql.exec('BEGIN IMMEDIATE');let result;
  try{result=statements.map(statement=>statement._run());sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}
  if(state.loseClaimAck){state.loseClaimAck=false;throw Error('PRIVATE_LOST_CLAIM_ACK');}return result;
 }};
 const env={OPS:db,AI:{async run(model,options){
  const context=JSON.parse(options.messages[1].content);prompts.push(context);calls.push({model,options});
  if(state.model)return state.model(context,options);
  return {response:{reply:'Review the supplied facts and prepare a draft.',...(['email','follow_up'].includes(context.request.mode)?{emailDraft:{subject:'Draft follow-up',body:'Hello [Customer],\nPlease confirm the requested part details.\n[Your name]'}}:{})}};
 }}};
 const send=(value=input(),user=SALES,options={})=>sendChatMessage(env,user,value,{verifySession:async()=>user,...options});
 const count=table=>Number(sql.prepare('SELECT count(*) AS n FROM '+table).get().n);
 function article(values=articleValues(),{id=crypto.randomUUID(),status='published'}={}){sql.prepare('INSERT INTO ops_knowledge_articles(id,status,published_json,revision,created_at,updated_at,published_at) VALUES(?,?,?,?,?,?,?)').run(id,status,JSON.stringify(values),crypto.randomUUID(),'2026-11-28T12:00:00.000Z','2026-11-28T12:00:00.000Z','2026-11-28T12:00:00.000Z');return id;}
 return {sql,env,state,queries,prompts,calls,send,count,article};
}

test('all four staff roles have private chat while unsupported or inactive accounts never reach storage',async t=>{
 const f=fixture(t);
 for(const role of ['sales','staff','manager','admin']){
  const user={...SALES,id:'owner-'+role,role};const meta=await chatMeta(f.env,user);assert.equal(meta.canRead,true);assert.equal(meta.canSend,true);assert.equal(meta.draftOnly,true);
  const reply=await f.send(input(),user);assert.equal(reply.status,'completed');assert.equal((await listChatThreads(f.env,user)).threads.length,1);
 }
 f.queries.length=0;
 for(const user of [null,{...SALES,role:'customer'},{...SALES,role:'system'},{...SALES,role:'toString'},{...SALES,is_active:0}]){
  assert.equal((await chatMeta(f.env,user)).canRead,false);
  await assert.rejects(f.send(input(),user),error=>[401,403].includes(error.status));
 }
 assert.equal(f.queries.length,0);
});

test('schema readiness is honest and conversations remain readable without an inference binding',async t=>{
 const missing=fixture(t,{chat:false});assert.equal((await chatMeta(missing.env,SALES)).storageReady,false);assert.deepEqual(await listChatThreads(missing.env,SALES),{threads:[],storageReady:false});
 await assert.rejects(missing.send(),error=>error.status===503&&error.code==='CHAT_STORAGE_UNAVAILABLE');
 const f=fixture(t),result=await f.send();delete f.env.AI;
 const meta=await chatMeta(f.env,SALES);assert.equal(meta.canRead,true);assert.equal(meta.storageReady,true);assert.equal(meta.canSend,false);
 assert.equal((await getChatThread(f.env,SALES,result.threadId)).messages[1].content,result.message.content);
 await assert.rejects(f.send(),error=>error.code==='CHAT_UNAVAILABLE');
});

test('histories and receipts are owner-private, including administrators and changed roles',async t=>{
 const f=fixture(t),request=input(),result=await f.send(request);
 for(const viewer of [OTHER,{...OTHER,role:'admin'},{...SALES,role:'admin'}]){
  assert.deepEqual((await listChatThreads(f.env,viewer)).threads,[]);
  assert.equal(await getChatThread(f.env,viewer,result.threadId),null);
  assert.equal(await getChatReceipt(f.env,viewer,request.requestId),null);
  await assert.rejects(f.send(input({threadId:result.threadId}),viewer),error=>error.status===404);
 }
 assert.equal(f.calls.length,1);
});

test('client-supplied history, models, actors, unsupported modes and oversized messages are rejected',async t=>{
 const f=fixture(t);
 for(const extra of [{history:[]},{model:'injected'},{actorId:'admin'},{threadId:'bad'},{requestId:'bad'},{message:'x'.repeat(4001)},{mode:'send_email'},{tone:'invented'}])await assert.rejects(f.send(input(extra)),error=>error.status===400);
 assert.equal(f.queries.length,0);assert.equal(f.calls.length,0);
});

test('multi-turn chat uses bounded server-authored history and email/follow-up remain draft-only',async t=>{
 const f=fixture(t),first=await f.send(input({message:'My draft is too long.',mode:'email',tone:'friendly'}));
 assert.equal(first.status,'completed');assert.equal(first.message.emailDraft.subject,'Draft follow-up');
 const second=await f.send(input({threadId:first.threadId,message:'Rewrite the previous draft more concisely.',mode:'rewrite',tone:'concise'}));
 assert.equal(second.status,'completed');assert.equal(f.prompts[1].history.length,1);assert.equal(f.prompts[1].history[0].emailDraft.subject,'Draft follow-up');
 assert.equal(f.prompts[1].request.tone,'concise');assert.equal(f.calls[0].options.stream,false);assert.equal(f.calls[0].options.response_format.type,'json_schema');
 const follow=await f.send(input({threadId:first.threadId,mode:'follow_up'}));assert.ok(follow.message.emailDraft);
 assert.ok(f.queries.every(({query})=>!/(?:FROM|INTO|UPDATE)\s+(?:users|orders|parts_requests|tickets|contact_messages)\b/i.test(query)));
 const read=await getChatThread(f.env,SALES,first.threadId);assert.equal(read.messages.length,6);assert.equal(read.thread.turnCount,3);assert.equal(read.canSend,true);
});

test('credentials are redacted before persistence and inference; session credentials are never serialized',async t=>{
 const f=fixture(t),secret='DO_NOT_KEEP_SECRET';
 const actor={...SHARED,cookie:'PRIVATE_SESSION_COOKIE',authorization:'PRIVATE_AUTHORIZATION'};
 const result=await f.send(input({message:'Draft a note. password='+secret+' api_key=PRIVATE_API_KEY Bearer PRIVATE_BEARER email owner@example.invalid'}),actor);
 const rows=f.sql.prepare('SELECT * FROM portal_chat_turns').all(),threads=f.sql.prepare('SELECT * FROM portal_chat_threads').all();
 assert.doesNotMatch(JSON.stringify([rows,threads,f.prompts,result]),/DO_NOT_KEEP_SECRET|PRIVATE_API_KEY|PRIVATE_BEARER|PRIVATE_SESSION_COOKIE|PRIVATE_AUTHORIZATION|owner@example.invalid/);
 assert.match(rows[0].message,/credential redacted/);
});

test('request IDs are immutable and duplicate receipts never reserve budget or call the model again',async t=>{
 const f=fixture(t),request=input(),first=await f.send(request),second=await f.send(request);
 assert.deepEqual(second,first);assert.equal(f.calls.length,1);assert.equal(f.count('portal_chat_threads'),1);assert.equal(f.count('portal_chat_turns'),1);
 assert.equal(f.sql.prepare('SELECT sum(attempts) AS n FROM ai_daily_usage').get().n,1);
 await assert.rejects(f.send({...request,message:'Changed details.'}),error=>error.status===409&&error.code==='CHAT_REQUEST_CONFLICT');
 assert.deepEqual(await getChatReceipt(f.env,SALES,request.requestId),first);
});

test('claim and completion acknowledgements can be lost without duplicate model calls or false failure',async t=>{
 for(const stage of ['loseClaimAck','loseCompletionAck']){
  const f=fixture(t),request=input();f.state[stage]=true;
  const first=await f.send(request);assert.equal(first.status,'completed');assert.equal((await f.send(request)).status,'completed');
  assert.equal(f.calls.length,1);assert.equal(f.count('portal_chat_threads'),1);assert.equal(f.count('portal_chat_turns'),1);
 }
});

test('concurrent duplicates observe the same pending receipt; another pending turn is refused',async t=>{
 const f=fixture(t),first=await f.send();let release,started;
 const began=new Promise(resolve=>{started=resolve;});
 f.state.model=()=>{started();return new Promise(resolve=>{release=resolve;});};
 const request=input({threadId:first.threadId}),pending=f.send(request);await began;
 try{
  assert.equal((await f.send(request)).status,'pending');assert.equal((await getChatReceipt(f.env,SALES,request.requestId)).status,'pending');
  await assert.rejects(f.send(input({threadId:first.threadId})),error=>error.status===409&&error.code==='CHAT_THREAD_BUSY');
  assert.equal(f.calls.length,2);assert.equal(f.sql.prepare("SELECT count(*) AS n FROM portal_chat_turns WHERE status='pending'").get().n,1);
  assert.equal((await getChatThread(f.env,SALES,first.threadId)).canSend,false);
 }finally{release({response:{reply:'The one accepted concurrent reply.'}});}
 assert.equal((await pending).status,'completed');
});

test('chat shares the existing atomic daily cap and failed requests are not automatically retried',async t=>{
 const f=fixture(t);f.env.AI_DAILY_BUDGET='1';await reserveBudget(f.env);
 const request=input(),limited=await f.send(request);assert.equal(limited.status,'failed');assert.match(limited.error,/daily assistant limit/);assert.equal(f.calls.length,0);
 f.env.AI_DAILY_BUDGET='2';assert.equal((await f.send(request)).status,'failed');assert.equal(f.calls.length,0);
 assert.equal((await f.send(input({threadId:limited.threadId}))).status,'completed');assert.equal(f.calls.length,1);
 assert.equal(f.sql.prepare('SELECT sum(attempts) AS n FROM ai_daily_usage').get().n,2);
});

test('current sessions are required for every actor, before inference and again before saving',async t=>{
 for(const actor of [SALES,SHARED]){
  const initial=fixture(t);await assert.rejects(sendChatMessage(initial.env,actor,input()),error=>error.code==='CHAT_SESSION_CHANGED');assert.equal(initial.count('portal_chat_turns'),0);
  for(const revokeAt of [2,3]){
   const f=fixture(t);let checks=0;
   const result=await f.send(input(),actor,{verifySession:async()=>++checks===revokeAt?null:actor});
   assert.equal(result.status,'failed');assert.match(result.error,/sign-in or account permissions changed/);assert.equal(f.calls.length,revokeAt===2?0:1);
   assert.equal(f.sql.prepare('SELECT result_json FROM portal_chat_turns').get().result_json,null);
   assert.equal(f.count('ai_daily_usage'),revokeAt===2?0:1);
  }
 }
});

test('session role changes and required security setup cannot reuse current chat access',async t=>{
 const f=fixture(t);
 for(const current of [{...SALES,role:'admin'},{...SALES,id:'someone-else'},{...SALES,is_active:false},{...SALES,mustChangePassword:true},{...SALES,mustEnrolTotp:true}])await assert.rejects(f.send(input(),SALES,{verifySession:async()=>current}),error=>error.code==='CHAT_SESSION_CHANGED');
 assert.equal(f.count('portal_chat_turns'),0);assert.equal(f.calls.length,0);
});

test('timeouts are terminal and late model results cannot be persisted',async t=>{
 const f=fixture(t);let release;f.state.model=()=>new Promise(resolve=>{release=resolve;});
 const request=input(),result=await f.send(request,SALES,{inferenceTimeoutMs:5});assert.equal(result.status,'failed');assert.match(result.error,/response limit/);
 release({response:{reply:'LATE_UNACCEPTED_RESULT'}});await Promise.resolve();
 assert.equal((await f.send(request)).status,'failed');assert.equal(f.calls.length,1);assert.equal(f.sql.prepare('SELECT result_json FROM portal_chat_turns').get().result_json,null);
});

test('provider failures and invalid structured output expose only safe terminal errors',async t=>{
 const variants=[()=>{throw Error('PRIVATE_PROVIDER_MESSAGE secret=PRIVATE_KEY');},()=>({response:'not JSON'}),()=>({response:{reply:'fine',tools:['send']}}),()=>({response:{reply:'x'.repeat(6001)}}),()=>({response:{reply:'Missing email draft'}})];
 for(const model of variants){const f=fixture(t);f.state.model=model;const result=await f.send(input({mode:'email'}));assert.equal(result.status,'failed');assert.doesNotMatch(JSON.stringify(result),/PRIVATE_PROVIDER_MESSAGE|PRIVATE_KEY|tools/);assert.equal(f.sql.prepare('SELECT result_json FROM portal_chat_turns').get().result_json,null);}
});

test('unpublished, draft and other-audience knowledge never enters staff prompts',async t=>{
 const f=fixture(t);f.article(articleValues({content:'PERMITTED_PUBLIC_MARKER solenoidmatrix'}));
 f.article(articleValues({content:'PRIVATE_DRAFT_MARKER solenoidmatrix'}),{status:'draft'});
 f.article(articleValues({content:'WITHDRAWN_MARKER solenoidmatrix'}),{status:'unpublished'});
 f.article(articleValues({content:'FINANCE_ONLY_MARKER solenoidmatrix',audience:['finance_team']}));
 const result=await f.send(input({message:'Explain solenoidmatrix.'}));assert.equal(result.status,'completed');assert.match(JSON.stringify(f.prompts),/PERMITTED_PUBLIC_MARKER/);assert.doesNotMatch(JSON.stringify(f.prompts),/PRIVATE_DRAFT_MARKER|WITHDRAWN_MARKER|FINANCE_ONLY_MARKER|publicationGuard|publishedJson/);
 assert.ok(result.message.sources.every(source=>source.id&&source.version.length===64));
});

test('guidance withdrawal during inference or immediately before the write rejects the reply',async t=>{
 for(const when of ['model','commit']){
  const f=fixture(t),id=f.article(),withdraw=()=>f.sql.prepare("UPDATE ops_knowledge_articles SET status='unpublished' WHERE id=?").run(id);
  if(when==='model')f.state.model=()=>{withdraw();return {response:{reply:'WITHDRAWN_UNACCEPTED_REPLY'}};};else f.state.beforeComplete=withdraw;
  const result=await f.send(input({message:'Explain solenoidmatrix.'}));assert.equal(result.status,'failed');assert.match(result.error,/guidance/);assert.equal(f.sql.prepare('SELECT result_json FROM portal_chat_turns').get().result_json,null);
 }
});

test('revoked knowledge hides original and derived replies and is excluded from subsequent history',async t=>{
 const f=fixture(t),id=f.article();f.state.model=()=>({response:{reply:'DERIVED_PRIVATE_GUIDANCE_MARKER',emailDraft:{subject:'Guidance draft',body:'DERIVED_PRIVATE_GUIDANCE_MARKER'}}});
 const first=await f.send(input({message:'Explain solenoidmatrix.'})),second=await f.send(input({threadId:first.threadId,message:'Rewrite the previous answer.'}));
 assert.equal(first.status,'completed');assert.equal(second.status,'completed');assert.ok(second.message.sources.some(source=>source.id===id));
 assert.ok(!f.prompts[1].knowledge.some(source=>source.id===id),'the second reply inherits this dependency through history');
 f.sql.prepare("UPDATE ops_knowledge_articles SET status='unpublished' WHERE id=?").run(id);
 const saved=await getChatThread(f.env,SALES,first.threadId);assert.equal(saved.messages.filter(message=>message.role==='assistant'&&message.status==='unavailable').length,2);assert.doesNotMatch(JSON.stringify(saved),/DERIVED_PRIVATE_GUIDANCE_MARKER/);
 assert.equal((await getChatReceipt(f.env,SALES,second.requestId)).status,'failed');
 f.state.model=()=>({response:{reply:'A fresh answer with current guidance.'}});
 assert.equal((await f.send(input({threadId:first.threadId,message:'Prepare a new note.'}))).status,'completed');assert.doesNotMatch(JSON.stringify(f.prompts[2]),/DERIVED_PRIVATE_GUIDANCE_MARKER|CURRENT_GUIDANCE_MARKER/);
});

test('published version and audience changes also suppress saved receipts',async t=>{
 for(const change of [{content:'REVISED_GUIDANCE solenoidmatrix'},{audience:['finance_team']}]){
  const f=fixture(t),id=f.article(),reply=await f.send(input({message:'Explain solenoidmatrix.'}));assert.equal(reply.status,'completed');
  f.sql.prepare('UPDATE ops_knowledge_articles SET published_json=? WHERE id=?').run(JSON.stringify(articleValues(change)),id);
  const recovered=await getChatReceipt(f.env,SALES,reply.requestId);assert.equal(recovered.status,'failed');assert.equal(recovered.message,undefined);
 }
});

test('built-in published guidance remains available when managed knowledge has not been migrated',async t=>{
 const f=fixture(t,{knowledge:false}),reply=await f.send(input({message:'Help with fitment verification.'}));assert.equal(reply.status,'completed');assert.equal(f.prompts[0].knowledgeStorageReady,false);assert.ok(reply.message.sources.every(source=>source.id.startsWith('builtin-')));
});

test('expired pending turns release the thread without ever retrying the old request',async t=>{
 const f=fixture(t),first=await f.send(),request=input({threadId:first.threadId});let release,started;const began=new Promise(resolve=>{started=resolve;});
 f.state.model=()=>{started();return new Promise(resolve=>{release=resolve;});};const running=f.send(request);await began;
 f.sql.prepare("UPDATE portal_chat_turns SET expires_at='2000-01-01T00:00:00.000Z' WHERE request_id=?").run(request.requestId);
 assert.equal((await getChatReceipt(f.env,SALES,request.requestId)).status,'failed');assert.equal((await getChatThread(f.env,SALES,first.threadId)).canSend,true);
 release({response:{reply:'EXPIRED_RESULT'}});assert.equal((await running).status,'failed');assert.equal(f.sql.prepare('SELECT result_json FROM portal_chat_turns WHERE request_id=?').get(request.requestId).result_json,null);
 f.state.model=null;assert.equal((await f.send(input({threadId:first.threadId}))).status,'completed');const before=f.calls.length;assert.equal((await f.send(request)).status,'failed');assert.equal(f.calls.length,before);
});

test('thread and turn caps prevent unbounded storage and model work',async t=>{
 const f=fixture(t),first=await f.send(),row=f.sql.prepare('SELECT * FROM portal_chat_turns').get();
 const insert=f.sql.prepare("INSERT INTO portal_chat_turns(request_id,thread_id,payload_hash,claim_token,message,mode,tone,status,created_at,expires_at) VALUES(?,?,?,?,?,'chat','professional','failed',?,?)");
 for(let i=1;i<20;i++)insert.run(crypto.randomUUID(),first.threadId,row.payload_hash,crypto.randomUUID(),'Bounded fixture',row.created_at,row.expires_at);
 assert.equal((await getChatThread(f.env,SALES,first.threadId)).canSend,false);await assert.rejects(f.send(input({threadId:first.threadId})),error=>error.code==='CHAT_THREAD_BUSY');
 const thread=f.sql.prepare('SELECT * FROM portal_chat_threads').get(),add=f.sql.prepare('INSERT INTO portal_chat_threads(id,owner_id,owner_role,authentication_mode,title,created_at,updated_at) VALUES(?,?,?,?,?,?,?)');
 for(let i=1;i<50;i++)add.run(crypto.randomUUID(),thread.owner_id,thread.owner_role,thread.authentication_mode,'Bounded fixture',thread.created_at,thread.updated_at);
 await assert.rejects(f.send(),error=>error.code==='CHAT_THREAD_LIMIT');assert.equal(f.calls.length,1);assert.equal(f.count('portal_chat_threads'),50);
});

test('additive migration is repeatable and a failed turn insert rolls back its new thread',async t=>{
 const f=fixture(t);await f.send();f.sql.exec(readFileSync(new URL('../chat-schema.sql',import.meta.url),'utf8'));assert.equal(f.count('portal_chat_threads'),1);assert.equal(f.count('portal_chat_turns'),1);
 f.state.failTurn=true;const request=input();await assert.rejects(f.send(request),error=>error.code==='CHAT_STORAGE_ERROR');assert.equal(f.count('portal_chat_threads'),1);assert.equal(f.count('portal_chat_turns'),1);assert.equal(await getChatReceipt(f.env,SALES,request.requestId),null);assert.equal(f.calls.length,1);
});
