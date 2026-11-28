import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { AUTH_RPC, encodeAuthPayload } from '../src/staging-auth.js';
import { reserveBudget } from '../src/ai.js';

const workerUrl=new URL('../src/worker.js',import.meta.url);
const source=readFileSync(workerUrl,'utf8')
 .replace(/import\s*\{\s*UI_HTML\s*\}\s*from\s*['"]\.\/ui\.js['"];?/,'const UI_HTML="<title>Chat route fixture</title>";')
 .replace(/from\s*(['"])\.\/([^'"]+)\1/g,(_,quote,file)=>'from '+JSON.stringify(new URL(file,workerUrl).href))
 .replace(/import\((['"])\.\/([^'"]+)\1\)/g,(_,quote,file)=>'import('+JSON.stringify(new URL(file,workerUrl).href)+')');
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const ORIGIN='https://portal.example',TOKEN='b'.repeat(64);
const USER={id:'route-sales',name:'Synthetic Staff',email:'route@example.invalid',role:'sales',is_active:1};
const payload=(extra={})=>({requestId:crypto.randomUUID(),message:'Prepare a factual internal note.',mode:'chat',tone:'professional',...extra});

function fixture(t,user=USER){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());sql.exec('PRAGMA foreign_keys=ON');
 for(const file of ['schema.sql','ai-schema.sql','chat-schema.sql','knowledge-schema.sql'])sql.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 let session={user,mustChangePassword:false,mustEnrolTotp:false},model=null,modelCalls=0,authCalls=0;
 const db={prepare(query){function bound(params=[]){function run(){const result=sql.prepare(query).run(...params);return {meta:{changes:result.changes}};}return {bind:(...next)=>bound(next),async first(){return sql.prepare(query).get(...params)||null;},async all(){return {results:sql.prepare(query).all(...params)};},async run(){return run();},_run:run};}return bound();},async batch(statements){sql.exec('BEGIN IMMEDIATE');try{const result=statements.map(statement=>statement._run());sql.exec('COMMIT');return result;}catch(error){sql.exec('ROLLBACK');throw error;}}};
 const env={OPS:db,READ:{prepare(){throw Error('Chat must not access source records.');}},AI:{async run(){modelCalls++;return model?model():{response:{reply:'A factual route-tested reply.'}};}},STAGING:{async fetch(request){
  authCalls++;assert.equal(new URL(request.url).pathname.split('/').at(-1),AUTH_RPC.session);
  return new Response(JSON.stringify(encodeAuthPayload({result:session,error:undefined,context:{}}).t),{headers:{'content-type':'application/json','x-tss-serialized':'true'}});
 }}};
 async function call(path,{method='GET',body,origin=ORIGIN,csrf=true,contentType='application/json'}={}){
  const headers=new Headers({'cookie':`auapw_admin=synthetic-session; __Host-auapw_ops_csrf=${TOKEN}`});
  if(!['GET','HEAD'].includes(method)){if(origin!==null)headers.set('origin',origin);if(csrf)headers.set('x-csrf-token',TOKEN);headers.set('content-type',contentType);}
  const response=await worker.fetch(new Request(ORIGIN+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)}),env,{});return {response,data:await response.json()};
 }
 return {sql,env,call,setSession(value){session={...session,...value};},setModel(value){model=value;},get modelCalls(){return modelCalls;},get authCalls(){return authCalls;}};
}

test('actual chat routes require authentication and completed security setup',async t=>{
 for(const session of [{user:null},{user:{...USER,role:'customer'}},{user:USER,mustChangePassword:true},{user:USER,mustEnrolTotp:true}]){
  const f=fixture(t);f.setSession(session);
  for(const path of ['/api/chat/threads','/api/chat/threads/'+crypto.randomUUID(),'/api/chat/requests/'+crypto.randomUUID()])assert.ok([401,403].includes((await f.call(path)).response.status));
  assert.ok([401,403].includes((await f.call('/api/chat/messages',{method:'POST',body:payload()})).response.status));assert.equal(f.modelCalls,0);
 }
});

test('message routes apply origin, CSRF, JSON and body bounds before any chat write',async t=>{
 const f=fixture(t),body=payload();
 for(const options of [{origin:null},{origin:'https://foreign.example'},{csrf:false}])assert.equal((await f.call('/api/chat/messages',{method:'POST',body,...options})).response.status,403);
 assert.equal((await f.call('/api/chat/messages',{method:'POST',body,contentType:'text/plain'})).response.status,415);
 assert.equal((await f.call('/api/chat/messages',{method:'POST',body:payload({message:'x'.repeat(66000)})})).response.status,413);
 assert.equal((await f.call('/api/chat/messages',{method:'POST',body:payload({history:[]})})).response.status,400);
 assert.equal((await f.call('/api/chat/messages')).response.status,405);
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM portal_chat_turns').get().n,0);assert.equal(f.modelCalls,0);
});

test('staff routes return the exact metadata, completed message, thread and duplicate receipt contract',async t=>{
 for(const role of ['sales','staff','manager','admin']){
  const f=fixture(t,{...USER,id:'route-'+role,role}),request=payload();
  const meta=await f.call('/api/meta');assert.equal(meta.response.status,200);assert.equal(meta.data.chat.canSend,true);assert.equal(meta.data.chat.limits.turnsPerThread,20);
  const saved=await f.call('/api/chat/messages',{method:'POST',body:request});assert.equal(saved.response.status,200);assert.equal(saved.data.status,'completed');assert.equal(saved.data.message.role,'assistant');assert.equal(saved.data.message.status,'completed');assert.ok(Array.isArray(saved.data.message.sources));assert.equal(saved.data.requestId,request.requestId);
  const list=await f.call('/api/chat/threads');assert.equal(list.data.storageReady,true);assert.equal(list.data.threads[0].canSend,true);assert.equal(list.data.threads[0].pendingRequestId,null);
  const thread=await f.call('/api/chat/threads/'+saved.data.threadId);assert.equal(thread.data.thread.id,saved.data.threadId);assert.equal(thread.data.canSend,true);assert.equal(thread.data.messages.length,2);
  assert.deepEqual((await f.call('/api/chat/requests/'+request.requestId)).data,saved.data);
  assert.deepEqual((await f.call('/api/chat/messages',{method:'POST',body:request})).data,saved.data);assert.equal(f.modelCalls,1);assert.ok(f.authCalls>=8);
  f.setSession({user:{...USER,id:'another-owner',role:'admin'}});
  assert.equal((await f.call('/api/chat/threads/'+saved.data.threadId)).response.status,404);assert.equal((await f.call('/api/chat/requests/'+request.requestId)).response.status,404);
 }
});

test('a concurrent duplicate POST returns202 pending and failed inference returns an honest200 failed receipt',async t=>{
 const f=fixture(t);let release,started;const began=new Promise(resolve=>{started=resolve;});
 f.setModel(()=>{started();return new Promise(resolve=>{release=resolve;});});const request=payload(),first=f.call('/api/chat/messages',{method:'POST',body:request});await began;
 try{const pending=await f.call('/api/chat/messages',{method:'POST',body:request});assert.equal(pending.response.status,202);assert.equal(pending.data.status,'pending');assert.equal((await f.call('/api/chat/requests/'+request.requestId)).data.status,'pending');assert.equal(f.modelCalls,1);}finally{release({response:{reply:'The single accepted reply.'}});}
 assert.equal((await first).data.status,'completed');
 f.setModel(()=>{throw Error('PRIVATE_MODEL_ERROR_TOKEN');});const failed=await f.call('/api/chat/messages',{method:'POST',body:payload()});assert.equal(failed.response.status,200);assert.equal(failed.data.status,'failed');assert.equal(typeof failed.data.error,'string');assert.doesNotMatch(JSON.stringify(failed.data),/PRIVATE_MODEL_ERROR_TOKEN/);assert.equal(failed.data.message,undefined);
});

test('the deployed route uses the shared daily budget instead of creating a separate chat allowance',async t=>{
 const f=fixture(t);f.env.AI_DAILY_BUDGET='1';await reserveBudget(f.env);
 const request=payload(),failed=await f.call('/api/chat/messages',{method:'POST',body:request});assert.equal(failed.response.status,200);assert.equal(failed.data.status,'failed');assert.match(failed.data.error,/shared daily assistant limit/);assert.equal(f.modelCalls,0);
 assert.equal(f.sql.prepare('SELECT sum(attempts) AS n FROM ai_daily_usage').get().n,1);assert.equal((await f.call('/api/chat/requests/'+request.requestId)).data.status,'failed');
});

test('session loss during inference discards the answer and protected follow-up reads are denied',async t=>{
 const f=fixture(t);f.setModel(()=>{f.setSession({user:null});return {response:{reply:'PRIVATE_DISCARDED_REPLY'}};});
 const saved=await f.call('/api/chat/messages',{method:'POST',body:payload()});assert.equal(saved.response.status,200);assert.equal(saved.data.status,'failed');assert.doesNotMatch(JSON.stringify(saved.data),/PRIVATE_DISCARDED_REPLY/);
 assert.equal(f.sql.prepare('SELECT result_json FROM portal_chat_turns').get().result_json,null);assert.equal((await f.call('/api/chat/threads/'+saved.data.threadId)).response.status,401);
});

test('private lookup rejects unsigned, foreign-origin and malformed requests before source access',async t=>{
 const f=fixture(t),body={module:'orders',query:'ORDER-100'};
 assert.equal((await f.call('/api/chat/record-lookup')).response.status,405);
 for(const options of [{origin:null},{origin:'https://foreign.example'},{csrf:false}])assert.equal((await f.call('/api/chat/record-lookup',{method:'POST',body,...options})).response.status,403);
 for(const invalid of [{module:'users',query:'xxy'},{module:'orders',query:' '},{...body,scope:'all'},{...body,query:'x'.repeat(161)}])assert.equal((await f.call('/api/chat/record-lookup',{method:'POST',body:invalid})).response.status,400);
 f.setSession({user:null});assert.equal((await f.call('/api/chat/record-lookup',{method:'POST',body})).response.status,401);
 assert.equal(f.modelCalls,0);
});
