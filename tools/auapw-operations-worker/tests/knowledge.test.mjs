import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {searchKnowledge,getKnowledgeArticle,listKnowledgeDocuments,getKnowledgeDocument,getKnowledgeHistory,mutateKnowledge,knowledgeMeta} from '../src/knowledge.js';
import {KNOWLEDGE_STARTERS,KNOWLEDGE_ROLES} from '../src/knowledge-data.js';
import {AUTH_RPC,encodeAuthPayload} from '../src/staging-auth.js';

// Use the actual merged API/auth implementation without depending on generated
// HTML. No staging credentials, external calls, or source records are involved.
const workerUrl=new URL('../src/worker.js',import.meta.url);
const workerSource=readFileSync(workerUrl,'utf8')
  .replace(/import\s*\{\s*UI_HTML\s*\}\s*from\s*['"]\.\/ui\.js['"];?/,"const UI_HTML = '<title>Knowledge route fixture</title>';")
  .replace(/from\s*(['"])\.\/([^'"]+)\1/g,(_,quote,file)=>`from ${JSON.stringify(new URL(file,workerUrl).href)}`)
  .replace(/import\((['"])\.\/([^'"]+)\1\)/g,(_,quote,file)=>`import(${JSON.stringify(new URL(file,workerUrl).href)})`);
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(workerSource).toString('base64'));

const admin={id:'admin-1',name:'Recorded administrator',email:'admin@example.test',role:'admin'};
const sales={id:'sales-1',name:'Sales agent',role:'sales'};
const staff={id:'staff-1',name:'Support worker',role:'staff'};
const manager={id:'manager-1',name:'Manager',role:'manager'};
const value=(overrides={})=>({title:'Unique fixture article',category:'general',partType:'general',brand:null,summary:'Synthetic behavior check',content:'  Exact original words\r\nKeep every space and newline.\r\n',audience:['sales_agent'],sourceLabel:'Synthetic test evidence',...overrides});
const create=(values=value(),requestId=crypto.randomUUID())=>({intent:'create_draft',requestId,values});
const change=(document,intent,values)=>({intent,requestId:crypto.randomUUID(),articleId:document.id,expectedVersion:document.version,...(values?{values}:{})});

function fixture({schema=true}={}) {
  const sql=new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  if(schema)sql.exec(readFileSync(new URL('../knowledge-schema.sql',import.meta.url),'utf8'));
  let beforeBatch=null,failAudit=false,loseCommit=false,failRecovery=false,offline=false,lock=Promise.resolve(),sourceCalls=0;
  const calls=[];
  function execute(query,args,kind){
    calls.push({query,args,kind});
    if(offline)throw Error('private-database-outage');
    if(failRecovery&&query.includes('FROM ops_knowledge_events WHERE id=')){failRecovery=false;throw Error('Receipt acknowledgment unavailable');}
    if(failAudit&&query.startsWith('INSERT INTO ops_knowledge_events'))throw Error('private-audit-failure');
    const prepared=sql.prepare(query);
    if(kind==='first')return prepared.get(...args)||null;
    if(kind==='all')return {success:true,results:prepared.all(...args)};
    const outcome=prepared.run(...args);return {success:true,results:[],meta:{changes:outcome.changes}};
  }
  const OPS={
    prepare(query){
      function bound(args=[]){return {query,args,bind(...values){return bound(values);},async first(){return execute(query,args,'first');},async all(){return execute(query,args,'all');},async run(){return execute(query,args,'run');}};}
      return bound();
    },
    async batch(statements){
      const hook=beforeBatch;beforeBatch=null;if(hook)await hook();
      let unlock;const previous=lock;lock=new Promise(resolve=>{unlock=resolve;});await previous;
      try{
        sql.exec('BEGIN');const result=[];
        try{for(const statement of statements)result.push(execute(statement.query,statement.args,'run'));sql.exec('COMMIT');}
        catch(error){sql.exec('ROLLBACK');throw error;}
        if(loseCommit){loseCommit=false;throw Error('Commit acknowledgment lost');}
        return result;
      }finally{unlock();}
    }
  };
  const env={OPS,READ:{prepare(){sourceCalls++;throw Error('Source database must remain untouched');}}};
  return {sql,env,calls,close:()=>sql.close(),count:table=>Number(sql.prepare(`SELECT count(*) AS n FROM ${table}`).get().n),
    setBeforeBatch(hook){beforeBatch=hook;},setFailAudit(value){failAudit=value;},setLoseCommit(value,recovery=false){loseCommit=value;if(recovery)beforeBatch=()=>{queueMicrotask(()=>{failRecovery=true;});};},setOffline(value){offline=value;},sourceCalls:()=>sourceCalls};
}
async function published(f,values=value()) { const draft=await mutateKnowledge(f.env,admin,create(values));return mutateKnowledge(f.env,admin,change(draft.document,'publish',values)); }

function apiFixture(user=admin,options={}) {
  const f=fixture(options),origin='https://knowledge.example.test',csrf='b'.repeat(64);
  let session={user,mustChangePassword:false,mustEnrolTotp:false,authMode:'password'},authCalls=0;
  f.env.STAGING={async fetch(request){
    assert.equal(new URL(request.url).pathname,'/_serverFn/'+AUTH_RPC.session);
    assert.equal(request.method,'GET');authCalls++;
    const wire=encodeAuthPayload({result:session,error:undefined,context:{}}).t;
    return new Response(JSON.stringify(wire),{headers:{'content-type':'application/json','x-tss-serialized':'true'}});
  }};
  return {...f,setSession(change){session={...session,...change};},authCalls:()=>authCalls,
    async call(path,{method='GET',body,originHeader=origin,csrfHeader=csrf,type='application/json',contentLength}={}){
      const headers=new Headers({'cookie':`auapw_admin=synthetic-session; __Host-auapw_ops_csrf=${csrf}`});
      if(originHeader!==null)headers.set('origin',originHeader);
      if(csrfHeader!==null)headers.set('x-csrf-token',csrfHeader);
      if(type!==null)headers.set('content-type',type);
      if(contentLength!==undefined)headers.set('content-length',String(contentLength));
      const request=new Request(origin+path,{method,headers,body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body)});
      const response=await worker.fetch(request,f.env,{waitUntil(){throw Error('Knowledge must not enqueue background effects');}});
      return {response,data:await response.json()};
    }};
}

test('knowledge capabilities clearly map existing Worker roles without granting finance/buying text to generic staff',()=>{
  assert.equal(KNOWLEDGE_STARTERS.length,127);
  assert.equal(knowledgeMeta(sales).mappedRole,'sales_agent');assert.equal(knowledgeMeta(staff).mappedRole,'support_team');
  assert.equal(knowledgeMeta(manager).canReadAllPublished,true);assert.equal(knowledgeMeta(manager).canManage,false);
  assert.equal(knowledgeMeta(admin).canManage,true);assert.equal(knowledgeMeta({id:'bad',role:'toString'}).canRead,false);
  assert.equal(knowledgeMeta(staff).limits.maxUploadSections,128);
  assert.deepEqual(knowledgeMeta(admin).roles.map(role=>role.key),KNOWLEDGE_ROLES);
  assert.match(knowledgeMeta(staff).roleMappingNote,/not automatically linked/);
});

test('anonymous, customer, inactive and unknown roles cannot read or mutate knowledge',async()=>{
  const f=fixture();
  for(const user of [null,{id:'customer',role:'customer'},{...admin,is_active:0},{id:'fake',role:'toString'}]){
    await assert.rejects(searchKnowledge(f.env,user),error=>[401,403].includes(error.status));
    await assert.rejects(getKnowledgeArticle(f.env,user,KNOWLEDGE_STARTERS[0].id),error=>[401,403].includes(error.status));
    await assert.rejects(mutateKnowledge(f.env,user,create()),error=>[401,403].includes(error.status));
  }
  assert.equal(f.calls.length,0);f.close();
});

test('built-in guidance is readable with explicit unavailable storage, and private reads/writes fail honestly',async()=>{
  const f=fixture({schema:false}),result=await searchKnowledge(f.env,sales);
  assert.equal(result.storageReady,false);assert.ok(result.articles.length>0);assert.equal(result.scope,'published_for_role');
  assert.ok(result.articles.every(article=>article.audience.includes('sales_agent')));
  assert.ok(result.articles.every(article=>article.sourceUrl==='/admin/#/knowledge/all?id='+encodeURIComponent(article.id)));
  const built=await getKnowledgeArticle({},sales,result.articles[0].id);assert.equal(built.id,result.articles[0].id);
  const managed=await listKnowledgeDocuments(f.env,admin);assert.equal(managed.storageReady,false);assert.deepEqual(managed.articles,[]);
  for(const action of [()=>getKnowledgeDocument(f.env,admin,crypto.randomUUID()),()=>getKnowledgeHistory(f.env,admin),()=>mutateKnowledge(f.env,admin,create())])await assert.rejects(action,error=>error.status===503);
  assert.equal((await searchKnowledge({},sales)).storageReady,false);f.close();
});

test('real database errors are not disguised as an empty or available library',async()=>{
  const f=fixture();f.setOffline(true);
  await assert.rejects(searchKnowledge(f.env,sales),error=>error.status===503&&!error.message.includes('private-database'));
  await assert.rejects(listKnowledgeDocuments(f.env,admin),error=>error.status===503);
  await assert.rejects(getKnowledgeHistory(f.env,admin),error=>error.status===503);f.close();
});

test('only rank4 administrators can author, inspect drafts, or open revision history',async()=>{
  const f=fixture(),saved=await mutateKnowledge(f.env,admin,create());
  for(const user of [sales,staff,manager]){
    for(const action of [()=>listKnowledgeDocuments(f.env,user),()=>getKnowledgeDocument(f.env,user,saved.document.id),()=>getKnowledgeHistory(f.env,user),()=>mutateKnowledge(f.env,user,create())])await assert.rejects(action,error=>error.status===403);
    assert.equal(await getKnowledgeArticle(f.env,user,saved.document.id),null);
  }
  assert.equal(f.count('ops_knowledge_articles'),1);assert.equal(f.count('ops_knowledge_events'),1);assert.equal(f.sourceCalls(),0);f.close();
});

test('draft saves preserve every original text unit and change no published version until explicit publication',async()=>{
  const f=fixture(),original='\uFEFF  Question,answer\r\n"line one\r\nline two", "🚗  keep  spacing"\r\n'+"abc\txyz\n".repeat(1500);
  const first=value({content:original}),created=await mutateKnowledge(f.env,admin,create(first));
  assert.equal(created.document.draft.content,original);assert.equal(created.document.values.content,original);
  assert.equal(created.intent,'create_draft');assert.match(created.document.version,/^[a-f0-9]{64}$/);
  const pub=await mutateKnowledge(f.env,admin,change(created.document,'publish',first));
  const publicArticle=await getKnowledgeArticle(f.env,sales,created.document.id);assert.equal(publicArticle.content,original);
  assert.equal(publicArticle.sourceUrl,'/admin/#/knowledge/all?id='+encodeURIComponent(created.document.id));
  const later=value({content:'Private corrected wording only',title:'Private search-only title'});
  const saved=await mutateKnowledge(f.env,admin,change(pub.document,'save_draft',later));
  assert.equal(saved.document.status,'published');assert.equal(saved.document.values.content,original);assert.equal(saved.document.draft.content,later.content);
  assert.equal((await getKnowledgeArticle(f.env,sales,created.document.id)).version,publicArticle.version);
  assert.equal((await searchKnowledge(f.env,sales,{q:later.content})).articles.length,0);
  assert.equal((await listKnowledgeDocuments(f.env,admin,{q:later.content})).articles[0].id,created.document.id);
  assert.equal(f.sourceCalls(),0);f.close();
});

test('unpublication revokes exact and search retrieval while retaining history and private revisions',async()=>{
  const f=fixture(),pub=await published(f,value({content:'Unique published passage for unpublication'}));
  assert.equal((await searchKnowledge(f.env,sales,{q:'Unique published passage'})).articles.length,1);
  const result=await mutateKnowledge(f.env,admin,change(pub.document,'unpublish'));
  assert.equal(result.document.status,'unpublished');assert.equal(await getKnowledgeArticle(f.env,sales,pub.document.id),null);
  assert.equal((await searchKnowledge(f.env,manager,{q:'Unique published passage'})).articles.length,0);
  assert.equal((await getKnowledgeHistory(f.env,admin,{articleId:pub.document.id})).events.length,3);
  assert.equal((await getKnowledgeDocument(f.env,admin,pub.document.id)).values.content,'Unique published passage for unpublication');f.close();
});

test('published audience predicates protect financial/buying text before pagination and exact reads',async()=>{
  const f=fixture(),financial=await published(f,value({title:'Scope fixture finance',content:'Finance-only internal workflow',audience:['finance_team']}));
  const buying=await published(f,value({title:'Scope fixture buying',content:'Buying-only internal workflow',audience:['buying_team']}));
  const support=await published(f,value({title:'Scope fixture support',audience:['support_team']}));
  const selling=await published(f,value({title:'Scope fixture sales',audience:['sales_agent']}));
  assert.deepEqual((await searchKnowledge(f.env,staff,{q:'Scope fixture'})).articles.map(row=>row.id),[support.document.id]);
  assert.deepEqual((await searchKnowledge(f.env,sales,{q:'Scope fixture'})).articles.map(row=>row.id),[selling.document.id]);
  for(const user of [staff,sales])for(const id of [financial.document.id,buying.document.id])assert.equal(await getKnowledgeArticle(f.env,user,id),null);
  assert.equal((await searchKnowledge(f.env,manager,{q:'Scope fixture'})).articles.length,4);
  assert.equal((await getKnowledgeArticle(f.env,manager,financial.document.id)).content,'Finance-only internal workflow');f.close();
});

test('published and managed collection, category, brand and literal wildcard filters apply before paging',async()=>{
  const f=fixture();
  const faq=await published(f,value({title:'FAQ: Filter fixture 100%',category:'engines',partType:'engine',brand:'ford'}));
  await published(f,value({title:'Other filter fixture 100x',category:'sales_objections',brand:'toyota'}));
  await published(f,value({title:'Filter fixture history',category:'part_history'}));
  assert.deepEqual((await searchKnowledge(f.env,sales,{q:'Filter fixture',collection:'faq'})).articles.map(item=>item.id),[faq.document.id]);
  assert.equal((await searchKnowledge(f.env,sales,{q:'Filter fixture',collection:'history'})).articles.length,1);
  assert.equal((await searchKnowledge(f.env,sales,{q:'Filter fixture',collection:'rebuttal'})).articles.length,1);
  assert.deepEqual((await searchKnowledge(f.env,sales,{q:'100%',brand:'ford',category:'engines',partType:'engine'})).articles.map(item=>item.id),[faq.document.id]);
  assert.deepEqual((await listKnowledgeDocuments(f.env,admin,{collection:'faq'})).articles.map(item=>item.id),[faq.document.id]);
  assert.equal((await searchKnowledge(f.env,sales,{q:"%' OR 1=1 --"})).articles.length,0);
  for(const params of [{page:0},{page:1001},{q:'x'.repeat(121)},{category:'not_real'},{collection:'private'},{brand:"x' OR 1=1"}])await assert.rejects(searchKnowledge(f.env,sales,params),error=>error.status===400);
  f.close();
});

test('built-in and managed pagination is deterministic, bounded and does not omit the first managed record',async()=>{
  const f=fixture(),newDocs=[];
  for(let index=0;index<3;index++)newDocs.push((await published(f,value({title:`Pagination extra ${index}`}))).document.id);
  const found=[];let last;
  for(let page=1;page<=20;page++){
    last=await searchKnowledge(f.env,admin,{page});assert.ok(last.articles.length<=20);found.push(...last.articles.map(item=>item.id));if(!last.hasMore)break;
  }
  assert.equal(found.length,KNOWLEDGE_STARTERS.length+3);assert.equal(new Set(found).size,found.length);assert.ok(newDocs.every(id=>found.includes(id)));
  assert.equal(last.hasMore,false);assert.equal((await searchKnowledge(f.env,admin,{page:1000})).articles.length,0);f.close();
});

test('strict mutation contracts reject forged identity, unsupported fields, invalid audience and missing versions',async()=>{
  const f=fixture();
  const inputs=[{...create(),actorId:'someone-else'},create({...value(),unapproved:true}),create(value({audience:['admin']})),create(value({audience:['sales_agent','sales_agent']})),create(value({content:'x'.repeat(24001)})),create(value({content:'null\u0000character'})),{...create(),articleId:crypto.randomUUID()},{intent:'publish',requestId:crypto.randomUUID(),articleId:crypto.randomUUID(),values:value()},create(value({brand:'https://external.invalid'}))];
  for(const input of inputs)await assert.rejects(mutateKnowledge(f.env,admin,input),error=>error.status===400);
  assert.equal(f.count('ops_knowledge_articles'),0);assert.equal(f.count('ops_knowledge_events'),0);f.close();
});

test('request UUID retries return their immutable receipt without creating a second article or history event',async()=>{
  const f=fixture(),input=create();
  const [first,second]=await Promise.all([mutateKnowledge(f.env,admin,input),mutateKnowledge(f.env,admin,input)]);
  assert.equal(first.document.id,second.document.id);assert.equal(first.document.version,second.document.version);assert.ok(first.duplicate||second.duplicate);
  assert.equal(f.count('ops_knowledge_articles'),1);assert.equal(f.count('ops_knowledge_events'),1);
  const advanced=await mutateKnowledge(f.env,admin,change(first.document,'save_draft',value({content:'Later revision'})));
  const replay=await mutateKnowledge(f.env,admin,input);assert.equal(replay.document.version,first.document.version);assert.equal((await getKnowledgeDocument(f.env,admin,first.document.id)).version,advanced.document.version);
  await assert.rejects(mutateKnowledge(f.env,{...admin,id:'admin-2'},input),error=>error.code==='REQUEST_CONFLICT');
  await assert.rejects(mutateKnowledge(f.env,admin,{...input,values:value({content:'Different payload'})}),error=>error.code==='REQUEST_CONFLICT');
  await assert.rejects(mutateKnowledge(f.env,{...admin,role:'manager'},input),error=>error.status===403);f.close();
});

test('concurrent different payloads cannot reuse a request UUID and the losing article insert rolls back',async()=>{
  const f=fixture(),requestId=crypto.randomUUID();
  const result=await Promise.allSettled([mutateKnowledge(f.env,admin,create(value({title:'First request'}),requestId)),mutateKnowledge(f.env,admin,create(value({title:'Second request'}),requestId))]);
  assert.equal(result.filter(item=>item.status==='fulfilled').length,1);assert.equal(result.find(item=>item.status==='rejected').reason.code,'REQUEST_CONFLICT');
  assert.equal(f.count('ops_knowledge_articles'),1);assert.equal(f.count('ops_knowledge_events'),1);f.close();
});

test('mandatory versions reject stale requests before writes and conditional CAS rolls back a race after the read',async()=>{
  const f=fixture(),created=await mutateKnowledge(f.env,admin,create()),first=change(created.document,'save_draft',value({content:'Competing first save'}));
  let winner;
  f.setBeforeBatch(async()=>{winner=await mutateKnowledge(f.env,admin,first);});
  await assert.rejects(mutateKnowledge(f.env,admin,change(created.document,'publish',value({content:'Losing publication'}))),error=>error.code==='KNOWLEDGE_STALE');
  const current=await getKnowledgeDocument(f.env,admin,created.document.id);
  assert.equal(current.version,winner.document.version);assert.equal(current.status,'draft');assert.equal(current.draft.content,'Competing first save');
  assert.equal(f.count('ops_knowledge_events'),2);assert.equal(await getKnowledgeArticle(f.env,sales,current.id),null);
  await assert.rejects(mutateKnowledge(f.env,admin,change(created.document,'save_draft',value())),error=>error.code==='KNOWLEDGE_STALE');f.close();
});

test('audit insertion failure rolls back a create, a draft change and a publication',async()=>{
  const f=fixture(),created=await mutateKnowledge(f.env,admin,create());f.setFailAudit(true);
  for(const input of [create(),change(created.document,'save_draft',value({content:'Never saved'})),change(created.document,'publish',value({content:'Never published'}))])await assert.rejects(mutateKnowledge(f.env,admin,input),error=>error.status===503&&!error.message.includes('private-audit'));
  assert.equal(f.count('ops_knowledge_articles'),1);assert.equal(f.count('ops_knowledge_events'),1);
  assert.equal((await getKnowledgeDocument(f.env,admin,created.document.id)).version,created.document.version);assert.equal(await getKnowledgeArticle(f.env,sales,created.document.id),null);f.close();
});

test('a lost batch acknowledgment recovers only an actual durable receipt and exact text',async()=>{
  const f=fixture(),input=create(value({content:'  Original exact retry text\r\n'}));f.setLoseCommit(true);
  const saved=await mutateKnowledge(f.env,admin,input);
  assert.equal(saved.duplicate,true);assert.equal(saved.document.draft.content,input.values.content);assert.equal(saved.requestId,input.requestId);
  assert.equal(f.count('ops_knowledge_articles'),1);assert.equal(f.count('ops_knowledge_events'),1);f.close();
});

test('an unreadable commit receipt is uncertain and an exact subsequent retry never duplicates the save',async()=>{
  const f=fixture(),input=create();f.setLoseCommit(true,true);
  await assert.rejects(mutateKnowledge(f.env,admin,input),error=>error.code==='KNOWLEDGE_SAVE_UNCERTAIN');
  const saved=await mutateKnowledge(f.env,admin,input);assert.equal(saved.duplicate,true);assert.equal(f.count('ops_knowledge_articles'),1);assert.equal(f.count('ops_knowledge_events'),1);f.close();
});

test('history snapshots preserve every revision and actor while bounded pages reject a missing exact article',async()=>{
  const f=fixture(),first=value({content:'First exact historical words\r\n'}),created=await mutateKnowledge(f.env,admin,create(first));
  const second=value({content:'Second private historical wording'}),saved=await mutateKnowledge(f.env,admin,change(created.document,'save_draft',second));
  await mutateKnowledge(f.env,admin,change(saved.document,'publish',second));
  const history=await getKnowledgeHistory(f.env,admin,new URLSearchParams(`id=${created.document.id}&page=1`));
  assert.equal(history.articleId,created.document.id);assert.equal(history.events.length,3);assert.equal(history.pageSize,20);assert.equal(history.hasMore,false);
  const original=history.events.find(event=>event.intent==='create_draft');assert.equal(original.document.draft.content,first.content);assert.equal(original.actor.id,admin.id);assert.equal(original.actor.email,admin.email);
  assert.ok(history.events.every(event=>event.document.id===created.document.id&&event.nextVersion===event.document.version));
  for(let index=0;index<20;index++)await mutateKnowledge(f.env,admin,create(value({title:`Separate article ${index}`})));
  const all=await getKnowledgeHistory(f.env,admin),next=await getKnowledgeHistory(f.env,admin,{page:2});
  assert.equal(all.events.length,20);assert.equal(all.hasMore,true);assert.equal(next.events.length,3);assert.equal(next.hasMore,false);assert.equal(new Set([...all.events,...next.events].map(event=>event.id)).size,23);
  await assert.rejects(getKnowledgeHistory(f.env,admin,{articleId:crypto.randomUUID()}),error=>error.status===404);
  await assert.rejects(getKnowledgeHistory(f.env,admin,{page:1001}),error=>error.status===400);f.close();
});

test('corrupt stored history or article content fails closed rather than displaying a mismatched private record',async()=>{
  const f=fixture(),input=create(),created=await mutateKnowledge(f.env,admin,input);
  const stored=JSON.parse(f.sql.prepare('SELECT response_json FROM ops_knowledge_events WHERE id=?').get(input.requestId).response_json);
  stored.document.id=crypto.randomUUID();f.sql.prepare('UPDATE ops_knowledge_events SET response_json=? WHERE id=?').run(JSON.stringify(stored),input.requestId);
  await assert.rejects(getKnowledgeHistory(f.env,admin),error=>error.code==='KNOWLEDGE_HISTORY_INVALID');
  await assert.rejects(mutateKnowledge(f.env,admin,input),error=>error.code==='KNOWLEDGE_HISTORY_INVALID');
  f.sql.prepare('UPDATE ops_knowledge_articles SET draft_json=? WHERE id=?').run('{"unexpected":"data"}',created.document.id);
  await assert.rejects(getKnowledgeDocument(f.env,admin,created.document.id),error=>error.code==='KNOWLEDGE_STORAGE_INVALID');f.close();
});

test('knowledge migration and all service reads/writes remain confined to the operations database',async()=>{
  const f=fixture(),saved=await published(f);
  await getKnowledgeDocument(f.env,admin,saved.document.id);await getKnowledgeHistory(f.env,admin);await searchKnowledge(f.env,staff);await listKnowledgeDocuments(f.env,admin);
  assert.equal(f.sourceCalls(),0);assert.ok(f.calls.filter(call=>/INSERT|UPDATE|DELETE/.test(call.query)).every(call=>/ops_knowledge_(articles|events)/.test(call.query)));
  const tables=f.sql.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row=>row.name).sort();
  assert.deepEqual(tables,['ops_knowledge_articles','ops_knowledge_events']);f.close();
});

test('additive knowledge schema can be replayed without changing existing operations data or saved content',async t=>{
  const f=fixture();t.after(()=>f.close());
  f.sql.exec("CREATE TABLE existing_operations_setting(key TEXT PRIMARY KEY,value TEXT); INSERT INTO existing_operations_setting VALUES('automation','unchanged');");
  const saved=await mutateKnowledge(f.env,admin,create());
  const migration=readFileSync(new URL('../knowledge-schema.sql',import.meta.url),'utf8');
  f.sql.exec(migration);f.sql.exec(migration);
  assert.equal(f.sql.prepare('SELECT value FROM existing_operations_setting').get().value,'unchanged');
  assert.deepEqual(await getKnowledgeDocument(f.env,admin,saved.document.id),saved.document);
  assert.equal(f.count('ops_knowledge_events'),1);
  assert.deepEqual(f.sql.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('article revision history seeks its scoped index while all-history retains chronological indexing',async t=>{
  const f=fixture();t.after(()=>f.close());
  const first=await published(f,value({title:'First indexed history'})),second=await published(f,value({title:'Second indexed history'}));
  f.calls.length=0;const scoped=await getKnowledgeHistory(f.env,admin,{articleId:first.document.id});
  assert.equal(scoped.events.length,2);assert.ok(scoped.events.every(event=>event.articleId===first.document.id));assert.ok(scoped.events.every(event=>event.articleId!==second.document.id));
  const scopedQuery=f.calls.find(call=>call.kind==='all'&&call.query.includes('FROM ops_knowledge_events'));
  const scopedPlan=f.sql.prepare('EXPLAIN QUERY PLAN '+scopedQuery.query).all(...scopedQuery.args).map(row=>row.detail).join('\n');
  assert.match(scopedPlan,/SEARCH ops_knowledge_events USING INDEX ops_knowledge_article_history \(article_id=\?\)/);assert.doesNotMatch(scopedPlan,/USE TEMP B-TREE/);
  f.calls.length=0;const global=await getKnowledgeHistory(f.env,admin);assert.equal(global.events.length,4);
  const globalQuery=f.calls.find(call=>call.kind==='all'&&call.query.includes('FROM ops_knowledge_events'));
  const globalPlan=f.sql.prepare('EXPLAIN QUERY PLAN '+globalQuery.query).all(...globalQuery.args).map(row=>row.detail).join('\n');
  assert.match(globalPlan,/USING INDEX ops_knowledge_history_time/);assert.doesNotMatch(globalPlan,/USE TEMP B-TREE/);
});

test('merged knowledge routes reject anonymous and required-security-setup sessions before storage access',async t=>{
  const f=apiFixture(null);t.after(()=>f.close());
  const paths=['/api/knowledge','/api/knowledge?id='+KNOWLEDGE_STARTERS[0].id,'/api/admin/knowledge','/api/admin/knowledge?view=history'];
  for(const path of paths)assert.equal((await f.call(path)).response.status,401);
  assert.equal((await f.call('/api/admin/knowledge',{method:'POST',body:create()})).response.status,401);
  for(const flag of ['mustChangePassword','mustEnrolTotp']){
    f.setSession({user:admin,mustChangePassword:false,mustEnrolTotp:false,[flag]:true});
    for(const path of paths){const result=await f.call(path);assert.equal(result.response.status,403);assert.equal(result.data.setupRequired,true);}
  }
  assert.equal(f.calls.length,0);assert.equal(f.sourceCalls(),0);
});

test('private knowledge and admin responses retain noindex headers for authenticated and anonymous crawlers',async t=>{
  const f=apiFixture();t.after(()=>f.close());
  for(const path of ['/admin','/api/knowledge','/api/admin/knowledge?view=history','/health','/missing-public-path']){
    const response=await worker.fetch(new Request('https://knowledge.example.test'+path),f.env,{});
    assert.match(response.headers.get('x-robots-tag'),/\bnoindex\b/);assert.match(response.headers.get('x-robots-tag'),/\bnofollow\b/);assert.equal(response.headers.get('cache-control'),'no-store');
  }
  f.setSession({user:null});const storageCalls=f.calls.length;
  for(const path of ['/api/knowledge','/api/admin/knowledge','/api/admin/knowledge?view=history']){
    const {response}=await f.call(path);assert.equal(response.status,401);assert.match(response.headers.get('x-robots-tag'),/\bnoindex\b/);assert.equal(response.headers.get('cache-control'),'no-store');
  }
  assert.equal(f.calls.length,storageCalls,'Anonymous crawlers must not read knowledge storage');
});

test('merged routes recheck the current account and expose admin drafts/history only to administrators',async t=>{
  const f=apiFixture();t.after(()=>f.close());
  const created=await f.call('/api/admin/knowledge',{method:'POST',body:create()});assert.equal(created.response.status,200);
  assert.equal((await f.call('/api/admin/knowledge?id='+created.data.document.id)).data.document.id,created.data.document.id);
  assert.equal((await f.call('/api/admin/knowledge?view=history&id='+created.data.document.id)).data.events.length,1);
  for(const user of [sales,staff,manager]){
    f.setSession({user});
    assert.equal((await f.call('/api/knowledge')).response.status,200);
    assert.equal((await f.call('/api/knowledge?id='+created.data.document.id)).response.status,404);
    for(const path of ['/api/admin/knowledge','/api/admin/knowledge?id='+created.data.document.id,'/api/admin/knowledge?view=history'])assert.equal((await f.call(path)).response.status,403);
    assert.equal((await f.call('/api/admin/knowledge',{method:'POST',body:create()})).response.status,403);
  }
  assert.equal(f.count('ops_knowledge_articles'),1);assert.equal(f.count('ops_knowledge_events'),1);
  assert.ok(f.authCalls()>15);assert.equal(f.sourceCalls(),0);
});

test('merged knowledge writes enforce origin, CSRF, JSON and actual streamed byte limits while allowing full upload sections',async t=>{
  const f=apiFixture();t.after(()=>f.close());
  const request=create(value({content:'界'.repeat(12000)}));
  assert.ok(new TextEncoder().encode(JSON.stringify(request)).byteLength>20000);
  for(const options of [{originHeader:'https://other.example.test'},{originHeader:null},{csrfHeader:null},{csrfHeader:'a'.repeat(64)}])assert.equal((await f.call('/api/admin/knowledge',{method:'POST',body:request,...options})).response.status,403);
  assert.equal((await f.call('/api/admin/knowledge',{method:'POST',body:request,type:'text/plain'})).response.status,415);
  assert.equal((await f.call('/api/admin/knowledge',{method:'POST',body:request,contentLength:98305})).response.status,413);
  assert.equal((await f.call('/api/admin/knowledge',{method:'POST',body:create(value({content:'x'.repeat(100000)}))})).response.status,413);
  assert.equal(f.count('ops_knowledge_events'),0);
  const saved=await f.call('/api/admin/knowledge',{method:'POST',body:request});assert.equal(saved.response.status,200);
  assert.equal(saved.data.requestId,request.requestId);assert.equal(saved.data.document.draft.content,request.values.content);
  assert.equal(saved.response.headers.get('cache-control'),'no-store');assert.equal(saved.response.headers.get('x-content-type-options'),'nosniff');
  assert.equal(f.sourceCalls(),0);
});

test('merged route errors disclose unavailable storage without leaking private database failures or claiming a save',async t=>{
  const f=apiFixture();t.after(()=>f.close());f.setOffline(true);
  for(const [path,options] of [['/api/knowledge',{}],['/api/admin/knowledge?view=history',{}],['/api/admin/knowledge',{method:'POST',body:create()}]]){
    const result=await f.call(path,options);assert.equal(result.response.status,503);
    assert.equal(typeof result.data.error,'string');assert.ok(!JSON.stringify(result.data).includes('private-database'));
    assert.equal(result.data.document,undefined);assert.equal(result.data.success,undefined);
  }
  assert.equal(f.count('ops_knowledge_events'),0);assert.equal(f.sourceCalls(),0);
});

test('long and multibyte knowledge searches remain literal without D1 LIKE pattern limits',async()=>{
  const f=fixture();
  try{
    const needle='引擎傳動系統的完整記錄與處理指示'.repeat(3)+' 100%_literal';
    assert.ok(Buffer.byteLength(needle)>50&&needle.length<=120);
    const result=await published(f,value({title:'Long query fixture',content:needle+'\nComplete source evidence.'}));
    const listed=await searchKnowledge(f.env,sales,{q:needle});
    assert.deepEqual(listed.articles.map(article=>article.id),[result.document.id]);
    const documents=await listKnowledgeDocuments(f.env,admin,{q:needle});
    assert.equal(documents.articles.length,1);assert.equal(documents.articles[0].id,result.document.id);
  }finally{f.close();}
});
