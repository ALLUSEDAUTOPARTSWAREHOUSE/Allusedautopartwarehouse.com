const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')
function load(path, dependencies = {}) {
  const module = { exports: {} }
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', output)(name => name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/crm-policy.ts')
const crm = load('lib/crm.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/admin-auth': { getAdminSession: async () => null }, '@/lib/crm-policy': policy })
const http = load('lib/crm-http.ts', { 'server-only': {}, '@/lib/crm': crm })
const key = email => `email:${createHash('md5').update(email).digest('hex')}`
const aliceKey = key('alice@example.test'), otherKey = key('other@example.test')

function fixture() {
  const db = new DatabaseSync(':memory:')
  let clock = Date.parse('2026-11-28T12:00:00Z'), session = { email: ' OWNER@example.test ', source: 'owner' }, failAudit = false, lock = Promise.resolve()
  db.function('test_now', () => new Date(++clock).toISOString())
  db.function('md5', value => createHash('md5').update(String(value)).digest('hex'))
  db.function('regexp_replace', (value, pattern, replacement, flags) => String(value).replace(new RegExp(pattern, flags), replacement))
  db.exec(`CREATE TABLE orders(id TEXT PRIMARY KEY,ordernumber TEXT,status TEXT,customer_name TEXT,customer_email TEXT,customer_phone TEXT,totalamount NUMERIC,createdat TEXT,updatedat TEXT,email_verify_token TEXT,stripe_session_id TEXT);
    CREATE TABLE leads(id INTEGER PRIMARY KEY,full_name TEXT,email TEXT,phone TEXT,status TEXT,quote_amount NUMERIC,year TEXT,make TEXT,model TEXT,part_type TEXT,created_at TEXT,updated_at TEXT,internal_notes TEXT);
    CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    INSERT INTO orders VALUES('order_1','AUA-1','paid','Alice Order','Alice@Example.test','5550101',250,'2026-11-20T10:00:00Z','2026-11-21T10:00:00Z','private-email-token','private-stripe-session'),('order_2','AUA-2','pending','Other Person','other@example.test','5550102',400,'2026-11-20T10:00:00Z','2026-11-22T10:00:00Z',NULL,NULL),('order_blank','AUA-3','pending',NULL,NULL,NULL,0,'2026-11-20T10:00:00Z','2026-11-20T10:00:00Z',NULL,NULL);
    INSERT INTO leads VALUES(1,'Alice Lead','alice@example.test','5550101','quoted',275,'2020','Test','Model','100% Part','2026-11-18T10:00:00Z','2026-11-23T10:00:00Z','private internal text'),(2,'Phone Contact',NULL,'5550103','new',NULL,'2021','Other','Model','100x Part','2026-11-18T10:00:00Z','2026-11-18T10:00:00Z',NULL),(3,'Unknown Contact',NULL,NULL,'new',NULL,NULL,NULL,NULL,NULL,'2026-11-18T10:00:00Z','2026-11-18T10:00:00Z',NULL);
    INSERT INTO staff_members VALUES('sales','Sales Person','sales@example.test','sales_agent','active','limited'),('support','Support Person','support@example.test','support_team','active','limited'),('developer','Developer','dev@example.test','developer_team','active','limited'),('admin','Full Access','full@example.test','support_team','active','all'),('inactive','Inactive','inactive@example.test','sales_agent','inactive','limited');`)
  db.exec(readFileSync('scripts/crm.sql', 'utf8').replace(/public\./g, '').replace(/::jsonb/g, '').replace(/DEFAULT NOW\(\)/gi, 'DEFAULT (test_now())'))
  const calls = [], revalidated = []
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, args, source })
    if (failAudit && sql.includes('INSERT INTO public.crm_events')) throw Error('private-provider-error')
    const binds = []
    // Preserve the real predicates, joins, grouping, pagination and writes.
    // Only PostgreSQL casts/ILIKE/aggregate syntax and row locks are translated.
    const translated = sql.replace(/public\./g, '').replace(/ FOR (UPDATE|SHARE)/g, '')
      .replace(/([A-Za-z_]\w*(?:\.\w+)?|\$\d+)::text/g, 'CAST($1 AS TEXT)')
      .replace(/::(?:text|numeric|timestamptz|int)/g, '')
      .replace(/bool_or\(/g, 'max(').replace(/NOW\(\)/gi, 'test_now()')
      .replace(/ILIKE (\$\d+)/g, 'LIKE $1 ESCAPE char(92)')
      .replace(/\$(\d+)/g, (_, n) => { binds.push(args[Number(n) - 1] ?? null); return '?' })
    try {
      const rows = db.prepare(translated).all(...binds).map(row => ({ ...row }))
      return { rows, rowCount: /^\s*(SELECT|WITH)/i.test(translated) ? rows.length : rows.length || db.prepare('SELECT changes() AS n').get().n }
    } catch (error) {
      if (/UNIQUE constraint/.test(error.message)) error.code = '23505'
      if (/no such table/.test(error.message)) error.code = '42P01'
      if (/no such column/.test(error.message)) error.code = '42703'
      throw error
    }
  }
  const database = { query: (sql, args) => query(sql, args), async connect() {
    let unlock
    return { async query(sql, args) {
      if (sql === 'BEGIN') { const previous = lock; lock = new Promise(resolve => { unlock = resolve }); await previous; db.exec(sql); return { rows: [] } }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') { try { db.exec(sql) } finally { unlock?.(); unlock = null }; return { rows: [] } }
      return query(sql, args, 'client')
    }, release() { unlock?.() } }
  } }
  const service = crm.createCrmService({ database, session: async () => session })
  const dependencies = { 'next/cache': { revalidatePath: path => revalidated.push(path) }, '@/lib/crm': { ...crm, ...service }, '@/lib/crm-http': http }
  return {
    db, calls, revalidated, service,
    route: load('app/api/admin/crm/route.ts', dependencies), detailRoute: load('app/api/admin/crm/contacts/[key]/route.ts', dependencies),
    setSession(value) { session = value }, setFailAudit(value) { failAudit = value },
    events: () => db.prepare('SELECT * FROM crm_events ORDER BY rowid').all(),
    count: table => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n,
  }
}
function request(method, body, origin = 'https://admin.example.test') { return new Request('https://admin.example.test/api/admin/crm', { method, headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) }) }
const makeTask = (extra = {}) => ({ action: 'create_task', task: { contactKey: aliceKey, title: 'Follow up on fitment', ownerId: 'sales', dueAt: '2026-11-27T12:00:00Z', sourceType: 'quote', sourceId: '1', ...extra } })

test('native CRM deduplicates exact source email and reports real source totals with server pagination', async () => {
  const f = fixture(), result = await f.service.getCrmSnapshot({ view: 'contacts', page: 1, pageSize: 2 })
  assert.equal(result.summary.contacts, 5); assert.equal(result.summary.orders, 3); assert.equal(result.summary.leads, 3)
  assert.equal(result.items.length, 2); assert.equal(result.pagination.total, 5); assert.equal(result.pagination.hasMore, true)
  const alice = await f.service.getCrmContact(aliceKey)
  assert.equal(alice.contact.ordersCount, 1); assert.equal(alice.contact.leadsCount, 1); assert.equal(alice.contact.paidTotal, 250)
  assert.equal(alice.orders[0].sourceUrl, '/admin/orders?recordId=order_1'); assert.equal(alice.leads[0].sourceUrl, '/admin/quotes?recordId=1')
  assert.doesNotMatch(JSON.stringify(alice), /private-email-token|private-stripe-session|private internal text/)
  const empty = await f.service.getCrmSnapshot({ page: 9, pageSize: 2 })
  assert.equal(empty.items.length, 0); assert.equal(empty.pagination.total, 5); assert.equal(empty.pagination.hasMore, false)
  f.db.close()
})

test('search treats wildcard text literally and status filters use actual source rows', async () => {
  const f = fixture()
  const exact = await f.service.getCrmSnapshot({ view: 'leads', search: '100%' })
  assert.deepEqual(exact.items.map(row => row.id), ['1'])
  assert.equal((await f.service.getCrmSnapshot({ view: 'orders', status: 'paid' })).items.length, 1)
  assert.deepEqual((await f.service.getCrmSnapshot({ view: 'contacts' })).owners.map(row => row.id).sort(), ['admin', 'sales', 'support'])
  await assert.rejects(f.service.getCrmSnapshot({ pageSize: 500 }), error => error.status === 400)
  f.db.close()
})

test('manual contact creation prevents source duplicates and does not copy or alter orders and leads', async () => {
  const f = fixture()
  await assert.rejects(f.service.createCrmItem({ action: 'create_contact', contact: { name: 'Duplicate', email: 'ALICE@example.test' } }), error => error.code === 'CRM_DUPLICATE')
  await assert.rejects(f.service.createCrmItem({ action: 'create_contact', contact: { name: 'Duplicate Phone', phone: '(555) 0101' } }), error => error.code === 'CRM_DUPLICATE')
  const result = await f.service.createCrmItem({ action: 'create_contact', contact: { name: 'New Manual Contact', email: 'new@example.test', company: 'Example Company' } })
  assert.equal(result.contact.manual, true); assert.equal(result.contact.ordersCount, 0); assert.equal(result.contact.leadsCount, 0)
  assert.equal(f.count('orders'), 3); assert.equal(f.count('leads'), 3); assert.equal(f.count('crm_contacts'), 1)
  assert.equal(f.events()[0].actor_id, 'admin:owner@example.test')
  assert.doesNotMatch(JSON.stringify(f.events()), /New Manual Contact|new@example|Example Company/)
  f.db.close()
})

test('tasks validate active owners and contact/source relation, and their real status changes affect totals', async () => {
  const f = fixture()
  await assert.rejects(f.service.createCrmItem(makeTask({ ownerId: 'developer' })), error => error.code === 'CRM_OWNER_UNAVAILABLE')
  await assert.rejects(f.service.createCrmItem(makeTask({ sourceType: 'order', sourceId: 'order_2' })), error => error.code === 'CRM_SOURCE_MISMATCH')
  const created = await f.service.createCrmItem(makeTask())
  assert.equal(created.task.sourceUrl, '/admin/quotes?recordId=1'); assert.equal(created.task.ownerName, 'Sales Person')
  let overview = await f.service.getCrmSnapshot({ view: 'tasks' })
  assert.equal(overview.summary.openTasks, 1); assert.equal(overview.summary.overdueTasks, 1)
  const saved = await f.service.updateCrmItem({ action: 'update_task', id: created.task.id, patch: { status: 'completed', expectedUpdatedAt: created.task.updatedAt } })
  assert.equal(saved.task.status, 'completed'); assert.ok(saved.task.completedAt)
  overview = await f.service.getCrmSnapshot({ view: 'tasks' })
  assert.equal(overview.summary.openTasks, 0); assert.equal(overview.summary.overdueTasks, 0)
  assert.equal(f.db.prepare('SELECT status FROM leads WHERE id=1').get().status, 'quoted')
  f.db.close()
})

test('task stale guards and missing records reject changes without invented success', async () => {
  const f = fixture(), created = await f.service.createCrmItem(makeTask())
  await f.service.updateCrmItem({ action: 'update_task', id: created.task.id, patch: { title: 'New task title' } })
  await assert.rejects(f.service.updateCrmItem({ action: 'update_task', id: created.task.id, patch: { status: 'completed', expectedUpdatedAt: created.task.updatedAt } }), error => error.status === 409)
  await assert.rejects(f.service.updateCrmItem({ action: 'update_task', id: '00000000-0000-4000-8000-000000000000', patch: { status: 'completed' } }), error => error.status === 404)
  await assert.rejects(f.service.getCrmContact(key('missing@example.test')), error => error.status === 404)
  assert.equal(f.db.prepare('SELECT status FROM crm_tasks WHERE id=?').get(created.task.id).status, 'open')
  f.db.close()
})

test('notes and CRM owners persist with actual actor metadata and never rewrite source assignments', async () => {
  const f = fixture()
  const result = await f.service.createCrmItem({ action: 'add_note', note: { contactKey: aliceKey, body: 'Customer requested a fitment check.' } })
  assert.equal(result.note.authorName, 'owner@example.test')
  await f.service.createCrmItem({ action: 'assign_contact', assignment: { contactKey: aliceKey, ownerId: 'support' } })
  const detail = await f.service.getCrmContact(aliceKey)
  assert.equal(detail.contact.ownerName, 'Support Person'); assert.equal(detail.notes[0].body, 'Customer requested a fitment check.')
  assert.doesNotMatch(JSON.stringify(f.events()), /Customer requested a fitment check/)
  assert.ok(f.calls.filter(call => /INSERT|UPDATE|DELETE/.test(call.sql)).every(call => !/public\.(orders|leads|followup_assignments)\b/.test(call.sql)))
  await f.service.createCrmItem({ action: 'assign_contact', assignment: { contactKey: aliceKey, ownerId: null } })
  assert.equal((await f.service.getCrmContact(aliceKey)).contact.ownerId, null)
  f.db.close()
})

test('audit failure rolls back contacts, notes, tasks, assignments and task edits', async () => {
  const f = fixture(), created = await f.service.createCrmItem(makeTask())
  f.setFailAudit(true)
  for (const input of [
    { action: 'create_contact', contact: { name: 'New Contact', email: 'new@example.test' } },
    { action: 'add_note', note: { contactKey: aliceKey, body: 'Uncommitted note' } },
    makeTask(), { action: 'assign_contact', assignment: { contactKey: aliceKey, ownerId: 'support' } },
  ]) await assert.rejects(f.service.createCrmItem(input), error => error.status === 503 && !error.message.includes('private-provider'))
  await assert.rejects(f.service.updateCrmItem({ action: 'update_task', id: created.task.id, patch: { status: 'completed' } }), error => error.status === 503)
  assert.equal(f.count('crm_contacts'), 0); assert.equal(f.count('crm_notes'), 0); assert.equal(f.count('crm_contact_assignments'), 0); assert.equal(f.count('crm_tasks'), 1)
  assert.equal(f.db.prepare('SELECT status FROM crm_tasks').get().status, 'open'); assert.equal(f.events().length, 1)
  f.db.close()
})

test('contact detail caps history with explicit truncation instead of implying complete unlimited memory', async () => {
  const f = fixture(), insert = f.db.prepare('INSERT INTO crm_notes(id,contact_key,body,author_id,author_name) VALUES(?,?,?,?,?)')
  for (let i = 0; i < 102; i++) insert.run(`note_${i}`, aliceKey, `Note ${i}`, 'admin:owner@example.test', 'Owner')
  const result = await f.service.getCrmContact(aliceKey)
  assert.equal(result.notes.length, 100); assert.equal(result.limits.notes, 100); assert.equal(result.truncated.notes, true)
  f.db.close()
})

test('only current administrators/all-access staff can read CRM and write actor identity cannot be supplied by the client', async () => {
  const f = fixture()
  f.setSession(null)
  await assert.rejects(f.service.getCrmSnapshot(), error => error.status === 401)
  assert.equal(f.calls.length, 0)
  f.setSession({ email: 'sales@example.test', source: 'staff', staffId: 'sales', name: 'Sales Person' })
  await assert.rejects(f.service.getCrmSnapshot(), error => error.code === 'AUTH_REVOKED')
  f.setSession({ email: 'full@example.test', source: 'staff', staffId: 'admin', name: 'Full Access' })
  await f.service.createCrmItem({ action: 'add_note', note: { contactKey: aliceKey, body: 'A verified work note' } })
  assert.equal(f.events()[0].actor_id, 'admin')
  await assert.rejects(f.service.createCrmItem({ action: 'add_note', note: { contactKey: aliceKey, body: 'Forged', actorId: 'someone-else' } }), error => error.status === 400)
  f.db.prepare('UPDATE staff_members SET access_level=? WHERE id=?').run('limited', 'admin')
  await assert.rejects(f.service.getCrmContact(aliceKey), error => error.status === 401)
  f.db.close()
})

test('CRM API checks origin, body size and JSON fields, returns no-store evidence and fails closed on missing migration', async () => {
  const f = fixture()
  assert.equal((await f.route.POST(request('POST', makeTask(), 'https://evil.test'))).status, 403)
  assert.equal((await f.route.POST(request('POST', { action: 'add_note', note: { contactKey: aliceKey, body: 'x'.repeat(17000) } }))).status, 413)
  const saved = await f.route.POST(request('POST', makeTask()))
  assert.equal(saved.status, 201); assert.equal((await saved.json()).success, true); assert.match(saved.headers.get('cache-control'), /no-store/)
  assert.deepEqual(f.revalidated, ['/admin/crm'])
  const detail = await f.detailRoute.GET(new Request('https://admin.example.test/api/admin/crm/contacts/test'), { params: Promise.resolve({ key: aliceKey }) })
  assert.equal(detail.status, 200)
  f.db.exec('DROP TABLE crm_events')
  const failed = await f.route.POST(request('POST', { action: 'add_note', note: { contactKey: aliceKey, body: 'No audit available' } }))
  assert.equal(failed.status, 503); assert.equal((await failed.json()).code, 'CRM_STORAGE_UNAVAILABLE'); assert.equal(f.count('crm_notes'), 0)
  f.db.close()
})
