import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { SOURCE_COLUMNS } from '../src/schema.js';
import { AUTH_RPC, encodeAuthPayload } from '../src/staging-auth.js';

// UI is a generated deployment artifact. Exercise the actual API implementation
// while substituting only its HTML import, so tests also run before UI packaging.
const workerUrl = new URL('../src/worker.js', import.meta.url);
let source = readFileSync(workerUrl, 'utf8')
  .replace(/import\s*\{\s*UI_HTML\s*\}\s*from\s*['"]\.\/ui\.js['"];?/, "const UI_HTML = '<!doctype html><title>Test fixture</title>';" )
  .replace(/from\s*(['"])\.\/([^'"]+)\1/g, (_, q, file) => `from ${JSON.stringify(new URL(file, workerUrl).href)}`)
  .replace(/import\((['"])\.\/([^'"]+)\1\)/g, (_, q, file) => `import(${JSON.stringify(new URL(file, workerUrl).href)})`);
const { default: worker, scheduledRun } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const ORIGIN = 'https://portal.example';
const TOKEN = 'a'.repeat(64);
const USER_REQUEST_ID = '8cb1c072-c9cb-49e5-9a42-45542cd91e76';
const USERS = {
  sales: { id: 'sales-1', name: 'Fixture Sales', email: 'sales@example.invalid', role: 'sales' },
  staff: { id: 'staff-1', name: 'Fixture Staff', email: 'staff@example.invalid', role: 'staff' },
  manager: { id: 'manager-1', name: 'Fixture Manager', email: 'manager@example.invalid', role: 'manager' },
  admin: { id: 'admin-1', name: 'Fixture Admin', email: 'admin@example.invalid', role: 'admin' },
};

function d1(sql, readOnly = false) {
  const queries = [];
  const adapter = {
    sql, queries,
    prepare(query) {
      if (readOnly && !/^\s*SELECT\b/i.test(query)) throw new Error('SOURCE WRITE ATTEMPT: ' + query);
      function bound(params) {
        function record() { queries.push({query, params}); }
        return {
          bind: (...p) => bound(p),
          async first() { record(); return sql.prepare(query).get(...params) ?? null; },
          async all() { record(); return {results: sql.prepare(query).all(...params)}; },
          async run() { record(); const r = sql.prepare(query).run(...params); return {meta: {changes: r.changes}}; },
          _runSync() { record(); const r = sql.prepare(query).run(...params); return {meta: {changes: r.changes}}; },
        };
      }
      return bound([]);
    },
    async batch(statements) {
      if (readOnly) throw new Error('SOURCE BATCH WRITE ATTEMPT');
      sql.exec('BEGIN IMMEDIATE');
      try { const result = statements.map(s => s._runSync()); sql.exec('COMMIT'); return result; }
      catch (e) { sql.exec('ROLLBACK'); throw e; }
    },
  };
  return adapter;
}

function fixture(user = USERS.admin, extraSession = {}) {
  const source = new DatabaseSync(':memory:');
  for (const [table, cols] of Object.entries(SOURCE_COLUMNS)) {
    source.exec(`CREATE TABLE "${table}" (${cols.map(c => `"${c.key}" ${c.sqlType || 'TEXT'}`).join(',')})`);
  }
  function insert(table, row) {
    const keys = Object.keys(row);
    source.prepare(`INSERT INTO "${table}"(${keys.map(k => `"${k}"`).join(',')}) VALUES(${keys.map(() => '?').join(',')})`).run(...Object.values(row));
  }
  for (const u of Object.values(USERS)) insert('users', {...u, is_active: 1, password_hash: 'fixture-credential-never-return', totp_secret: 'fixture-totp-never-return'});
  insert('users', {id:'customer-1', name:'Fixture Customer', email:'customer@example.invalid', role:'customer', is_active:1, password_hash:'fixture-credential-never-return', totp_secret:'fixture-totp-never-return'});
  insert('parts_requests', {id:'lead-1', name:'Fixture Lead', email:'lead@example.invalid', part_description:'Transmission', status:'new', make:'Toyota', model:'Camry', year:'2018', created_at:'2026-11-28 10:00:00', updated_at:'2026-11-28 10:00:00'});
  insert('parts_requests', {id:'lead-2', name:'100% exact', email:'other@example.invalid', part_description:'Engine', status:'quoted', created_at:'2026-11-28 10:00:00', updated_at:'2026-11-28 10:00:00'});
  insert('orders', {id:'order-1', order_number:'FIXTURE-1', customer_name:'Fixture Customer', email:'customer@example.invalid', status:'pending', payment_status:'unpaid', total_cents:350000, currency:'USD', pay_token_hash:'fixture-payment-token-never-return', created_at:'2026-11-28 10:00:00', updated_at:'2026-11-28 10:00:00'});
  insert('products', {id:'part-1', name:'Fixture transmission', sku:'FIXTURE-SKU', status:'published', cost_cents:123456, price_cents:350000, stock_qty:1, created_at:'2026-11-28 10:00:00', updated_at:'2026-11-28 10:00:00'});
  insert('tickets', {id:'ticket-1', number:101, subject:'Fixture support', status:'open', access_hash:'fixture-ticket-token-never-return', created_at:'2026-11-28 10:00:00', updated_at:'2026-11-28 10:00:00'});
  const ops = new DatabaseSync(':memory:');
  ops.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
  ops.exec(readFileSync(new URL('../ai-schema.sql',import.meta.url),'utf8'));
  ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:false,onOpen:false,maxPerRun:1,maxPerDay:1}));
  let session = {user, authMode:'password', mustChangePassword:false, mustEnrolTotp:false, ...extraSession};
  const calls = [], pending = [];
  const env = {
    READ:d1(source,true), OPS:d1(ops),
    STAGING:{async fetch(request) {
      calls.push(request);
      const id = new URL(request.url).pathname.split('/').at(-1);
      if (id !== AUTH_RPC.session) throw new Error('Unexpected auth mutation in integration fixture');
      const wire = encodeAuthPayload({result:session, error:undefined, context:{}}).t;
      return new Response(JSON.stringify(wire),{headers:{'content-type':'application/json','x-tss-serialized':'true'}});
    }},
  };
  const ctx = {waitUntil(promise) { pending.push(promise); }};
  async function call(path, {method='GET',body,origin=ORIGIN,csrf=true,headers={},useContext=true} = {}) {
    const h = new Headers(headers);
    h.set('cookie', `auapw_admin=fixture-admin-token; __Host-auapw_ops_csrf=${TOKEN}`);
    if (!['GET','HEAD'].includes(method)) {
      if (origin !== null) h.set('origin',origin);
      if (csrf) h.set('x-csrf-token',TOKEN);
      if(!h.has('content-type'))h.set('content-type','application/json');
    }
    const request = new Request(ORIGIN + path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});
    const response = await worker.fetch(request,env,useContext?ctx:undefined);
    const data = await response.json();
    await Promise.all(pending.splice(0));
    return {response,data};
  }
  return {env, source, ops, calls, call, setSession(value){session={...session,...value};}, close(){source.close();ops.close();}};
}

test('anonymous requests cannot read any protected API or business table',async t=>{
  const f=fixture(null);t.after(()=>f.close());
  for (const path of ['/api/meta','/api/team','/api/records/orders','/api/activity','/api/reports','/api/settings','/api/ai/jobs']) {
    const {response,data}=await f.call(path);assert.equal(response.status,401,path);assert.ok(data.error);
  }
  assert.equal(f.env.READ.queries.length,0);
  assert.equal(f.ops.prepare('SELECT count(*) n FROM events').get().n,0);
});

test('manual user creation and receipt routes require current administrator access before identity storage',async t=>{
 const input={requestId:USER_REQUEST_ID,name:'Fixture Teammate',email:'new.fixture@example.invalid',role:'sales',password:'BlueCedar#42Sky!R'};
 for(const actor of [null,USERS.sales,USERS.staff,USERS.manager,{...USERS.admin,is_active:0}]){
  const f=fixture(actor);t.after(()=>f.close());let identityCalls=0;
  f.env.IDENTITY={prepare(){identityCalls++;throw Error('Identity must not be queried');},batch(){identityCalls++;throw Error('Identity must not be mutated');}};
  const expected=!actor||actor.is_active===0?401:403;
  assert.equal((await f.call('/api/admin/users',{method:'POST',body:input})).response.status,expected);
  assert.equal((await f.call('/api/admin/users/requests/'+USER_REQUEST_ID)).response.status,expected);
  assert.equal(identityCalls,0);
 }
 for(const flag of ['mustChangePassword','mustEnrolTotp']){
  const f=fixture(USERS.admin,{[flag]:true});t.after(()=>f.close());let calls=0;
  f.env.IDENTITY={prepare(){calls++;throw Error('Identity denied');},batch(){calls++;}};
  assert.equal((await f.call('/api/admin/users',{method:'POST',body:input})).response.status,403);
  assert.equal((await f.call('/api/admin/users/requests/'+USER_REQUEST_ID)).response.status,403);
  assert.equal(calls,0);
 }
});

test('manual user creation enforces origin, CSRF, JSON and bounded requests before credential work',async t=>{
 const f=fixture(USERS.admin);t.after(()=>f.close());let identityCalls=0;
 f.env.IDENTITY={prepare(){identityCalls++;throw Error('Identity must not be queried');},batch(){identityCalls++;}};
 const input={requestId:USER_REQUEST_ID,name:'Fixture Teammate',email:'new.fixture@example.invalid',role:'sales',password:'BlueCedar#42Sky!R'};
 for(const options of [{origin:'https://other.example'},{origin:null},{csrf:false}])assert.equal((await f.call('/api/admin/users',{method:'POST',body:input,...options})).response.status,403);
 assert.equal((await f.call('/api/admin/users',{method:'POST',body:input,headers:{'content-type':'text/plain'}})).response.status,415);
 assert.equal((await f.call('/api/admin/users',{method:'POST',body:{...input,password:'x'.repeat(9000)}})).response.status,413);
 assert.equal((await f.call('/api/admin/users',{method:'POST',body:{...input,actor:{id:'forged-admin'}}})).response.status,400);
 assert.equal(identityCalls,0);
});

test('manual user capability and API explain missing identity storage without pretending creation succeeded',async t=>{
 const f=fixture(USERS.admin);t.after(()=>f.close());
 const meta=await f.call('/api/meta');assert.equal(meta.response.status,200);assert.equal(meta.data.userManagement.canCreate,false);assert.equal(meta.data.userManagement.storageReady,false);assert.equal(meta.data.capabilities.manualUserCreation,true);
 const failed=await f.call('/api/admin/users',{method:'POST',body:{requestId:USER_REQUEST_ID,name:'Fixture Teammate',email:'new.fixture@example.invalid',role:'sales',password:'BlueCedar#42Sky!R'}});
 assert.equal(failed.response.status,503);assert.equal(failed.data.code,'USER_STORAGE_UNAVAILABLE');assert.match(failed.data.error,/storage is not connected/);
 assert.equal(f.source.prepare('SELECT count(*) n FROM users WHERE email=?').get('new.fixture@example.invalid').n,0);
 assert.equal(f.ops.prepare("SELECT count(*) n FROM events WHERE action='user_created'").get().n,0);
});

test('inactive accounts and inherited object-property role names cannot enter protected APIs',async t=>{
 for(const user of [{...USERS.admin,is_active:0},{...USERS.admin,is_active:false},...['toString','constructor','__proto__','valueOf','unknown'].map(role=>({...USERS.admin,role}))]){
  const f=fixture(user);t.after(()=>f.close());
  for(const path of ['/api/session','/api/meta','/api/records/users','/api/records/orders/order-1?track=0','/api/activity','/api/settings'])assert.equal((await f.call(path)).response.status,401,`${user.role}: ${path}`);
  assert.equal(f.env.READ.queries.length,0);assert.equal(f.ops.prepare('SELECT count(*) n FROM events').get().n,0);
 }
});

test('settings derive connection readiness from current bindings and zero-row schema probes',async t=>{
 const f=fixture(USERS.admin);t.after(()=>f.close());
 f.ops.prepare('INSERT INTO deploy_checks(id,status,details) VALUES(?,?,?)').run('ai-runtime','passed','Historical fixture success');
 const initial=await f.call('/api/settings');assert.equal(initial.response.status,200);assert.equal(initial.data.configuration.sourceReady,true);assert.equal(initial.data.configuration.operationsReady,true);assert.equal(initial.data.configuration.manualReady,false);assert.equal(initial.data.configuration.knowledgeReady,false);assert.equal(initial.data.configuration.reviewsReady,false);
 assert.equal(initial.data.integrations.find(item=>item.name==='AUAPW Assistant service').status,'not connected');assert.equal(initial.data.integrations.find(item=>item.name==='Assistant queue').status,'not connected');
 assert.ok(f.env.READ.queries.every(item=>item.query.endsWith('LIMIT 0')));
 for(const schema of ['manual-records-schema.sql','knowledge-schema.sql','reviews-schema.sql'])f.ops.exec(readFileSync(new URL('../'+schema,import.meta.url),'utf8'));
 let externalCalls=0;f.env.AI={async run(){externalCalls++;throw Error('Settings must not invoke inference');}};f.env.AI_QUEUE={async send(){externalCalls++;throw Error('Settings must not send queued work');}};
 const configured=(await f.call('/api/settings')).data;assert.equal(configured.configuration.manualReady,true);assert.equal(configured.configuration.knowledgeReady,true);assert.equal(configured.configuration.reviewsReady,true);assert.equal(configured.configuration.queueBinding,true);assert.equal(configured.integrations.find(item=>item.name==='AUAPW Assistant service').status,'configured');assert.equal(externalCalls,0);
 f.source.exec('ALTER TABLE parts_requests DROP COLUMN part_description');
 const broken=(await f.call('/api/settings')).data;assert.equal(broken.configuration.sourceReady,false);assert.equal(broken.integrations.find(item=>item.name==='Staging records').status,'not connected');
});

test('settings remain diagnostic and read-only when operations storage is disconnected',async t=>{
 const f=fixture(USERS.admin);t.after(()=>f.close());delete f.env.OPS;
 const result=await f.call('/api/settings');assert.equal(result.response.status,200);assert.equal(result.data.readOnly,true);assert.equal(result.data.configuration.operationsReady,false);assert.equal(result.data.automation.enabled,false);assert.equal(result.data.automation.configurationReady,false);assert.match(result.data.notice,/read-only/);
 assert.equal(result.data.integrations.find(item=>item.name==='Activity & job storage').status,'not connected');
});

test('missing or invalid automation configuration pauses processing and an explicit save restores a durable policy',async t=>{
 const f=fixture(USERS.admin);t.after(()=>f.close());let calls=0;f.env.AI_QUEUE={async send(){calls++;}};
 for(const stored of [null,'{broken',JSON.stringify({}),JSON.stringify({enabled:'yes',onOpen:true,maxPerDay:200,maxPerRun:5})]){
  f.ops.prepare("DELETE FROM settings WHERE key='automation'").run();if(stored!==null)f.ops.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('automation',stored);
  const settings=(await f.call('/api/settings')).data;assert.equal(settings.automation.enabled,false);assert.equal(settings.automation.onOpen,false);assert.equal(settings.configuration.automationReady,false);assert.match(settings.notice,/missing or invalid/);
  const create=await f.call('/api/ai/jobs',{method:'POST',body:{team:'sales',module:'leads',recordId:'lead-1'}});assert.equal(create.response.status,409);assert.equal(calls,0);
 }
 f.ops.prepare("DELETE FROM settings WHERE key='automation'").run();
 const desired={enabled:false,onOpen:false,maxPerDay:5,maxPerRun:1};const saved=await f.call('/api/settings',{method:'PATCH',body:{policies:desired}});assert.equal(saved.response.status,200);assert.equal(saved.data.automation.configurationReady,true);
 const stored=JSON.parse(f.ops.prepare("SELECT value FROM settings WHERE key='automation'").get().value);assert.equal(stored.maxPerDay,5);assert.equal(stored.enabled,false);
 assert.equal((await f.call('/api/settings')).data.configuration.automationReady,true);assert.equal(f.ops.prepare("SELECT count(*) n FROM events WHERE action='automation_settings_changed'").get().n,1);
});

test('automation settings reject out-of-range or noninteger budgets instead of increasing them silently',async t=>{
 const f=fixture(USERS.admin);t.after(()=>f.close());
 for(const policies of [{maxPerDay:0},{maxPerDay:201},{maxPerDay:1.5},{maxPerDay:'5'},{maxPerRun:0},{maxPerRun:6},{maxPerRun:1.5},{enabled:'false'}])assert.equal((await f.call('/api/settings',{method:'PATCH',body:{policies}})).response.status,400);
 assert.equal(JSON.parse(f.ops.prepare("SELECT value FROM settings WHERE key='automation'").get().value).maxPerDay,1);assert.equal(f.ops.prepare("SELECT count(*) n FROM events WHERE action='automation_settings_changed'").get().n,0);
});

test('mandatory password change and TOTP enrollment deny API data server-side',async t=>{
  for(const flag of ['mustChangePassword','mustEnrolTotp']) {
    const f=fixture(USERS.admin,{[flag]:true});t.after(()=>f.close());
    for(const path of ['/api/session','/api/records/orders','/api/meta']) {
      const {response,data}=await f.call(path);assert.equal(response.status,403);assert.equal(data.setupRequired,true);assert.match(data.setupUrl,/\/admin\/security$/);
    }
    assert.equal(f.env.READ.queries.length,0);
  }
});

test('mutations require a matching origin and CSRF token and do not trust client actor data',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  const body={action:'set_status',status:'confirmed',actor_id:'admin-1',actor_name:'Forged Admin'};
  assert.equal((await f.call('/api/records/leads/lead-1/action',{method:'POST',body,origin:'https://attacker.invalid'})).response.status,403);
  assert.equal((await f.call('/api/records/leads/lead-1/action',{method:'POST',body,csrf:false})).response.status,403);
  assert.equal((await f.call('/api/login',{method:'POST',body:{key:'test-only'},origin:null})).response.status,403);
  assert.equal(f.ops.prepare('SELECT count(*) n FROM events').get().n,0);
  assert.equal((await f.call('/api/records/leads/lead-1/action',{method:'POST',body})).response.status,200);
  const event=f.ops.prepare("SELECT actor_id,actor_name FROM events WHERE action='workflow_status_changed'").get();
  assert.equal(event.actor_id,USERS.sales.id);assert.equal(event.actor_name,USERS.sales.name);
});

test('roles restrict workspaces, cost prices and credential fields in actual rows and metadata',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  for(const module of ['parts','users','refunds','suppliers'])assert.equal((await f.call('/api/records/'+module)).response.status,403,module);
  f.setSession({user:USERS.staff});
  const parts=(await f.call('/api/records/parts')).data;
  assert.equal(parts.rows.length,1);assert.ok(!Object.hasOwn(parts.rows[0],'cost_cents'));assert.ok(!parts.columns.some(c=>c.key==='cost_cents'));
  f.setSession({user:USERS.manager});assert.equal((await f.call('/api/records/parts')).data.rows[0].cost_cents,123456);
  f.setSession({user:USERS.admin});
  for(const path of ['/api/records/users','/api/records/customers','/api/records/orders/order-1?track=0','/api/records/tickets/ticket-1?track=0']) {
    const result=await f.call(path);assert.equal(result.response.status,200,path);
    const text=JSON.stringify(result.data);assert.ok(!/fixture-(credential|totp|payment-token|ticket-token)-never-return/.test(text),path);
    assert.ok(!/password_hash|totp_secret|pay_token_hash|access_hash/.test(text),path);
  }
});

test('search uses bound parameters, escapes wildcard input and allowlists sort columns',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  const attack="' OR 1=1; DROP TABLE users; --";
  const r=await f.call('/api/records/leads?'+new URLSearchParams({search:attack,sort:'id; DROP TABLE users; --',direction:'DESC; DROP TABLE orders; --'}));
  assert.equal(r.response.status,200);assert.equal(r.data.total,0);
  const exact=await f.call('/api/records/leads?search='+encodeURIComponent('100%'));assert.equal(exact.data.total,1);assert.equal(exact.data.rows[0].id,'lead-2');
  const filtered=await f.call('/api/records/leads?status=new');assert.equal(filtered.data.total,1);assert.equal(filtered.data.rows[0].id,'lead-1');
  assert.ok(f.env.READ.queries.every(q=>!q.query.includes(attack)));assert.equal(f.source.prepare('SELECT count(*) n FROM users').get().n,5);
});

test('fractional pagination input is normalized and repeat confirmation does not inflate counts',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  for(const path of ['/api/records/leads?page=1.5&pageSize=1.5','/api/activity?page=1.5&pageSize=1.5']) {
    const {response,data}=await f.call(path);assert.equal(response.status,200);assert.equal(data.page,1);assert.equal(data.pageSize,1);
  }
  const options={method:'POST',body:{action:'set_status',status:'confirmed'}};
  assert.equal((await f.call('/api/records/leads/lead-1/action',options)).response.status,200);
  const repeated=await f.call('/api/records/leads/lead-1/action',options);assert.equal(repeated.response.status,200);assert.equal(repeated.data.unchanged,true);
  assert.equal(f.ops.prepare("SELECT count(*) n FROM events WHERE action='workflow_status_changed' AND outcome='confirmed'").get().n,1);
  assert.equal((await f.call('/api/reports')).data.byAgent[0].confirmed,1);
});

test('record views, confirmed outcomes and close events remain distinct; source records stay unchanged',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  const before=JSON.stringify(f.source.prepare('SELECT * FROM orders WHERE id=?').get('order-1'));
  const opened=await f.call('/api/records/orders/order-1');assert.equal(opened.response.status,200);assert.equal(opened.data.tracked,true);assert.ok(opened.data.viewId);
  const beforeAction=(await f.call('/api/reports')).data;assert.equal(beforeAction.summary.record_views,1);assert.equal(beforeAction.byAgent[0].confirmed,0);
  const action=await f.call('/api/records/orders/order-1/action',{method:'POST',body:{action:'set_status',status:'confirmed'}});
  assert.equal(action.response.status,200);assert.equal(action.data.record.workflow_status,'confirmed');assert.equal(action.data.record.status,'pending');assert.equal(action.data.record.source_status,'pending');
  const closeBody={action:'close',module:'orders',recordId:'order-1',viewId:opened.data.viewId};
  assert.equal((await f.call('/api/activity',{method:'POST',body:closeBody})).response.status,200);
  const duplicate=await f.call('/api/activity',{method:'POST',body:closeBody});assert.equal(duplicate.data.duplicate,true);
  const report=(await f.call('/api/reports')).data;assert.equal(report.summary.record_views,1);assert.equal(report.byAgent[0].confirmed,1);
  assert.equal(f.ops.prepare("SELECT count(*) n FROM events WHERE action='record_closed'").get().n,1);
  assert.equal(JSON.stringify(f.source.prepare('SELECT * FROM orders WHERE id=?').get('order-1')),before);
  assert.ok(f.env.READ.queries.every(q=>/^\s*SELECT\b/i.test(q.query)));
});

test('individual report scope cannot be widened by supplying another actor',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  f.ops.prepare('INSERT INTO events(id,actor_id,actor_name,actor_role,action,module,record_id,outcome) VALUES(?,?,?,?,?,?,?,?)').run('other-event','other-sales','Other fixture agent','sales','record_opened','leads','lead-1','opened');
  await f.call('/api/records/leads/lead-1');
  assert.equal((await f.call('/api/activity')).data.total,1);
  assert.equal((await f.call('/api/activity?actor=other-sales')).data.total,0);
  const report=(await f.call('/api/reports')).data;assert.equal(report.byAgent.length,1);assert.equal(report.byAgent[0].id,USERS.sales.id);
});

test('concurrent duplicate record-close requests produce one duration event',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  const opened=(await f.call('/api/records/leads/lead-1')).data;
  const options={method:'POST',body:{action:'close',module:'leads',recordId:'lead-1',viewId:opened.viewId}};
  const results=await Promise.all([f.call('/api/activity',options),f.call('/api/activity',options)]);
  assert.ok(results.every(r=>r.response.status===200));
  assert.equal(f.ops.prepare("SELECT count(*) n FROM events WHERE action='record_closed'").get().n,1);
});

test('auth proxy does not forward portal CSRF cookies or accept client-selected RPC endpoints',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  const result=await f.call('/api/session');assert.equal(result.response.status,200);
  const upstream=f.calls[0];assert.equal(upstream.headers.get('cookie'),'auapw_admin=fixture-admin-token');
  assert.equal(new URL(upstream.url).origin,'https://auapw-staging.jolly-poetry-b8b3.workers.dev');
  assert.equal(upstream.headers.get('x-tsr-serverFn'),'true');
  assert.equal(result.response.headers.get('cache-control'),'no-store');
  assert.equal(result.response.headers.get('x-content-type-options'),'nosniff');
});

test('AI ownership is filtered before pagination and dashboard counts cover all visible jobs',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  const insert=f.ops.prepare('INSERT INTO ai_jobs(id,team,module,record_id,owner_id,owner_name,owner_role,status,dedup_key,input_json,model,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
  for(let i=0;i<105;i++) insert.run('own-'+i,'sales','leads','lead-1',USERS.sales.id,USERS.sales.name,'sales','completed','own-'+i,'{}','fixture-model','2026-11-28T10:00:00Z');
  for(let i=0;i<110;i++) insert.run('other-'+i,'sales','leads','lead-2','other-sales','Other fixture agent','sales','completed','other-'+i,'{}','fixture-model','2026-11-28T11:00:00Z');
  const first=(await f.call('/api/ai/jobs')).data;
  assert.equal(first.total,105);assert.equal(first.rows.length,100);assert.ok(first.rows.every(j=>j.ownerId===USERS.sales.id));
  const second=(await f.call('/api/ai/jobs?page=2')).data;assert.equal(second.rows.length,5);assert.equal(second.total,105);
  const overview=(await f.call('/api/overview')).data;assert.equal(overview.ai.completed,105);
});

test('scheduled scans retain all records sharing a timestamp across bounded batches',async t=>{
  const f=fixture(USERS.admin);t.after(()=>f.close());
  f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:true,onOpen:false,maxPerRun:1,maxPerDay:2}));
  f.ops.prepare('INSERT INTO scans(team,cursor) VALUES(?,?)').run('sales',JSON.stringify({time:'2026-11-28 09:59:59',id:''}));
  for(let i=3;i<=5;i++) f.source.prepare('INSERT INTO parts_requests(id,name,part_description,status,created_at,updated_at) VALUES(?,?,?,?,?,?)').run('lead-'+i,'Fixture '+i,'Transmission','new','2026-11-28 10:00:00','2026-11-28 10:00:00');
  const queued=[];f.env.AI_QUEUE={async send(value){queued.push(value);}};
  await scheduledRun(f.env);await scheduledRun(f.env);
  const jobs=f.ops.prepare("SELECT record_id FROM ai_jobs WHERE team='sales' ORDER BY record_id").all();
  assert.deepEqual(jobs.map(j=>j.record_id),['lead-1','lead-2','lead-3','lead-4','lead-5']);
  const queuedJobs=queued.filter(message=>typeof message.jobId==='string');
  assert.equal(queuedJobs.length,5);assert.equal(new Set(queuedJobs.map(message=>message.jobId)).size,5);
  assert.equal(queued.filter(message=>message.kind==='work-routing').length,2);
  assert.equal(queued.filter(message=>message.kind==='department-routing').length,2);
  assert.equal(queued.length,queuedJobs.length+4);
  const checkpoint=JSON.parse(f.ops.prepare("SELECT cursor FROM scans WHERE team='sales'").get().cursor);
  assert.equal(checkpoint.time,'2026-11-28 10:00:00');assert.equal(checkpoint.id,'lead-5');
  assert.ok(f.env.READ.queries.every(q=>/^\s*SELECT\b/i.test(q.query)));
});

test('durable AI queue completes once, deduplicates delivery and defers work at the daily limit',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:true,onOpen:false,maxPerRun:1,maxPerDay:1}));
  const sent=[];let modelCalls=0;
  f.env.AI_QUEUE={async send(message){sent.push(message);}};
  f.env.AI={async run(_model,input){modelCalls++;const context=JSON.parse(input.messages[1].content);return {response:{summary:'The record is awaiting review.',suggestions:['Verify the part and vehicle details.'],draft:'Please confirm the required part.',evidence:['record.status',...(context.knowledge?.length?['knowledge.0.content']:[])],limitations:['Fitment is not verified.']},usage:{prompt_tokens:50,completion_tokens:40,total_tokens:90}};}};
  const create=await f.call('/api/ai/jobs',{method:'POST',body:{team:'sales',module:'leads',recordId:'lead-1',instruction:'Suggest the next follow-up.'}});
  assert.equal(create.response.status,202);assert.equal(sent.length,1);assert.equal(modelCalls,0);
  let acks=0;const retries=[];
  const message={body:sent[0],ack(){acks++;},retry(options){retries.push(options);}};
  await worker.queue({messages:[message]},f.env,{});
  assert.equal(modelCalls,1);assert.equal(acks,1);assert.equal(retries.length,0);
  assert.equal(f.ops.prepare('SELECT status FROM ai_jobs WHERE id=?').get(sent[0].jobId).status,'completed');
  await worker.queue({messages:[message]},f.env,{});assert.equal(modelCalls,1);assert.equal(acks,2);
  const second=await f.call('/api/ai/jobs',{method:'POST',body:{team:'sales',module:'leads',recordId:'lead-2',instruction:'Suggest a sourcing follow-up.'}});
  assert.equal(second.response.status,202);assert.equal(sent.length,2);
  const capped={body:sent[1],ack(){acks++;},retry(options){retries.push(options);}};
  await worker.queue({messages:[capped]},f.env,{});
  assert.equal(modelCalls,1);assert.equal(acks,2);assert.equal(retries.length,1);assert.ok(retries[0].delaySeconds>=60);
  const deferred=f.ops.prepare('SELECT status,attempts,error_code FROM ai_jobs WHERE id=?').get(sent[1].jobId);
  assert.equal(deferred.status,'queued');assert.equal(deferred.attempts,0);assert.equal(deferred.error_code,'AI_DAILY_LIMIT');
  assert.equal(f.ops.prepare("SELECT count(*) n FROM events WHERE action='ai_completed'").get().n,1);
});

const SHARED_ADMIN={id:'shared-admin-fixture',name:'Shared fixture admin',email:'break-glass@local',role:'admin'};
function sharedAnswer(input){const context=JSON.parse(input.messages[1].content);return {response:{summary:'The recorded request needs review.',suggestions:[],draft:'',evidence:['record.status',...(context.knowledge?.length?['knowledge.0.content']:[])],limitations:['Verify current part details.']}};}
test('shared-key create runs in the initiating request with fresh session checks and no durable credentials',async t=>{
 const f=fixture(SHARED_ADMIN);t.after(()=>f.close());f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:true,onOpen:false,maxPerRun:1,maxPerDay:5}));
 let modelCalls=0,queued=0;f.env.AI_QUEUE={async send(){queued++;}};f.env.AI={async run(_model,input){modelCalls++;return sharedAnswer(input);}};
 const created=await f.call('/api/ai/jobs',{method:'POST',body:{team:'sales',module:'leads',recordId:'lead-1'}});assert.equal(created.response.status,202);assert.equal(created.data.job.status,'completed');assert.equal(created.data.job.requiresLiveSession,true);assert.equal(modelCalls,1);assert.equal(queued,0);assert.equal(f.calls.length,3);
 const raw=f.ops.prepare('SELECT input_json FROM ai_jobs WHERE id=?').get(created.data.job.id).input_json;assert.doesNotMatch(raw,/fixture-admin-token|auapw_admin|cookie|csrf|authorization/i);assert.equal(JSON.parse(raw).authenticationMode,'shared-session');
 assert.ok(!f.env.READ.queries.some(item=>item.query.includes('FROM users WHERE id=?')));
});

test('shared-key expiry defers without saved output, queue delivery only acknowledges, and exact live retry recovers',async t=>{
 const f=fixture(SHARED_ADMIN);t.after(()=>f.close());f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:true,onOpen:false,maxPerRun:1,maxPerDay:5}));
 let modelCalls=0,queued=0;f.env.AI_QUEUE={async send(){queued++;}};f.env.AI={async run(_model,input){modelCalls++;f.setSession({user:null});return sharedAnswer(input);}};
 const created=await f.call('/api/ai/jobs',{method:'POST',body:{team:'sales',module:'leads',recordId:'lead-1'}}),id=created.data.job.id;assert.equal(created.response.status,202);assert.equal(created.data.job.status,'queued');assert.equal(created.data.job.error_code,'AI_SESSION_REQUIRED');assert.equal(created.data.job.output,null);assert.equal(modelCalls,1);assert.equal(queued,0);
 let acked=0,retried=0;await worker.queue({messages:[{body:{jobId:id},ack(){acked++;},retry(){retried++;}}]},f.env,{});assert.equal(acked,1);assert.equal(retried,0);assert.equal(modelCalls,1);
 f.setSession({user:USERS.admin});assert.equal((await f.call('/api/ai/run',{method:'POST',body:{jobId:id}})).response.status,403);assert.equal(modelCalls,1);
 f.setSession({user:SHARED_ADMIN});f.env.AI={async run(_model,input){modelCalls++;return sharedAnswer(input);}};const resumed=await f.call('/api/ai/run',{method:'POST',body:{jobId:id}});assert.equal(resumed.response.status,200);assert.equal(resumed.data.job.status,'completed');assert.equal(resumed.data.job.error_code,null);assert.equal(modelCalls,2);assert.equal(queued,0);
});

test('bulk assistant dispatch excludes shared-session jobs before limiting the individual queue',async t=>{
 const f=fixture(USERS.admin);t.after(()=>f.close());f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:true,onOpen:false,maxPerRun:1,maxPerDay:5}));
 const sent=[];f.env.AI_QUEUE={async send(message){sent.push(message.jobId);}};
 const created=await f.call('/api/ai/jobs',{method:'POST',body:{team:'sales',module:'leads',recordId:'lead-1'}});assert.equal(created.response.status,202);sent.length=0;
 const insert=f.ops.prepare('INSERT INTO ai_jobs(id,team,module,record_id,owner_id,owner_name,owner_role,status,dedup_key,input_json,model,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)');
 for(let i=0;i<6;i++)insert.run('shared-pending-'+i,'sales','leads','lead-1',SHARED_ADMIN.id,SHARED_ADMIN.name,'admin','queued','shared-pending-'+i,JSON.stringify({authenticationMode:'shared-session'}),'fixture-model','2099-01-01T00:00:00.000Z');
 const result=await f.call('/api/ai/run',{method:'POST',body:{}});assert.equal(result.response.status,202);assert.equal(result.data.count,1);assert.deepEqual(sent,[created.data.job.id]);
});

test('on-open shared-key automation uses request-bound work and fresh opens recover only a waiting-session job',async t=>{
 const f=fixture(SHARED_ADMIN);t.after(()=>f.close());f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:true,onOpen:true,maxPerRun:1,maxPerDay:5}));
 let modelCalls=0,queued=0;f.env.AI_QUEUE={async send(){queued++;}};f.env.AI={async run(_model,input){modelCalls++;f.setSession({user:null});return sharedAnswer(input);}};
 const opened=await f.call('/api/records/leads/lead-1');assert.equal(opened.response.status,200);const id=opened.data.automaticJob.id;assert.equal(f.ops.prepare('SELECT status,error_code FROM ai_jobs WHERE id=?').get(id).error_code,'AI_SESSION_REQUIRED');assert.equal(modelCalls,1);assert.equal(queued,0);
 f.setSession({user:SHARED_ADMIN});f.env.AI={async run(_model,input){modelCalls++;return sharedAnswer(input);}};const recovered=await f.call('/api/records/leads/lead-1');assert.equal(recovered.data.automaticJob.id,id);assert.equal(f.ops.prepare('SELECT status FROM ai_jobs WHERE id=?').get(id).status,'completed');assert.equal(modelCalls,2);
 await f.call('/api/records/leads/lead-1');assert.equal(modelCalls,2);
 const noContext=await f.call('/api/records/leads/lead-2',{useContext:false});assert.equal(noContext.response.status,200);assert.equal(f.ops.prepare('SELECT status FROM ai_jobs WHERE id=?').get(noContext.data.automaticJob.id).status,'queued');assert.equal(modelCalls,2);assert.equal(queued,0);
});

test('manual create routes save durable records, expose exact receipt and keep source commerce untouched',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());
  f.ops.exec(readFileSync(new URL('../manual-records-schema.sql',import.meta.url),'utf8'));
  const requestId=crypto.randomUUID(),body={requestId,values:{name:'Manual Fixture Customer',email:'manual@example.invalid',phone:'',partDescription:'Used engine',make:'Honda',model:'Civic',year:'2018'}};
  assert.equal((await f.call('/api/records/leads/create',{method:'GET'})).response.status,405);
  assert.equal((await f.call('/api/records/leads/create',{method:'POST',body,csrf:false})).response.status,403);
  assert.equal((await f.call('/api/records/leads/create',{method:'POST',body,headers:{'content-type':'text/plain'}})).response.status,415);
  const saved=await f.call('/api/records/leads/create',{method:'POST',body});
  assert.equal(saved.response.status,200);assert.equal(saved.data.ok,true);assert.match(saved.data.recordId,/^manual-lead:/);
  const repeated=await f.call('/api/records/leads/create',{method:'POST',body});
  assert.equal(repeated.data.recordId,saved.data.recordId);assert.equal(repeated.data.duplicate,true);
  const receipt=await f.call('/api/manual-records/requests/'+requestId);assert.equal(receipt.data.recordId,saved.data.recordId);
  const detail=await f.call('/api/records/leads/'+encodeURIComponent(saved.data.recordId)+'?track=0');
  assert.equal(detail.response.status,200);assert.equal(detail.data.source,'AUAPW manual entry');assert.equal(detail.data.record.origin,'manual');assert.equal(detail.data.tracked,false);
  const listed=await f.call('/api/records/leads?search=manual%40example.invalid');assert.equal(listed.data.total,1);assert.equal(listed.data.rows[0].id,saved.data.recordId);
  const meta=(await f.call('/api/meta')).data;assert.equal(meta.modules.find(item=>item.key==='leads').canCreate,true);assert.equal(meta.capabilities.manualOrderCreation,true);
  assert.equal(f.ops.prepare('SELECT count(*) n FROM ops_manual_records').get().n,1);
  assert.equal(f.ops.prepare("SELECT count(*) n FROM events WHERE action='manual_record_created'").get().n,1);
  assert.equal(f.source.prepare('SELECT count(*) n FROM parts_requests').get().n,2);
  assert.ok(f.env.READ.queries.every(query=>/^\s*SELECT\b/i.test(query.query)));
  f.setSession({user:USERS.staff});assert.equal((await f.call('/api/records/leads/'+encodeURIComponent(saved.data.recordId)+'?track=0')).response.status,404);
});

test('manual order endpoint computes cents and never reports unpaid entries as commerce sales',async t=>{
  const f=fixture(USERS.admin);t.after(()=>f.close());
  f.ops.exec(readFileSync(new URL('../manual-records-schema.sql',import.meta.url),'utf8'));
  const body={requestId:crypto.randomUUID(),values:{customerName:'Fixture Buyer',email:'buyer@example.invalid',items:[{name:'Engine assembly',sku:'FIX-ENGINE',quantity:2,unitPrice:'1200.10'}],shippingAmount:'120.20',taxAmount:'10.01'}};
  const saved=await f.call('/api/records/orders/create',{method:'POST',body});
  assert.equal(saved.response.status,200);assert.equal(saved.data.record.total_cents,253041);assert.equal(saved.data.record.status,'new');assert.equal(saved.data.record.payment_status,'unpaid');
  const detail=await f.call('/api/records/orders/'+encodeURIComponent(saved.data.recordId)+'?track=0');assert.equal(detail.data.related[0].rows[0].line_cents,240020);
  assert.equal(f.source.prepare('SELECT count(*) n FROM orders').get().n,1);
  assert.equal(f.ops.prepare('SELECT count(*) n FROM ai_jobs').get().n,0);
});

test('reviews routes protect configuration and expose only opted-in public links without staff data or provider calls',async t=>{
  const f=fixture(USERS.admin);t.after(()=>f.close());
  f.ops.exec(readFileSync(new URL('../reviews-schema.sql',import.meta.url),'utf8'));
  const config=await f.call('/api/admin/reviews');assert.equal(config.response.status,200);assert.equal(config.data.connections.length,3);
  const current=config.data.connections.find(item=>item.provider==='trustpilot');
  const body={intent:'configure',requestId:crypto.randomUUID(),provider:'trustpilot',expectedVersion:current.version,values:{listingUrl:'https://www.trustpilot.com/review/example.invalid',reviewUrl:'https://www.trustpilot.com/evaluate/example.invalid',businessUnitId:'111111111111111111111111',placeId:null,listingConfirmed:true,publicEnabled:true,apiEnabled:false}};
  assert.equal((await f.call('/api/admin/reviews',{method:'POST',body,csrf:false})).response.status,403);
  assert.equal((await f.call('/api/admin/reviews',{method:'POST',body,headers:{'content-type':'text/plain'}})).response.status,415);
  assert.equal((await f.call('/api/admin/reviews',{method:'POST',body})).response.status,200);
  f.setSession({user:USERS.sales});assert.equal((await f.call('/api/admin/reviews')).response.status,403);
  assert.equal((await f.call('/api/admin/reviews',{method:'POST',body})).response.status,403);
  const view=await f.call('/api/reviews');assert.equal(view.response.status,200);assert.equal(view.data.feeds.length,0);assert.equal(view.data.connections.find(item=>item.provider==='trustpilot').state,'link_only');
  f.setSession({user:null});const callsBefore=f.calls.length;
  const publicLinks=await f.call('/api/review-links');assert.equal(publicLinks.response.status,200);assert.equal(publicLinks.data.links.length,1);assert.equal(publicLinks.data.links[0].provider,'trustpilot');assert.equal(f.calls.length,callsBefore);
  assert.doesNotMatch(JSON.stringify(publicLinks.data),/actor_|payload_hash|API_KEY|businessUnitId|lastMessage/);
  assert.equal((await f.call('/api/reviews')).response.status,401);
  assert.equal((await f.call('/api/records/orders/create',{method:'POST',body:{requestId:crypto.randomUUID(),values:{}}})).response.status,401);
});

test('valid twenty-line Unicode manual orders fit the bounded UTF-8 request envelope',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());f.ops.exec(readFileSync(new URL('../manual-records-schema.sql',import.meta.url),'utf8'));
  const body={requestId:crypto.randomUUID(),values:{customerName:'測試買家',email:'unicode@example.invalid',items:Array.from({length:20},()=>({name:'引擎'.repeat(100),sku:'零件'.repeat(40),quantity:1,unitPrice:'1.00'})),shippingAmount:'0.00',taxAmount:'0.00',note:'記錄'.repeat(1000)}};
  const bytes=Buffer.byteLength(JSON.stringify(body));assert.ok(bytes>20000&&bytes<65536);
  const saved=await f.call('/api/records/orders/create',{method:'POST',body});assert.equal(saved.response.status,200);assert.equal(saved.data.record.total_cents,2000);
  const oversized={requestId:crypto.randomUUID(),values:{...body.values,note:'大'.repeat(22000)}};
  assert.equal((await f.call('/api/records/orders/create',{method:'POST',body:oversized})).response.status,413);
  assert.equal(f.ops.prepare('SELECT count(*) n FROM ops_manual_records').get().n,1);
});

test('manual reassignment revokes prior owner assistant output, run access, queue rows and counts',async t=>{
  const f=fixture(USERS.sales);t.after(()=>f.close());f.ops.exec(readFileSync(new URL('../manual-records-schema.sql',import.meta.url),'utf8'));
  const saved=(await f.call('/api/records/leads/create',{method:'POST',body:{requestId:crypto.randomUUID(),values:{name:'Scoped Fixture',email:'scoped@example.invalid',partDescription:'Engine'}}})).data;
  f.ops.prepare('INSERT INTO ai_jobs(id,team,module,record_id,owner_id,owner_name,owner_role,status,dedup_key,input_json,result_json,model,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run('scoped-job','sales','leads',saved.recordId,USERS.sales.id,USERS.sales.name,'sales','completed','scoped-dedup','{}',JSON.stringify({summary:'Fixture private manual recommendation'}),'fixture-model','2026-11-28T10:00:00Z');
  assert.equal((await f.call('/api/ai/jobs/scoped-job')).response.status,200);assert.equal((await f.call('/api/ai/jobs')).data.total,1);
  f.setSession({user:USERS.manager});assert.equal((await f.call('/api/records/leads/'+encodeURIComponent(saved.recordId)+'/action',{method:'POST',body:{action:'assign',assignedTo:USERS.staff.id}})).response.status,200);
  f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:true,onOpen:false,maxPerRun:1,maxPerDay:1}));
  f.setSession({user:USERS.sales});
  assert.equal((await f.call('/api/ai/jobs/scoped-job')).response.status,404);
  assert.equal((await f.call('/api/ai/run',{method:'POST',body:{jobId:'scoped-job'}})).response.status,404);
  const list=(await f.call('/api/ai/jobs')).data;assert.equal(list.total,0);assert.equal(list.rows.length,0);
  assert.equal((await f.call('/api/overview')).data.ai.completed,0);
  f.setSession({user:USERS.admin});assert.equal((await f.call('/api/ai/jobs/scoped-job')).response.status,200);
});

test('all public assistant API responses suppress saved answers when their published guidance is withdrawn',async t=>{
 const f=fixture(USERS.sales);t.after(()=>f.close());f.ops.exec(readFileSync(new URL('../knowledge-schema.sql',import.meta.url),'utf8'));
 const articleId=crypto.randomUUID(),values={title:'FAQ: uniquelycited transmission guide',category:'transmissions',partType:'transmission',brand:null,summary:'uniquelycited transmission',content:'WITHDRAWN_ANSWER_FIXTURE: verify the transmission code.',audience:['sales_agent'],sourceLabel:'Synthetic published source'};
 f.ops.prepare('INSERT INTO ops_knowledge_articles(id,status,published_json,revision,created_at,updated_at,published_at) VALUES(?,?,?,?,?,?,?)').run(articleId,'published',JSON.stringify(values),crypto.randomUUID(),'2026-11-28T12:00:00Z','2026-11-28T12:00:00Z','2026-11-28T12:00:00Z');
 f.ops.prepare("UPDATE settings SET value=? WHERE key='automation'").run(JSON.stringify({enabled:true,onOpen:false,maxPerRun:1,maxPerDay:5}));
 f.env.AI={async run(_model,input){const context=JSON.parse(input.messages[1].content);return {response:{summary:context.knowledge[0].content,suggestions:[],draft:'',evidence:['record.status','knowledge.0.content'],limitations:[]}};}};
 const created=await f.call('/api/ai/jobs',{method:'POST',body:{team:'sales',module:'leads',recordId:'lead-1',instruction:'Explain uniquelycited transmission'}});assert.equal(created.response.status,202);const id=created.data.job.id;
 assert.equal((await f.call('/api/ai/run',{method:'POST',body:{jobId:id}})).response.status,200);assert.match(JSON.stringify((await f.call('/api/ai/jobs/'+id)).data.output),/WITHDRAWN_ANSWER_FIXTURE/);
 f.ops.prepare("UPDATE ops_knowledge_articles SET status='unpublished' WHERE id=?").run(articleId);
 for(const path of ['/api/ai/jobs/'+id,'/api/ai/jobs','/api/records/leads/lead-1?track=0']){const result=await f.call(path);assert.equal(result.response.status,200);assert.doesNotMatch(JSON.stringify(result.data),/WITHDRAWN_ANSWER_FIXTURE/);assert.match(JSON.stringify(result.data),/knowledgeNotice/);}
 const repeated=await f.call('/api/ai/run',{method:'POST',body:{jobId:id}});assert.equal(repeated.response.status,200);assert.equal(repeated.data.job.output,null);
});
