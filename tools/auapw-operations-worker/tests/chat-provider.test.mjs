import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { chatProviders,chatDefaultProvider,runChatProvider } from '../src/chat-providers.js';
import { chatMeta,sendChatMessage,getChatThread,getChatReceipt,listChatThreads } from '../src/chat.js';
import { SOURCE_COLUMNS } from '../src/schema.js';
import { getKnowledgeArticle } from '../src/knowledge.js';

const SALES={id:'qa-sales',role:'sales',name:'Synthetic Sales',email:'sales@example.invalid',is_active:1},STAFF={...SALES,id:'qa-staff',role:'staff',email:'staff@example.invalid'};
const KEY='synthetic-key-for-tests-only';
const external={OPENAI_API_KEY:KEY,OPENAI_CHAT_MODEL:'synthetic-model',ANTHROPIC_API_KEY:KEY,ANTHROPIC_CHAT_MODEL:'synthetic-model'};
const request=(extra={})=>({requestId:crypto.randomUUID(),message:'Explain the status and next steps.',mode:'chat',tone:'professional',...extra});
const openai=(reply='Synthetic verified reply.')=>({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({reply})}}]});
const claude=(reply='Synthetic verified reply.')=>({role:'assistant',type:'message',stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify({reply})}]});
const response=value=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}});
const args={system:'Return JSON only.',context:{request:{message:'Synthetic test'}},mode:'chat'};

function fixture(t){
 const sql=new DatabaseSync(':memory:'),read=new DatabaseSync(':memory:');t.after(()=>{sql.close();read.close();});
 sql.exec('PRAGMA foreign_keys=ON');
 for(const file of ['schema.sql','ai-schema.sql','knowledge-schema.sql','chat-schema.sql','collaboration-schema.sql'])sql.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
 sql.exec('CREATE TABLE ops_manual_records(id TEXT PRIMARY KEY,module TEXT,record_json TEXT)');
 for(const table of ['parts_requests','orders'])read.exec('CREATE TABLE '+table+' ('+SOURCE_COLUMNS[table].map(column=>'"'+column.key+'" '+column.sqlType).join(',')+')');
 const queries=[],prompts=[],state={model:null,beforeComplete:null,beforeClaim:null};
 function db(database,label){return {prepare(query){function bound(params=[]){function run(){queries.push({label,query,params});assert.ok(params.length<=100);if(/^UPDATE portal_chat_turns SET status='completed'/.test(query)&&state.beforeComplete){const fn=state.beforeComplete;state.beforeComplete=null;fn();}const result=database.prepare(query).run(...params);return {meta:{changes:result.changes}};}return {bind:(...values)=>bound(values),async first(){queries.push({label,query,params});return database.prepare(query).get(...params)||null;},async all(){queries.push({label,query,params});assert.ok(params.length<=100);return {results:database.prepare(query).all(...params)};},async run(){return run();},_run:run};}return bound();},async batch(statements){if(state.beforeClaim){const fn=state.beforeClaim;state.beforeClaim=null;fn();}database.exec('BEGIN');try{const result=statements.map(s=>s._run());database.exec('COMMIT');return result;}catch(error){database.exec('ROLLBACK');throw error;}}};}
 const env={OPS:db(sql,'OPS'),READ:db(read,'READ'),AI:{async run(model,options){const context=JSON.parse(options.messages[1].content);prompts.push(context);return state.model?state.model(context):{response:{reply:'Synthetic record-aware result.'}};}}};
 function source(module,id,owner=SALES.id,extra={}){const table=module==='leads'?'parts_requests':'orders',record={id,status:module==='leads'?'new':'processing',created_at:'2026-11-28T10:00:00.000Z',updated_at:'2026-11-28T10:00:00.000Z',...(module==='leads'?{name:'PRIVATE_CUSTOMER_NAME',email:'private@example.invalid',phone:'+15551234567',part_description:'Synthetic gearbox'}:{customer_name:'PRIVATE_CUSTOMER_NAME',email:'private@example.invalid',phone:'+15551234567',payment_status:'paid',total_cents:25000,currency:'USD'}),...extra};const keys=Object.keys(record);read.prepare('INSERT INTO '+table+' ('+keys.map(k=>'"'+k+'"').join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').run(...keys.map(k=>record[k]));sql.prepare("INSERT INTO record_state(module,record_id,status,assigned_to) VALUES(?,?,'unreviewed',?)").run(module,id,owner);return record;}
 function manual(module,id,owner=SALES.id){const record={id,origin:'manual',status:'new',payment_status:'unpaid',customer_name:'PRIVATE_CUSTOMER_NAME',email:'private@example.invalid',total_cents:50000,currency:'USD',part_description:'Synthetic manual part',created_at:'2026-11-28T10:00:00.000Z'};sql.prepare('INSERT INTO ops_manual_records VALUES(?,?,?)').run(id,module,JSON.stringify(record));sql.prepare("INSERT INTO record_state(module,record_id,status,assigned_to) VALUES(?,?,'unreviewed',?)").run(module,id,owner);}
 function handoff(module,id,user=STAFF){sql.prepare("INSERT INTO ops_department_members(user_id,department,updated_by,updated_at) VALUES(?,'buying','qa','2026-11-28')").run(user.id);sql.prepare("INSERT INTO ops_deal_handoffs(id,module,record_id,department,assigned_to,revision,last_request_id,created_by,created_at,updated_at) VALUES(?,?,?,'buying',?,1,'qa','qa','2026-11-28','2026-11-28')").run(crypto.randomUUID(),module,id,user.id);}
 const send=(value=request(),user=SALES,options={})=>sendChatMessage(env,user,value,{verifySession:async()=>user,...options});
 return {sql,read,env,queries,prompts,state,source,manual,handoff,send};
}

test('provider readiness requires server credentials and explicit models, without exposing either',()=>{
 const missing=chatProviders({OPENAI_API_KEY:KEY});assert.equal(missing.find(p=>p.id==='openai').available,false);
 const providers=chatProviders(external);assert.deepEqual(providers.map(p=>[p.id,p.available]),[['built_in',false],['openai',true],['anthropic',true]]);assert.doesNotMatch(JSON.stringify(providers),new RegExp(KEY+'|synthetic-model'));
 assert.equal(chatDefaultProvider(external),'openai');assert.equal(chatDefaultProvider({...external,AI:{run(){}}}),'built_in');assert.equal(chatDefaultProvider({...external,CHAT_DEFAULT_PROVIDER:'anthropic'}),'anthropic');assert.equal(chatDefaultProvider({...external,CHAT_DEFAULT_PROVIDER:'https://private.invalid'}),'openai');
 for(const env of [{...external,OPENAI_CHAT_MODEL:'https://host.invalid?secret=x'},{...external,OPENAI_API_KEY:'bad\nheader'}])assert.equal(chatProviders(env).find(p=>p.id==='openai').available,false);
});

test('OpenAI uses a fixed origin, explicit model, bounded stateless JSON request, and no unsupported temperature',async()=>{
 const calls=[],result=await runChatProvider(external,'openai',args,{fetcher:async(url,options)=>{calls.push({url,options});return response(openai());}});assert.equal(result.reply,'Synthetic verified reply.');assert.equal(calls.length,1);
 const {url,options}=calls[0],body=JSON.parse(options.body);assert.equal(url,'https://api.openai.com/v1/chat/completions');assert.equal(options.headers.Authorization,'Bearer '+KEY);assert.equal(options.redirect,'error');assert.ok(options.signal instanceof AbortSignal);assert.equal(body.model,'synthetic-model');assert.equal(body.max_completion_tokens,2200);assert.equal(body.store,false);assert.equal(body.stream,false);assert.equal(body.response_format.type,'json_schema');assert.equal(Object.hasOwn(body,'temperature'),false);assert.equal(Object.hasOwn(body,'tools'),false);
});

test('Claude uses the Messages API and discards internal thinking blocks',async()=>{
 const calls=[],result=await runChatProvider(external,'anthropic',args,{fetcher:async(url,options)=>{calls.push({url,options});const data=claude();data.content.unshift({type:'thinking',thinking:'DO_NOT_RETURN_REASONING'});return response(data);}});
 assert.equal(result.reply,'Synthetic verified reply.');assert.doesNotMatch(JSON.stringify(result),/DO_NOT_RETURN_REASONING/);assert.equal(calls[0].url,'https://api.anthropic.com/v1/messages');const options=calls[0].options,body=JSON.parse(options.body);assert.equal(options.headers['x-api-key'],KEY);assert.equal(options.headers['anthropic-version'],'2023-06-01');assert.equal(body.max_tokens,2200);assert.equal(body.system,args.system);assert.equal(body.output_config.format.type,'json_schema');assert.equal(Object.hasOwn(body,'temperature'),false);assert.equal(Object.hasOwn(body,'tools'),false);
});

test('external timeout aborts once, without fallback or an automatic paid retry',async()=>{
 let calls=0,signal;await assert.rejects(runChatProvider(external,'openai',args,{timeoutMs:5,fetcher:async(_url,options)=>{calls++;signal=options.signal;return new Promise(()=>{});}}),error=>error.code==='CHAT_TIMEOUT');assert.equal(calls,1);assert.equal(signal.aborted,true);
});

test('truncated, tool, refused, malformed and oversized responses are rejected without provider error details',async()=>{
 const cases=[new Response('PRIVATE_PROVIDER_SECRET',{status:401}),response({choices:[{finish_reason:'length',message:{role:'assistant',content:'{}'}}]}),response({choices:[{finish_reason:'stop',message:{role:'assistant',content:'{}',tool_calls:[]}}]}),response({choices:[{finish_reason:'stop',message:{role:'assistant',content:'{}',refusal:'No'}}]}),response({choices:[{finish_reason:'stop',message:{role:'assistant',content:'not json'}}]}),new Response('x'.repeat(128001))];
 for(const value of cases)await assert.rejects(runChatProvider(external,'openai',args,{fetcher:async()=>value}),error=>['CHAT_UNAVAILABLE','CHAT_INVALID_OUTPUT'].includes(error.code)&&!String(error).includes('PRIVATE_PROVIDER_SECRET'));
 await assert.rejects(runChatProvider(external,'anthropic',args,{fetcher:async()=>response({...claude(),content:[{type:'tool_use',name:'send_email'}]})}),error=>error.code==='CHAT_INVALID_OUTPUT');
});

test('configured external providers work without built-in inference and share immutable receipts and budget',async t=>{
 const f=fixture(t);delete f.env.AI;Object.assign(f.env,external);let calls=0;const fetcher=async()=>{calls++;return response(openai());},meta=await chatMeta(f.env,SALES);assert.equal(meta.modelReady,true);assert.equal(meta.canSend,true);
 const input=request({provider:'openai'}),first=await f.send(input,SALES,{fetcher}),duplicate=await f.send(input,SALES,{fetcher});assert.deepEqual(duplicate,first);assert.equal(first.provider,'openai');assert.equal(first.context,null);assert.equal(calls,1);assert.equal(f.sql.prepare('SELECT sum(attempts) AS n FROM ai_daily_usage').get().n,1);
 assert.equal((await getChatThread(f.env,SALES,first.threadId)).thread.provider,'openai');await assert.rejects(f.send(request({threadId:first.threadId,provider:'anthropic'}),SALES,{fetcher}),e=>e.code==='CHAT_THREAD_CONFIGURATION_CONFLICT');
 const second=await f.send(request({threadId:first.threadId}),SALES,{fetcher});assert.equal(second.provider,'openai');assert.equal(calls,2);
});

test('record-linked requests reject caller-supplied model, credentials, history, and context facts',async t=>{
 const f=fixture(t);for(const extra of [{provider:'custom'},{apiKey:KEY},{model:'gpt-injected'},{context:{module:'users',recordId:'private'}},{context:{module:'leads',recordId:'one',status:'paid'}},{context:{module:'orders',recordId:'x\u0000y'}}])await assert.rejects(f.send(request(extra)),e=>e.status===400);assert.equal(f.prompts.length,0);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM portal_chat_threads').get().n,0);
});

test('own source record snapshots contain status/part facts and redact contact credentials before inference',async t=>{
 const f=fixture(t);f.source('leads','lead-one',SALES.id,{part_description:'Gearbox contact private@example.invalid password=PRIVATE_PASSWORD +15551234567'});
 const input=request({context:{module:'leads',recordId:'lead-one'}}),result=await f.send(input);assert.equal(result.status,'completed');assert.deepEqual(result.context,input.context);assert.equal(result.provider,'built_in');const snapshot=f.prompts[0].record;assert.equal(snapshot.fields.status,'new');assert.match(snapshot.fields.part_description,/redacted/);assert.doesNotMatch(JSON.stringify(f.prompts),/PRIVATE_CUSTOMER_NAME|PRIVATE_PASSWORD|private@example.invalid|15551234567/);assert.equal(Object.hasOwn(snapshot.fields,'email'),false);assert.equal(Object.hasOwn(snapshot.fields,'name'),false);t.diagnostic('Record-context chat backend: '+f.queries.length+' D1 statements, excluding route session checks.');assert.ok(f.queries.length<=50);
 const thread=(await getChatThread(f.env,SALES,result.threadId)).thread;assert.equal(thread.title,'Lead assistance');assert.deepEqual(thread.context,input.context);assert.ok(f.queries.every(q=>q.label!=='READ'||/^SELECT/.test(q.query)));
});

test('unassigned source and manual records fail closed without a chat claim or inference',async t=>{
 const f=fixture(t);f.source('orders','other-order','someone-else');const manual='manual-order:'+crypto.randomUUID();f.manual('orders',manual,'someone-else');for(const recordId of ['other-order',manual])await assert.rejects(f.send(request({context:{module:'orders',recordId}})),e=>e.code==='CHAT_CONTEXT_FORBIDDEN');assert.equal(f.prompts.length,0);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM portal_chat_threads').get().n,0);
});

test('record context is immutable and old snapshots are hidden when actual status changes',async t=>{
 const f=fixture(t);f.source('orders','order-one');f.source('orders','order-two');const input=request({context:{module:'orders',recordId:'order-one'}}),first=await f.send(input);
 await assert.rejects(f.send(request({threadId:first.threadId,context:{module:'orders',recordId:'order-two'}})),e=>e.code==='CHAT_THREAD_CONFIGURATION_CONFLICT');await assert.rejects(f.send(request({threadId:first.threadId,context:null})),e=>e.code==='CHAT_THREAD_CONFIGURATION_CONFLICT');
 f.read.prepare("UPDATE orders SET status='shipped' WHERE id='order-one'").run();const read=await getChatThread(f.env,SALES,first.threadId);assert.equal(read.messages[1].status,'unavailable');assert.doesNotMatch(JSON.stringify(read),/Synthetic record-aware result/);assert.equal((await getChatReceipt(f.env,SALES,input.requestId)).status,'failed');
 await f.send(request({threadId:first.threadId}));assert.equal(f.prompts.at(-1).record.fields.status,'shipped');assert.equal(f.prompts.at(-1).history.length,0);
});

test('current reassignment hides the thread, all messages, request recovery, and duplicate sends',async t=>{
 const f=fixture(t);f.source('orders','order-one');const input=request({context:{module:'orders',recordId:'order-one'}}),first=await f.send(input);f.sql.prepare("UPDATE record_state SET assigned_to='new-owner' WHERE record_id='order-one'").run();
 assert.deepEqual((await listChatThreads(f.env,SALES)).threads,[]);for(const operation of [()=>getChatThread(f.env,SALES,first.threadId),()=>getChatReceipt(f.env,SALES,input.requestId),()=>f.send(input)])await assert.rejects(operation(),e=>e.code==='CHAT_CONTEXT_FORBIDDEN');assert.equal(f.prompts.length,1);
});

test('reassignment during inference or at the final write never persists an accepted answer',async t=>{
 for(const stage of ['during','write']){const f=fixture(t);f.source('orders','order-one');const change=()=>f.sql.prepare("UPDATE record_state SET assigned_to='new-owner' WHERE record_id='order-one'").run();if(stage==='during')f.state.model=()=>{change();return {response:{reply:'MUST_NOT_SAVE_RESULT'}};};else f.state.beforeComplete=change;
  await assert.rejects(f.send(request({context:{module:'orders',recordId:'order-one'}})),e=>e.code==='CHAT_CONTEXT_FORBIDDEN');assert.equal(f.sql.prepare('SELECT result_json FROM portal_chat_turns').get().result_json,null);assert.equal(f.sql.prepare('SELECT status FROM portal_chat_turns').get().status,'failed');}
});

test('assignment loss immediately before the transaction prevents a context claim entirely',async t=>{
 const f=fixture(t);f.source('orders','order-one');f.state.beforeClaim=()=>f.sql.prepare("UPDATE record_state SET assigned_to='new-owner' WHERE record_id='order-one'").run();await assert.rejects(f.send(request({context:{module:'orders',recordId:'order-one'}})),e=>e.code==='CHAT_CONTEXT_FORBIDDEN');assert.equal(f.prompts.length,0);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM portal_chat_threads').get().n,0);
});

test('manual context uses current department handoff access and withdrawal hides prior replies',async t=>{
 const f=fixture(t),id='manual-order:'+crypto.randomUUID();f.manual('orders',id,SALES.id);f.handoff('orders',id);const input=request({context:{module:'orders',recordId:id}}),result=await f.send(input,STAFF);assert.equal(result.status,'completed');assert.equal(f.prompts[0].record.fields.origin,'manual');assert.equal(f.prompts[0].record.fields.payment_status,'unpaid');assert.equal(f.sql.prepare('SELECT assigned_to FROM record_state WHERE record_id=?').get(id).assigned_to,SALES.id);
 f.sql.prepare('DELETE FROM ops_department_members WHERE user_id=?').run(STAFF.id);assert.deepEqual((await listChatThreads(f.env,STAFF)).threads,[]);await assert.rejects(getChatReceipt(f.env,STAFF,input.requestId),e=>e.code==='CHAT_CONTEXT_FORBIDDEN');
});

test('department handoff reassignment at the reply write is caught by the SQL guard',async t=>{
 const f=fixture(t);f.source('leads','department-lead',SALES.id);f.handoff('leads','department-lead');f.state.beforeComplete=()=>f.sql.prepare("UPDATE ops_deal_handoffs SET assigned_to='other-staff' WHERE record_id='department-lead'").run();await assert.rejects(f.send(request({context:{module:'leads',recordId:'department-lead'}}),STAFF),e=>e.code==='CHAT_CONTEXT_FORBIDDEN');assert.equal(f.sql.prepare('SELECT result_json FROM portal_chat_turns').get().result_json,null);
});

test('50 private record thread titles are permission-filtered in bounded queries and parameters',async t=>{
 const f=fixture(t);for(let i=0;i<50;i++){const id='order-'+i;f.source('orders',id,i%2?SALES.id:'someone-else');f.sql.prepare("INSERT INTO portal_chat_threads(id,owner_id,owner_role,authentication_mode,title,provider,context_module,context_record_id,created_at,updated_at) VALUES(?,?,?,'individual','Order assistance','built_in','orders',?,'2026-11-28','2026-11-28')").run(crypto.randomUUID(),SALES.id,SALES.role,id);}
 f.queries.length=0;const result=await listChatThreads(f.env,SALES);assert.equal(result.threads.length,25);assert.ok(result.threads.every(thread=>Number(thread.context.recordId.split('-')[1])%2));assert.ok(f.queries.length<=8,'bounded list query count');assert.ok(f.queries.every(q=>q.params.length<=100));
});

test('missing source data never falls back to generic guesses for a linked record',async t=>{
 const f=fixture(t);f.source('orders','order-one');delete f.env.READ;await assert.rejects(f.send(request({context:{module:'orders',recordId:'order-one'}})),e=>e.code==='CHAT_CONTEXT_UNAVAILABLE');assert.equal(f.prompts.length,0);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM portal_chat_threads').get().n,0);
});

test('the largest permitted record-linked guidance history stays within the backend query budget',async t=>{
 const f=fixture(t);f.source('orders','knowledge-order');const first=await f.send(request({message:'Explain next steps.',context:{module:'orders',recordId:'knowledge-order'}})),sources=[];
 for(let index=0;index<12;index++){const id=crypto.randomUUID(),values={title:'Synthetic reference '+index,category:'general',partType:'general',brand:null,summary:'Synthetic approved reference.',content:'Synthetic reference text '+index,audience:['sales_agent'],sourceLabel:'QA source'};f.sql.prepare("INSERT INTO ops_knowledge_articles(id,status,published_json,revision,created_at,updated_at,published_at) VALUES(?,'published',?,?,'2026-11-28','2026-11-28','2026-11-28')").run(id,JSON.stringify(values),crypto.randomUUID());const article=await getKnowledgeArticle(f.env,SALES,id);sources.push({id,version:article.version,title:article.title,sourceLabel:article.sourceLabel,sourceUrl:article.sourceUrl,publishedAt:article.publishedAt});}
 f.sql.prepare('UPDATE portal_chat_turns SET sources_json=? WHERE request_id=?').run(JSON.stringify(sources),first.requestId);f.queries.length=0;const reply=await f.send(request({threadId:first.threadId,message:'Continue the prior draft.'}));assert.equal(reply.status,'completed');assert.equal(reply.message.sources.length,16);t.diagnostic('Maximum-guidance record chat backend: '+f.queries.length+' D1 statements, excluding route session checks.');assert.ok(f.queries.length<=50);
});
