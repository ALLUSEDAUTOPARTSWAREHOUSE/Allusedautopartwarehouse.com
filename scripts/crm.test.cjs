const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')
const { installCrmSqliteFunctions, prepareCrmSqliteQuery } = require('./test-support/crm-sqlite.cjs')
function load(path, dependencies = {}) {
  const module = { exports: {} }
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', output)(name => name === '@/lib/crm-identity' ? load('lib/crm-identity.ts', { 'server-only': {} }) : name === '@/lib/crm-schedule' ? load('lib/crm-schedule.ts') : name === '@/lib/crm-activity-options' ? load('lib/crm-activity-options.ts') : name === '@/lib/justcall' ? load('lib/justcall.ts') : name === '@/lib/justcall-dialer' ? load('lib/justcall-dialer.ts') : name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/crm-policy.ts')
const crm = load('lib/crm.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/admin-auth': { getAdminSession: async () => null }, '@/lib/staff-auth': { getStaffSession: async () => null }, '@/lib/crm-policy': policy })
const http = load('lib/crm-http.ts', { 'server-only': {}, '@/lib/crm': crm })
const key = email => `email:${createHash('md5').update(email).digest('hex')}`
const aliceKey = key('alice@example.test'), otherKey = key('other@example.test')

function fixture(options = {}) {
  const db = new DatabaseSync(':memory:')
  let clock = Date.parse('2026-11-28T12:00:00Z'), session = { email: ' OWNER@example.test ', source: 'owner', sessionVersion: 0 }, failAudit = false, lock = Promise.resolve(), beforeIdentityLock, loseCommit = false
  installCrmSqliteFunctions(db, () => new Date(++clock).toISOString())
  db.exec(`CREATE TABLE orders(id TEXT PRIMARY KEY,ordernumber TEXT,status TEXT,customer_name TEXT,customer_email TEXT,customer_phone TEXT,totalamount NUMERIC,createdat TEXT,updatedat TEXT,email_verify_token TEXT,stripe_session_id TEXT);
    CREATE TABLE leads(id INTEGER PRIMARY KEY,full_name TEXT,email TEXT,phone TEXT,status TEXT,quote_amount NUMERIC,year TEXT,make TEXT,model TEXT,part_type TEXT,created_at TEXT,updated_at TEXT,internal_notes TEXT);
    CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,session_version INTEGER);
    INSERT INTO staff_credentials VALUES('admin',4);
    CREATE TABLE admin_security_settings(id INTEGER PRIMARY KEY,session_version INTEGER);
    INSERT INTO admin_security_settings VALUES(1,0);
    INSERT INTO orders VALUES('order_1','AUA-1','paid','Alice Order','Alice@Example.test','5550101',250,'2026-11-20T10:00:00Z','2026-11-21T10:00:00Z','private-email-token','private-stripe-session'),('order_2','AUA-2','pending','Other Person','other@example.test','5550102',400,'2026-11-20T10:00:00Z','2026-11-22T10:00:00Z',NULL,NULL),('order_blank','AUA-3','pending',NULL,NULL,NULL,0,'2026-11-20T10:00:00Z','2026-11-20T10:00:00Z',NULL,NULL);
    INSERT INTO leads VALUES(1,'Alice Lead','alice@example.test','5550101','quoted',275,'2020','Test','Model','100% Part','2026-11-18T10:00:00Z','2026-11-23T10:00:00Z','private internal text'),(2,'Phone Contact',NULL,'5550103','new',NULL,'2021','Other','Model','100x Part','2026-11-18T10:00:00Z','2026-11-18T10:00:00Z',NULL),(3,'Unknown Contact',NULL,NULL,'new',NULL,NULL,NULL,NULL,NULL,'2026-11-18T10:00:00Z','2026-11-18T10:00:00Z',NULL);
    INSERT INTO staff_members VALUES('sales','Sales Person','sales@example.test','sales_agent','active','limited'),('support','Support Person','support@example.test','support_team','active','limited'),('developer','Developer','dev@example.test','developer_team','active','limited'),('admin','Full Access','full@example.test','support_team','active','all'),('inactive','Inactive','inactive@example.test','sales_agent','inactive','limited');`)
  db.exec(`CREATE TABLE chat_conversations(id TEXT PRIMARY KEY,customer_name TEXT,customer_email TEXT,status TEXT,last_message_at TEXT,created_at TEXT); CREATE TABLE order_ops_cases(id TEXT PRIMARY KEY,title TEXT,status TEXT,updated_at TEXT,order_id TEXT);`)
  db.exec(readFileSync('scripts/crm-sync.sql', 'utf8').replace(/public\./g, '').replace(/::jsonb/g, '').replace(/DEFAULT NOW\(\)/gi, 'DEFAULT (test_now())'))
  db.exec(readFileSync('scripts/crm.sql', 'utf8').replace(/public\./g, '').replace(/::jsonb/g, '').replace(/DEFAULT NOW\(\)/gi, 'DEFAULT (test_now())'))
  db.exec(readFileSync('scripts/crm-activity.sql', 'utf8').replace(/public\./g, '').replace(/DEFAULT NOW\(\)/gi, 'DEFAULT (test_now())'))
  db.exec(readFileSync('scripts/crm-justcall.sql', 'utf8').replace(/public\./g, '').replace(/CHECK\(\w+ ~ '[^']*'\)/g, '').replace(/DEFAULT NOW\(\)/gi, 'DEFAULT (test_now())'))
  const calls = [], revalidated = []
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, args, source })
    if (sql.includes('pg_advisory_xact_lock')) { await beforeIdentityLock?.(); return { rows: [] } }
    if (failAudit && sql.includes('INSERT INTO public.crm_events')) throw Error('private-provider-error')
    try {
      const { sql: translated, values: binds } = prepareCrmSqliteQuery(db, sql, args)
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
      if (sql === 'COMMIT' || sql === 'ROLLBACK') {
        try { if (unlock) db.exec(sql) } finally { unlock?.(); unlock = null }
        if (sql === 'COMMIT' && loseCommit) { loseCommit = false; throw Error('Commit acknowledgement lost') }
        return { rows: [] }
      }
      return query(sql, args, 'client')
    }, release() { unlock?.() } }
  } }
  const service = crm.createCrmService({ database, session: async () => session, now: () => Date.parse('2026-11-28T12:00:00Z'), environment: options.environment ?? (() => ({})), fetcher: options.fetcher })
  const dependencies = { 'next/cache': { revalidatePath: path => revalidated.push(path) }, '@/lib/crm': { ...crm, ...service }, '@/lib/crm-http': http }
  return {
    db, calls, revalidated, service,
    route: load('app/api/admin/crm/route.ts', dependencies), detailRoute: load('app/api/admin/crm/contacts/[key]/route.ts', dependencies), taskRoute: load('app/api/admin/crm/tasks/[id]/route.ts', dependencies), justcallRoute: load('app/api/admin/crm/contacts/[key]/justcall/route.ts', dependencies),
    setSession(value) { session = value }, setFailAudit(value) { failAudit = value }, setBeforeIdentityLock(value) { beforeIdentityLock = value }, setLoseCommit(value) { loseCommit = value },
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

const manualId = '00000000-0000-4000-8000-000000000010'
const editContact = (value, patch, extra = {}) => ({ action: 'update_contact', id: value.manualId, expectedUpdatedAt: value.manualUpdatedAt, patch, ...extra })
async function newContact(f, fields = {}) {
  return (await f.service.createCrmItem({ action: 'create_contact', contact: { name: 'Manual Customer', email: 'manual@example.test', ...fields } })).contact
}
function seedMixed(f) {
  f.db.prepare('INSERT INTO crm_contacts(id,contact_key,name,email,phone,company,created_by) VALUES(?,?,?,?,?,?,?)').run(manualId, aliceKey, 'Saved Manual Name', 'alice@example.test', null, 'Saved Company', 'admin:owner@example.test')
}
function pauseIdentityLock(f) {
  let entered, release
  const waiting = new Promise(resolve => { entered = resolve }), resume = new Promise(resolve => { release = resolve })
  f.setBeforeIdentityLock(async () => {
    // Model a separately committed revocation while PostgreSQL's advisory lock
    // is pending, so rolling the request back cannot undo that revocation.
    f.db.exec('ROLLBACK'); entered(); await resume; f.db.exec('BEGIN')
  })
  return { waiting, release }
}

test('contact DTO exposes exact editable manual values separately from source fallback fields', async () => {
  const f = fixture(), source = (await f.service.getCrmContact(aliceKey)).contact
  assert.equal(source.origin, 'source'); assert.equal(source.manualId, null); assert.equal(source.manualValues, null)
  seedMixed(f)
  const mixed = (await f.service.getCrmContact(aliceKey)).contact
  assert.equal(mixed.origin, 'mixed'); assert.equal(mixed.manualId, manualId)
  assert.equal(mixed.phone, '5550101'); assert.equal(mixed.manualValues.phone, null)
  assert.equal(mixed.manualValues.name, 'Saved Manual Name'); assert.equal(mixed.manualValues.updatedAt, mixed.manualUpdatedAt)
  assert.match(mixed.manualUpdatedAt, /\.\d{6}Z$/)
  const index = await f.service.getCrmSnapshot({ search: 'Saved Manual Name' })
  assert.deepEqual(index.items[0].manualValues, mixed.manualValues)
  assert.equal((await newContact(f)).origin, 'manual')
  f.db.close()
})

test('manual contact edits preserve immutable identity, notes, tasks, owner and source commerce data', async () => {
  const f = fixture(), value = await newContact(f)
  const sources = JSON.stringify({ orders: f.db.prepare('SELECT * FROM orders').all(), leads: f.db.prepare('SELECT * FROM leads').all() })
  await f.service.createCrmItem({ action: 'add_note', note: { contactKey: value.key, body: 'Existing customer history' } })
  await f.service.createCrmItem({ action: 'assign_contact', assignment: { contactKey: value.key, ownerId: 'sales' } })
  const created = await f.service.createCrmItem({ action: 'create_task', task: { contactKey: value.key, title: 'Confirm requested part', ownerId: 'sales' } })
  const result = await f.service.updateCrmItem(editContact(value, { name: 'Corrected Name', email: 'corrected@example.test', phone: '(555) 0199', company: 'Corrected Company' }))
  assert.equal(result.changed, true); assert.equal(result.rekeyed, false); assert.equal(result.sourceRecordsChanged, false)
  assert.equal(result.contact.key, value.key); assert.equal(result.manual.id, value.manualId)
  assert.equal(result.manual.email, 'corrected@example.test'); assert.notEqual(result.manual.updatedAt, value.manualUpdatedAt)
  const detail = await f.service.getCrmContact(value.key)
  assert.equal(detail.notes[0].body, 'Existing customer history'); assert.equal(detail.tasks[0].id, created.task.id); assert.equal(detail.contact.ownerId, 'sales')
  assert.equal(f.db.prepare('SELECT contact_key FROM crm_contacts').get().contact_key, value.key)
  assert.equal(JSON.stringify({ orders: f.db.prepare('SELECT * FROM orders').all(), leads: f.db.prepare('SELECT * FROM leads').all() }), sources)
  const event = f.events().find(row => row.action === 'contact_updated')
  assert.deepEqual(JSON.parse(event.detail), { changedFields: ['name', 'email', 'phone', 'company'], sourceRecordsChanged: false, rekeyed: false })
  assert.doesNotMatch(JSON.stringify(event), /Corrected Name|corrected@example|Corrected Company|555/)
  const unchanged = await f.service.updateCrmItem(editContact(result.contact, { name: 'Corrected Name' }))
  assert.equal(unchanged.changed, false); assert.equal(unchanged.manual.updatedAt, result.manual.updatedAt)
  assert.equal(f.events().filter(row => row.action === 'contact_updated').length, 1)
  f.db.close()
})

test('contact updates reject derived records, unknown fields, missing versions and unreachable identities', async () => {
  const f = fixture(), value = await newContact(f)
  const attempts = [
    editContact(value, { name: 'Bad', sourceType: 'order' }),
    editContact(value, { email: '' }),
    editContact(value, { phone: '123' }),
    editContact(value, {}, { expectedUpdatedAt: value.manualUpdatedAt }),
    { action: 'update_contact', id: value.manualId, patch: { name: 'No version' } },
    editContact(value, { name: 'Bad' }, { contactKey: otherKey }),
  ]
  for (const input of attempts) await assert.rejects(f.service.updateCrmItem(input), error => error.status === 400)
  await assert.rejects(f.service.updateCrmItem(editContact(value, { name: 'Derived' }, { id: '00000000-0000-4000-8000-000000000099' })), error => error.status === 404)
  assert.equal(f.db.prepare('SELECT name FROM crm_contacts').get().name, 'Manual Customer')
  f.db.close()
})

test('microsecond contact versions reject stale changes and concurrent edits cannot overwrite a winner', async () => {
  const f = fixture(), value = await newContact(f)
  f.db.prepare('UPDATE crm_contacts SET updated_at=? WHERE id=?').run('2026-11-28T12:00:00.123456Z', value.manualId)
  const latest = (await f.service.getCrmContact(value.key)).contact
  await assert.rejects(f.service.updateCrmItem(editContact(latest, { name: 'Stale within a millisecond' }, { expectedUpdatedAt: '2026-11-28T12:00:00.123455Z' })), error => error.code === 'CRM_CONTACT_STALE')
  const outcomes = await Promise.allSettled([
    f.service.updateCrmItem(editContact(latest, { name: 'First editor' })),
    f.service.updateCrmItem(editContact(latest, { name: 'Second editor' })),
  ])
  assert.equal(outcomes.filter(item => item.status === 'fulfilled').length, 1)
  assert.equal(outcomes.find(item => item.status === 'rejected').reason.code, 'CRM_CONTACT_STALE')
  assert.equal(f.events().filter(row => row.action === 'contact_updated').length, 1)
  f.db.close()
})

test('changed contact identity cannot claim another source/manual customer or a reserved historical key', async () => {
  const f = fixture(), value = await newContact(f)
  for (const patch of [{ email: 'ALICE@example.test' }, { phone: '(555) 0102' }]) await assert.rejects(f.service.updateCrmItem(editContact(value, patch)), error => error.code === 'CRM_IDENTITY_CONFLICT')
  const other = await newContact(f, { email: 'separate@example.test' })
  const corrected = await f.service.updateCrmItem(editContact(other, { email: 'renamed@example.test' }))
  assert.equal(corrected.contact.key, other.key)
  await assert.rejects(f.service.updateCrmItem(editContact(value, { email: 'separate@example.test' })), error => error.code === 'CRM_IDENTITY_CONFLICT')
  await assert.rejects(f.service.updateCrmItem(editContact(value, { email: 'renamed@example.test' })), error => error.code === 'CRM_IDENTITY_CONFLICT')
  seedMixed(f)
  const mixed = (await f.service.getCrmContact(aliceKey)).contact
  const result = await f.service.updateCrmItem(editContact(mixed, { phone: '(555) 0101' }))
  assert.equal(result.manual.phone, '(555) 0101'); assert.equal(result.contact.ordersCount, 1)
  f.db.close()
})

test('manual create and edit serialize identity claims under the same matcher lock', async () => {
  const f = fixture(), value = await newContact(f), start = f.calls.length
  const results = await Promise.allSettled([
    f.service.updateCrmItem(editContact(value, { email: 'claimed@example.test' })),
    newContact(f, { email: 'claimed@example.test' }),
  ])
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 1)
  assert.ok(['CRM_IDENTITY_CONFLICT', 'CRM_DUPLICATE'].includes(results.find(item => item.status === 'rejected').reason.code))
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM crm_contacts WHERE email=?').get('claimed@example.test').n, 1)
  const calls = f.calls.slice(start)
  assert.equal(calls.filter(call => call.sql.includes("hashtextextended('auapw-crm-sync'")).length, 2)
  assert.ok(calls.findIndex(call => call.sql.includes('pg_advisory_xact_lock')) < calls.findIndex(call => call.sql.includes('FROM public.admin_security_settings')))
  f.db.close()
})

test('a contact edit rolls back on audit failure and a lost acknowledgement does not duplicate the saved update', async () => {
  const f = fixture(), value = await newContact(f)
  f.setFailAudit(true)
  await assert.rejects(f.service.updateCrmItem(editContact(value, { name: 'Must roll back' })), error => error.status === 503)
  assert.equal(f.db.prepare('SELECT name FROM crm_contacts').get().name, 'Manual Customer')
  assert.equal((await f.service.getCrmContact(value.key)).contact.manualUpdatedAt, value.manualUpdatedAt)
  f.setFailAudit(false); f.setLoseCommit(true)
  const input = editContact(value, { name: 'Saved once' })
  await assert.rejects(f.service.updateCrmItem(input), error => error.code === 'CRM_SAVE_UNCERTAIN')
  assert.equal(f.db.prepare('SELECT name FROM crm_contacts').get().name, 'Saved once')
  await assert.rejects(f.service.updateCrmItem(input), error => error.code === 'CRM_CONTACT_STALE')
  assert.equal(f.events().filter(row => row.action === 'contact_updated').length, 1)
  f.db.close()
})

test('owner credential revocation while waiting for the identity lock prevents all contact writes', async () => {
  for (const operation of ['create', 'update']) {
    const f = fixture(), value = await newContact(f), gate = pauseIdentityLock(f)
    const action = operation === 'create' ? newContact(f, { email: 'late@example.test' }) : f.service.updateCrmItem(editContact(value, { name: 'Unauthorized late edit' }))
    const check = assert.rejects(action, error => error.code === 'AUTH_REVOKED')
    await gate.waiting; f.db.exec('UPDATE admin_security_settings SET session_version=1 WHERE id=1'); gate.release(); await check
    assert.equal(f.count('crm_contacts'), 1); assert.equal(f.db.prepare('SELECT name FROM crm_contacts').get().name, 'Manual Customer')
    assert.equal(f.db.prepare('SELECT session_version FROM admin_security_settings').get().session_version, 1)
    assert.equal(f.events().length, 1); f.db.close()
  }
})

test('individual administrator edits require live matching role, grant, status and credential version after waiting', async () => {
  for (const sql of ["UPDATE staff_members SET access_level='limited' WHERE id='admin'", "UPDATE staff_members SET status='inactive' WHERE id='admin'", "UPDATE staff_members SET role='sales_agent' WHERE id='admin'", "UPDATE staff_credentials SET session_version=5 WHERE staff_id='admin'"]) {
    const f = fixture(), value = await newContact(f)
    f.setSession({ email: 'full@example.test', source: 'staff', staffId: 'admin', staffRole: 'support_team', sessionVersion: 4, name: 'Old Name' })
    const gate = pauseIdentityLock(f), action = f.service.updateCrmItem(editContact(value, { name: 'Unauthorized staff edit' }))
    const check = assert.rejects(action, error => error.code === 'AUTH_REVOKED')
    await gate.waiting; f.db.exec(sql); gate.release(); await check
    assert.equal(f.db.prepare('SELECT name FROM crm_contacts').get().name, 'Manual Customer'); assert.equal(f.events().length, 1)
    f.db.close()
  }
  const f = fixture(), value = await newContact(f)
  f.setSession({ email: 'full@example.test', source: 'staff', staffId: 'admin', staffRole: 'support_team', sessionVersion: 4, name: 'Old Name' })
  await f.service.updateCrmItem(editContact(value, { name: 'Authorized staff edit' }))
  assert.equal(f.events().at(-1).actor_id, 'admin'); assert.equal(f.events().at(-1).actor_name, 'Full Access')
  f.setSession({ email: 'owner@example.test', source: 'owner' })
  await assert.rejects(f.service.updateCrmItem(editContact(value, { name: 'Missing metadata' })), error => error.code === 'AUTH_REVOKED')
  f.db.close()
})

test('exact task API opens only its own UUID, preserves scope and never falls back to another row', async () => {
  const f = fixture(), first = await f.service.createCrmItem(makeTask()), second = await f.service.createCrmItem(makeTask({ title: 'Second exact task', sourceType: 'order', sourceId: 'order_1' }))
  const get = (id, scope = 'operational') => f.taskRoute.GET(new Request(`https://admin.example.test/api/admin/crm/tasks/${id}?scope=${scope}`), { params: Promise.resolve({ id }) })
  const response = await get(second.task.id), value = await response.json()
  assert.equal(response.status, 200); assert.match(response.headers.get('cache-control'), /no-store/)
  assert.equal(value.task.id, second.task.id); assert.equal(value.task.title, 'Second exact task'); assert.equal(value.scope, 'operational'); assert.ok(value.checkedAt)
  assert.equal((await get('00000000-0000-4000-8000-000000000099')).status, 404)
  assert.equal((await get('not-a-task-id')).status, 400); assert.equal((await get(first.task.id, 'invalid')).status, 400)
  f.db.prepare('INSERT INTO crm_record_classifications(record_type,record_id,is_test,reason,updated_by) VALUES(?,?,?,?,?)').run('order', 'order_1', 1, 'Explicit test classification', 'admin:owner@example.test')
  assert.equal((await get(second.task.id)).status, 404); assert.equal((await get(second.task.id, 'test')).status, 200)
  assert.equal((await get(first.task.id)).status, 200)
  f.setSession(null); assert.equal((await get(first.task.id)).status, 401)
  f.db.close()
})

test('contact PATCH uses strict same-origin JSON and returns the saved source distinction', async () => {
  const f = fixture(), value = await newContact(f), input = editContact(value, { company: 'Updated company' })
  assert.equal((await f.route.PATCH(request('PATCH', input, 'https://evil.test'))).status, 403)
  const response = await f.route.PATCH(request('PATCH', input)), result = await response.json()
  assert.equal(response.status, 200); assert.equal(result.manual.company, 'Updated company'); assert.equal(result.rekeyed, false); assert.equal(result.sourceRecordsChanged, false)
  assert.equal((await f.route.PATCH(request('PATCH', input))).status, 409)
  assert.deepEqual(f.revalidated, ['/admin/crm'])
  f.db.close()
})

const schedule = load('lib/crm-schedule.ts')
const NOW = Date.parse('2026-11-28T12:00:00Z')
const callbackIn = (preset, extra = {}) => ({ schedule: { preset, timezone: 'America/New_York', ...extra }, ownerId: 'sales' })

test('callback schedules resolve presets, tomorrow and custom local times to UTC in an explicit timezone', () => {
  assert.equal(schedule.resolveCrmSchedule({ preset: 'm15', timezone: 'Asia/Kolkata' }, NOW).dueAt, '2026-11-28T12:15:00.000Z')
  assert.equal(schedule.resolveCrmSchedule({ preset: 'm120', timezone: 'UTC' }, NOW).dueAt, '2026-11-28T14:00:00.000Z')
  // 12:00 UTC is 07:00 in New York and 17:30 in Kolkata; "tomorrow" is the next local day at 10:00.
  assert.equal(schedule.resolveCrmSchedule({ preset: 'tomorrow', timezone: 'America/New_York' }, NOW).dueAt, '2026-11-29T15:00:00.000Z')
  assert.equal(schedule.resolveCrmSchedule({ preset: 'tomorrow', timezone: 'Asia/Kolkata' }, NOW).dueAt, '2026-11-29T04:30:00.000Z')
  assert.equal(schedule.resolveCrmSchedule({ preset: 'custom', timezone: 'America/New_York', localDateTime: '2026-12-01T09:30' }, NOW).dueAt, '2026-12-01T14:30:00.000Z')
  // Summer time applies on the date chosen, not today's offset.
  assert.equal(schedule.resolveCrmSchedule({ preset: 'custom', timezone: 'America/New_York', localDateTime: '2027-07-01T09:30' }, NOW).dueAt, '2027-07-01T13:30:00.000Z')
  for (const bad of [
    { preset: 'm45', timezone: 'UTC' }, { preset: 'm15', timezone: 'Mars/Olympus' }, { preset: 'm15', timezone: '' },
    { preset: 'custom', timezone: 'UTC', localDateTime: '2026-11-27T09:00' }, { preset: 'custom', timezone: 'UTC', localDateTime: '2026-02-30T09:00' },
    { preset: 'custom', timezone: 'UTC', localDateTime: '2028-01-01T09:00' }, { preset: 'custom', timezone: 'America/New_York', localDateTime: '2027-03-14T02:30' },
    { preset: 'm15', timezone: 'UTC', localDateTime: '2026-12-01T09:00' },
  ]) assert.throws(() => schedule.resolveCrmSchedule(bad, NOW), schedule.CrmScheduleError, JSON.stringify(bad))
  assert.throws(() => schedule.resolveCrmSchedule({ preset: 'custom', timezone: 'UTC', localDateTime: '2026-12-01T09:00' }, NOW, { allowCustom: false }), /Snooze/)
})

test('tags are shared by name, applied once per contact, filter the contact index and keep an add/remove history', async () => {
  const f = fixture()
  const first = await f.service.createCrmItem({ action: 'add_tag', tag: { contactKey: aliceKey, label: '  Hot   lead ' } })
  assert.equal(first.tag.label, 'Hot lead'); assert.equal(first.created, true)
  await assert.rejects(f.service.createCrmItem({ action: 'add_tag', tag: { contactKey: aliceKey, label: 'HOT LEAD' } }), error => error.code === 'CRM_TAG_EXISTS' && error.status === 409)
  const reused = await f.service.createCrmItem({ action: 'add_tag', tag: { contactKey: otherKey, label: 'hot lead' } })
  assert.equal(reused.tag.id, first.tag.id); assert.equal(reused.created, false); assert.equal(f.count('crm_tags'), 1)
  await f.service.createCrmItem({ action: 'add_tag', tag: { contactKey: aliceKey, label: 'Engine' } })
  for (const label of ['', '!bad', 'x'.repeat(41)]) await assert.rejects(f.service.createCrmItem({ action: 'add_tag', tag: { contactKey: aliceKey, label } }), error => error.status === 400)

  const index = await f.service.getCrmSnapshot({ view: 'contacts' })
  assert.deepEqual(index.tags.map(item => [item.label, item.contacts]), [['Engine', 1], ['Hot lead', 2]])
  const engine = index.tags.find(item => item.label === 'Engine')
  const filtered = await f.service.getCrmSnapshot({ view: 'contacts', tag: engine.id })
  assert.deepEqual(filtered.items.map(item => item.key), [aliceKey]); assert.equal(filtered.pagination.total, 1); assert.equal(filtered.tag, engine.id)
  await assert.rejects(f.service.getCrmSnapshot({ view: 'contacts', tag: 'not-a-uuid' }), error => error.status === 400)

  await f.service.createCrmItem({ action: 'remove_tag', tag: { contactKey: aliceKey, tagId: first.tag.id } })
  await assert.rejects(f.service.createCrmItem({ action: 'remove_tag', tag: { contactKey: aliceKey, tagId: first.tag.id } }), error => error.code === 'CRM_TAG_NOT_FOUND')
  const detail = await f.service.getCrmContact(aliceKey)
  assert.deepEqual(detail.tags.map(item => item.label), ['Engine'])
  assert.deepEqual(detail.tagHistory.map(item => [item.tagLabel, item.action]).sort(), [['Engine', 'added'], ['Hot lead', 'added'], ['Hot lead', 'removed']])
  assert.deepEqual(f.events().map(event => event.action), ['tag_added', 'tag_added', 'tag_added', 'tag_removed'])
  f.db.close()
})

test('the shared tag list is capped so a typo cannot grow it without bound', async () => {
  const f = fixture(), insert = f.db.prepare('INSERT INTO crm_tags(id,label,label_key,created_by) VALUES(?,?,?,?)')
  for (let i = 0; i < 200; i++) insert.run(`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, `Tag ${i}`, `tag ${i}`, 'admin:owner@example.test')
  await assert.rejects(f.service.createCrmItem({ action: 'add_tag', tag: { contactKey: aliceKey, label: 'One more' } }), error => error.code === 'CRM_TAG_LIMIT')
  assert.equal((await f.service.createCrmItem({ action: 'add_tag', tag: { contactKey: aliceKey, label: 'tag 7' } })).created, false)
  f.db.close()
})

test('call outcomes are recorded with notes, and a callback becomes an owned follow-up with its timezone in history', async () => {
  const f = fixture()
  const plain = await f.service.createCrmItem({ action: 'log_call', call: { contactKey: aliceKey, disposition: 'no_answer', note: 'Rang twice.\nNo voicemail box.' } })
  assert.equal(plain.call.dispositionLabel, 'No answer'); assert.equal(plain.call.note, 'Rang twice.\nNo voicemail box.'); assert.equal(plain.task, null)
  await assert.rejects(f.service.createCrmItem({ action: 'log_call', call: { contactKey: aliceKey, disposition: 'callback', note: '' } }), error => error.status === 400)
  await assert.rejects(f.service.createCrmItem({ action: 'log_call', call: { contactKey: aliceKey, disposition: 'emailed' } }), error => error.status === 400)
  await assert.rejects(f.service.createCrmItem({ action: 'log_call', call: { contactKey: aliceKey, disposition: 'callback', callback: callbackIn('custom', { localDateTime: '2026-11-01T09:00' }) } }), error => error.code === 'CRM_SCHEDULE_INVALID')
  await assert.rejects(f.service.createCrmItem({ action: 'log_call', call: { contactKey: aliceKey, disposition: 'callback', callback: { ...callbackIn('m60'), ownerId: 'developer' } } }), error => error.code === 'CRM_OWNER_UNAVAILABLE')
  assert.equal(f.count('crm_calls'), 1); assert.equal(f.count('crm_tasks'), 0)

  const booked = await f.service.createCrmItem({ action: 'log_call', call: { contactKey: aliceKey, disposition: 'callback', note: 'Call after work', callback: callbackIn('tomorrow') } })
  assert.equal(booked.task.dueAt, '2026-11-29T15:00:00.000Z'); assert.equal(booked.task.ownerName, 'Sales Person'); assert.equal(booked.task.title, 'Call back Alice Order')
  assert.equal(booked.call.callbackTaskId, booked.task.id)
  const detail = await f.service.getCrmContact(aliceKey)
  assert.deepEqual(detail.calls.map(item => item.disposition).sort(), ['callback', 'no_answer'])
  assert.deepEqual(detail.taskHistory.map(item => [item.action, item.toDueAt, item.timezone]), [['created', '2026-11-29T15:00:00.000Z', 'America/New_York']])
  const logged = f.events().filter(event => event.action === 'call_logged').map(event => JSON.parse(event.detail))
  assert.ok(logged.every(detail => detail.customerContacted === false)); assert.doesNotMatch(JSON.stringify(f.events()), /Call after work/)
  assert.ok(f.calls.filter(call => /INSERT|UPDATE|DELETE/.test(call.sql)).every(call => !/public\.(orders|leads)\b/.test(call.sql)))
  f.db.close()
})

test('snooze moves only open follow-ups by preset, checks the loaded version and records the move', async () => {
  const f = fixture(), created = await f.service.createCrmItem(makeTask())
  const snoozed = await f.service.updateCrmItem({ action: 'snooze_task', id: created.task.id, expectedUpdatedAt: created.task.updatedAt, schedule: { preset: 'm30', timezone: 'UTC' } })
  assert.equal(snoozed.task.dueAt, '2026-11-28T12:30:00.000Z')
  await assert.rejects(f.service.updateCrmItem({ action: 'snooze_task', id: created.task.id, expectedUpdatedAt: created.task.updatedAt, schedule: { preset: 'm30', timezone: 'UTC' } }), error => error.code === 'CRM_TASK_STALE')
  await assert.rejects(f.service.updateCrmItem({ action: 'snooze_task', id: created.task.id, expectedUpdatedAt: snoozed.task.updatedAt, schedule: { preset: 'custom', timezone: 'UTC', localDateTime: '2026-12-01T09:00' } }), error => error.status === 400)
  const done = await f.service.updateCrmItem({ action: 'update_task', id: created.task.id, patch: { status: 'completed', expectedUpdatedAt: snoozed.task.updatedAt } })
  await assert.rejects(f.service.updateCrmItem({ action: 'snooze_task', id: created.task.id, expectedUpdatedAt: done.task.updatedAt, schedule: { preset: 'm15', timezone: 'UTC' } }), error => error.code === 'CRM_TASK_CLOSED')
  const reopened = await f.service.updateCrmItem({ action: 'update_task', id: created.task.id, patch: { status: 'open', expectedUpdatedAt: done.task.updatedAt } })
  await f.service.updateCrmItem({ action: 'update_task', id: created.task.id, patch: { dueAt: '2026-12-02T15:00:00.000Z', expectedUpdatedAt: reopened.task.updatedAt } })
  const history = (await f.service.getCrmContact(aliceKey)).taskHistory.slice().reverse()
  assert.deepEqual(history.map(item => item.action), ['created', 'snoozed', 'completed', 'reopened', 'rescheduled'])
  assert.deepEqual([history[1].fromDueAt, history[1].toDueAt, history[1].timezone], ['2026-11-27T12:00:00.000Z', '2026-11-28T12:30:00.000Z', 'UTC'])
  f.db.close()
})

test('call outcomes and schedule presets are listed identically for validation, scheduling and display', () => {
  const options = load('lib/crm-activity-options.ts')
  assert.deepEqual([...policy.CRM_CALL_DISPOSITION_KEYS], Object.keys(options.CRM_CALL_DISPOSITIONS))
  assert.deepEqual([...policy.CRM_SCHEDULE_PRESET_KEYS], [...schedule.CRM_SCHEDULE_PRESETS])
  assert.deepEqual([...policy.CRM_SCHEDULE_PRESET_KEYS], Object.keys(options.CRM_SCHEDULE_LABELS))
  assert.deepEqual([...policy.CRM_SNOOZE_PRESET_KEYS], [...schedule.CRM_SNOOZE_PRESETS])
})

test('task history names status moves before due-time moves', () => {
  const at = '2026-11-28T12:00:00Z'
  assert.equal(crm.crmTaskHistoryAction({ status: 'open', dueAt: at }, { status: 'completed', dueAt: '2026-11-29T12:00:00Z' }), 'completed')
  assert.equal(crm.crmTaskHistoryAction({ status: 'open', dueAt: at }, { status: 'cancelled', dueAt: at }), 'cancelled')
  assert.equal(crm.crmTaskHistoryAction({ status: 'completed', dueAt: at }, { status: 'in_progress', dueAt: at }), 'reopened')
  assert.equal(crm.crmTaskHistoryAction({ status: 'open', dueAt: at }, { status: 'in_progress', dueAt: at }), 'updated')
  assert.equal(crm.crmTaskHistoryAction({ status: 'open', dueAt: null }, { status: 'open', dueAt: at }), 'rescheduled')
  assert.equal(crm.crmTaskHistoryAction({ status: 'open', dueAt: at }, { status: 'open', dueAt: '2026-11-28T12:00:00.000Z' }), 'updated')
})

test('audit failure rolls back tag, call, callback and snooze writes together', async () => {
  const f = fixture(), created = await f.service.createCrmItem(makeTask())
  f.setFailAudit(true)
  for (const input of [
    { action: 'add_tag', tag: { contactKey: aliceKey, label: 'Rolled back' } },
    { action: 'log_call', call: { contactKey: aliceKey, disposition: 'callback', callback: callbackIn('m60') } },
  ]) await assert.rejects(f.service.createCrmItem(input), error => error.status === 503)
  await assert.rejects(f.service.updateCrmItem({ action: 'snooze_task', id: created.task.id, expectedUpdatedAt: created.task.updatedAt, schedule: { preset: 'm15', timezone: 'UTC' } }), error => error.status === 503)
  for (const table of ['crm_tags', 'crm_contact_tags', 'crm_tag_history', 'crm_calls']) assert.equal(f.count(table), 0, table)
  assert.equal(f.count('crm_tasks'), 1); assert.equal(f.count('crm_task_history'), 1)
  assert.equal(f.db.prepare('SELECT due_at FROM crm_tasks').get().due_at, '2026-11-27T12:00:00Z')
  f.db.close()
})

test('before the activity migration the CRM loads, existing task work still saves, and new activity writes fail closed', async () => {
  const f = fixture()
  for (const table of ['crm_contact_tags', 'crm_tags', 'crm_tag_history', 'crm_calls', 'crm_task_history']) f.db.exec(`DROP TABLE ${table}`)
  const index = await f.service.getCrmSnapshot({ view: 'contacts' })
  assert.deepEqual(index.tags, []); assert.ok(index.items.length > 0)
  const detail = await f.service.getCrmContact(aliceKey)
  assert.deepEqual([detail.tags, detail.calls, detail.taskHistory, detail.tagHistory], [[], [], [], []])
  await assert.rejects(f.service.createCrmItem({ action: 'add_tag', tag: { contactKey: aliceKey, label: 'Needs migration' } }), error => error.code === 'CRM_STORAGE_UNAVAILABLE')
  const created = await f.service.createCrmItem(makeTask())
  const done = await f.service.updateCrmItem({ action: 'update_task', id: created.task.id, patch: { status: 'completed', expectedUpdatedAt: created.task.updatedAt } })
  assert.equal(done.task.status, 'completed')
  assert.deepEqual(f.db.prepare("SELECT action FROM crm_events WHERE entity_id=? ORDER BY created_at").all(created.task.id).map(row => row.action), ['task_created', 'task_updated'])
  await assert.rejects(f.service.createCrmItem({ action: 'log_call', call: { contactKey: aliceKey, disposition: 'answered' } }), error => error.code === 'CRM_STORAGE_UNAVAILABLE')
  const open = await f.service.createCrmItem(makeTask({ title: 'Still open' }))
  await assert.rejects(f.service.updateCrmItem({ action: 'snooze_task', id: open.task.id, expectedUpdatedAt: open.task.updatedAt, schedule: { preset: 'm15', timezone: 'UTC' } }), error => error.code === 'CRM_STORAGE_UNAVAILABLE')
  assert.equal(f.db.prepare('SELECT due_at FROM crm_tasks WHERE id=?').get(open.task.id).due_at, '2026-11-27T12:00:00Z')
  f.db.close()
})

const justcallDialer = load('lib/justcall-dialer.ts')
const justcall = load('lib/justcall.ts', { '@/lib/justcall-dialer': justcallDialer })
const credentials = { JUSTCALL_API_KEY: 'test-key', JUSTCALL_API_SECRET: 'test-secret' }
const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const jcCall = (id, number, extra = {}) => ({ id, contact_number: number, agent_name: 'Agent One', agent_email: 'Agent@Example.test', justcall_number: '+18005550000', call_date: '2026-11-27', call_time: '15:04:05', call_info: { direction: 'Outgoing', type: 'Answered', disposition: 'Sales: Follow Up', notes: 'private agent notes', recording: 'https://example.test/recording.mp3' }, call_duration: { total_duration: 125 }, ...extra })
function fakeJustCall(pages) {
  const requests = []
  const fetcher = async (url, init) => {
    requests.push({ url: new URL(url), init })
    const target = new URL(url), page = pages[`${target.searchParams.get('contact_number')}:${target.searchParams.get('page')}`]
    if (typeof page === 'function') return page()
    return jsonResponse(page ?? { status: 'success', data: [], next_page_link: null })
  }
  return { fetcher, requests }
}
const usePhone = (f, phone) => f.db.exec(`UPDATE orders SET customer_phone='${phone}' WHERE id='order_1'; UPDATE leads SET phone='${phone}' WHERE id=1`)

test('JustCall numbers carry a country code and the dialer link only pre-fills the number', () => {
  assert.equal(justcallDialer.justCallNumber('(555) 010-1234'), '15550101234')
  assert.equal(justcallDialer.justCallNumber('+44 20 7946 0958'), '442079460958')
  for (const value of ['5550101', '0044 20 7946 0958', '', null, '1234567890123456']) assert.equal(justcallDialer.justCallNumber(value), null)
  assert.equal(justcallDialer.justCallDialerUrl('555-010-1234'), 'https://app.justcall.io/dialer?numbers=%2B15550101234')
  assert.equal(justcallDialer.justCallDialerUrl('5550101'), null)
})

test('the JustCall client follows next-page links, reports incomplete history and leaves out notes and recordings', async () => {
  const { fetcher, requests } = fakeJustCall({
    '15550101234:1': { status: 'success', data: [jcCall(30, '+1 555 010 1234'), jcCall(29, '15550101234')], next_page_link: 'https://api.justcall.io/v2.1/calls?page=2&last_call_id_fetched=29' },
    '15550101234:2': { status: 'success', data: [jcCall(28, '15550101234')], next_page_link: 'https://api.justcall.io/v2.1/calls?page=3&last_call_id_fetched=28' },
  })
  const result = await justcall.listJustCallCallsForNumber({ credentials: justcall.justCallCredentials(credentials), number: '15550101234', fetcher })
  assert.equal(result.complete, false)
  assert.deepEqual(result.calls.map(item => item.id), ['30', '29', '28'])
  assert.deepEqual(result.calls[0], { id: '30', contactNumber: '15550101234', direction: 'outgoing', callType: 'Answered', disposition: 'Sales: Follow Up', agentName: 'Agent One', agentEmail: 'agent@example.test', lineNumber: '+18005550000', calledAt: '2026-11-27T15:04:05Z', durationSeconds: 125 })
  assert.equal(requests[0].init.headers.Authorization, 'test-key:test-secret')
  assert.equal(requests[0].init.redirect, 'error')
  assert.equal(requests[0].url.searchParams.get('contact_number'), '15550101234')
  assert.equal(requests[1].url.searchParams.get('last_call_id_fetched'), '29')
  const last = fakeJustCall({ '15550101234:1': { status: 'success', data: [jcCall(5, '15550101234')], next_page_link: null } })
  assert.equal((await justcall.listJustCallCallsForNumber({ credentials: justcall.justCallCredentials(credentials), number: '15550101234', fetcher: last.fetcher })).complete, true)
  const offsite = fakeJustCall({ '15550101234:1': { status: 'success', data: [], next_page_link: 'https://elsewhere.example.test/v2.1/calls?page=2' } })
  assert.equal((await justcall.listJustCallCallsForNumber({ credentials: justcall.justCallCredentials(credentials), number: '15550101234', fetcher: offsite.fetcher })).complete, false)
  assert.equal(offsite.requests.length, 1)
})

test('JustCall failures are reported by kind and never as an empty history', async () => {
  const creds = justcall.justCallCredentials(credentials)
  const cases = [
    [() => jsonResponse({ message: 'bad key' }, 401), 'forbidden'],
    [() => jsonResponse({ message: 'slow down' }, 429), 'rate_limited'],
    [() => new Response('<html>down</html>', { status: 200, headers: { 'content-type': 'text/html' } }), 'unavailable'],
    [() => jsonResponse({ status: 'success', data: [{ contact_number: '15550101234' }] }), 'unavailable'],
    [() => jsonResponse({ status: 'error', data: [] }), 'unavailable'],
    [() => { throw Error('network down') }, 'unavailable'],
  ]
  for (const [page, code] of cases) {
    const { fetcher } = fakeJustCall({ '15550101234:1': page })
    await assert.rejects(justcall.listJustCallCallsForNumber({ credentials: creds, number: '15550101234', fetcher }), error => error instanceof justcall.JustCallError && error.code === code)
  }
  assert.equal(justcall.justCallCredentials({ JUSTCALL_API_KEY: 'key' }), null)
  assert.equal(justcall.justCallCredentials({ JUSTCALL_API_KEY: 'key', JUSTCALL_API_SECRET: 'bad\nsecret' }), null)
})

test('JustCall sync saves only calls for the contact\'s own numbers, updates in place and is audited', async () => {
  const { fetcher, requests } = fakeJustCall({ '15550101234:1': { status: 'success', data: [jcCall(30, '15550101234'), jcCall(29, '15550109999'), jcCall(28, '+1 (555) 010-1234', { call_info: { direction: 'Incoming', type: 'Missed' }, call_duration: { total_duration: 0 } })], next_page_link: null } })
  const f = fixture({ environment: () => credentials, fetcher })
  usePhone(f, '555-010-1234')
  const response = await f.justcallRoute.POST(request('POST', {}), { params: Promise.resolve({ key: aliceKey }) })
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.deepEqual([result.numbersChecked, result.received, result.saved, result.added, result.unmatched, result.complete], [['15550101234'], 3, 2, 2, 1, true])
  assert.deepEqual(result.justcall.calls.map(item => [item.id, item.direction, item.callType, item.durationSeconds]), [['30', 'outgoing', 'Answered', 125], ['28', 'incoming', 'Missed', 0]])
  assert.equal(requests.length, 1)
  assert.equal(f.count('crm_justcall_calls'), 2)
  assert.ok(!JSON.stringify(f.db.prepare('SELECT * FROM crm_justcall_calls').all()).includes('private agent notes'))
  assert.ok(!JSON.stringify(f.db.prepare('SELECT * FROM crm_justcall_calls').all()).includes('recording.mp3'))
  const audit = f.events().filter(event => event.action === 'justcall_synced')
  assert.equal(audit.length, 1)
  assert.deepEqual(JSON.parse(audit[0].detail), { numbersChecked: 1, numbersSkipped: 0, received: 3, saved: 2, added: 2, unmatched: 1, complete: true, customerContacted: false })
  assert.deepEqual(f.revalidated, ['/admin/crm'])

  const again = await f.service.syncJustCallCalls(aliceKey, {})
  assert.deepEqual([again.saved, again.added], [2, 0])
  assert.equal(f.count('crm_justcall_calls'), 2)
  const detail = await f.service.getCrmContact(aliceKey)
  assert.deepEqual([detail.justcall.configured, detail.justcall.available, detail.justcall.calls.length], [true, true, 2])
  assert.equal(typeof detail.justcall.lastSyncedAt, 'string')
  f.db.close()
})

test('JustCall sync refuses without credentials, a usable number, a same-origin request or JustCall\'s cooperation', async () => {
  const f = fixture()
  usePhone(f, '555-010-1234')
  await assert.rejects(f.service.syncJustCallCalls(aliceKey, {}), error => error.code === 'JUSTCALL_NOT_CONFIGURED' && error.status === 503)
  assert.equal((await f.service.getCrmContact(aliceKey)).justcall.configured, false)
  f.db.close()

  const { fetcher, requests } = fakeJustCall({ '15550101234:1': () => jsonResponse({}, 429) })
  const g = fixture({ environment: () => credentials, fetcher })
  await assert.rejects(g.service.syncJustCallCalls(aliceKey, {}), error => error.code === 'JUSTCALL_NO_NUMBER' && error.status === 409)
  assert.equal(requests.length, 0)
  usePhone(g, '555-010-1234')
  await assert.rejects(g.service.syncJustCallCalls(aliceKey, {}), error => error.code === 'JUSTCALL_RATE_LIMITED' && error.status === 429)
  assert.equal(g.count('crm_justcall_calls'), 0)
  assert.equal(g.events().filter(event => event.action === 'justcall_synced').length, 0)
  const crossSite = await g.justcallRoute.POST(request('POST', {}, 'https://evil.example.test'), { params: Promise.resolve({ key: aliceKey }) })
  assert.equal(crossSite.status, 403)
  await assert.rejects(g.service.syncJustCallCalls(aliceKey, { scope: 'everything' }), error => error.status === 400)
  g.db.close()
})

test('JustCall sync checks at most three numbers and rolls back when the audit cannot be written', async () => {
  const { fetcher, requests } = fakeJustCall({ '15550101234:1': { status: 'success', data: [jcCall(40, '15550101234')], next_page_link: null } })
  const f = fixture({ environment: () => credentials, fetcher })
  usePhone(f, '555-010-1234')
  f.setFailAudit(true)
  await assert.rejects(f.service.syncJustCallCalls(aliceKey, {}), error => error.status === 503)
  assert.equal(f.count('crm_justcall_calls'), 0)
  f.setFailAudit(false)
  f.db.exec("INSERT INTO orders VALUES('order_4','AUA-4','paid','Alice Order','alice@example.test','555-010-2222',10,'2026-11-20T10:00:00Z','2026-11-21T10:00:00Z',NULL,NULL),('order_5','AUA-5','paid','Alice Order','alice@example.test','555-010-3333',10,'2026-11-20T10:00:00Z','2026-11-21T10:00:00Z',NULL,NULL),('order_6','AUA-6','paid','Alice Order','alice@example.test','555-010-4444',10,'2026-11-20T10:00:00Z','2026-11-21T10:00:00Z',NULL,NULL)")
  requests.length = 0
  const result = await f.service.syncJustCallCalls(aliceKey, {})
  assert.equal(result.numbersChecked.length, 3)
  assert.equal(result.numbersSkipped, 1)
  assert.equal(result.complete, false)
  assert.equal(requests.length, 3)
  f.db.close()
})

test('before the JustCall migration the contact still opens and syncing fails closed', async () => {
  const { fetcher } = fakeJustCall({ '15550101234:1': { status: 'success', data: [jcCall(50, '15550101234')], next_page_link: null } })
  const f = fixture({ environment: () => credentials, fetcher })
  usePhone(f, '555-010-1234')
  f.db.exec('DROP TABLE crm_justcall_calls')
  const detail = await f.service.getCrmContact(aliceKey)
  assert.deepEqual([detail.justcall.available, detail.justcall.calls], [false, []])
  await assert.rejects(f.service.syncJustCallCalls(aliceKey, {}), error => error.code === 'CRM_STORAGE_UNAVAILABLE')
  f.db.close()
})
