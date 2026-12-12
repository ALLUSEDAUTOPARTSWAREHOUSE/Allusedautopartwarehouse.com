const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID, createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')
const { installCrmSqliteFunctions, prepareCrmSqliteQuery } = require('./test-support/crm-sqlite.cjs')
function load(path, deps = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', code)(name => name in deps ? deps[name] : require(name), module, module.exports)
  return module.exports
}
const crmPolicy = load('lib/crm-policy.ts')
const policy = load('lib/crm-sync-policy.ts', { '@/lib/crm-policy': crmPolicy })
const identity = load('lib/crm-identity.ts', { 'server-only': {} })
const portal = load('lib/portal-employee.ts', { 'server-only': {}, '@/lib/admin-auth': {}, '@/lib/staff-auth': {} })
const helpers = load('lib/crm-sync.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/portal-employee': portal, '@/lib/crm-identity': identity, '@/lib/crm-sync-policy': policy })
const crmHelpers = load('lib/crm.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/admin-auth': {}, '@/lib/staff-auth': {}, '@/lib/crm-policy': crmPolicy, '@/lib/crm-identity': identity, '@/lib/crm-schedule': load('lib/crm-schedule.ts'), '@/lib/crm-activity-options': load('lib/crm-activity-options.ts'), '@/lib/justcall': load('lib/justcall.ts', { '@/lib/justcall-dialer': load('lib/justcall-dialer.ts') }), '@/lib/justcall-dialer': load('lib/justcall-dialer.ts') })
const http = load('lib/crm-sync-http.ts', { 'server-only': {}, '@/lib/request-origin': load('lib/request-origin.ts'), '@/lib/portal-employee': portal, '@/lib/crm-sync': helpers })
const key = (type, value) => `${type}:${createHash('md5').update(value).digest('hex')}`
const aliceKey = key('email', 'alice@example.test'), phoneKey = key('phone', '5550101000')
const caseId = '00000000-0000-4000-8000-000000000001'
const contactId = '00000000-0000-4000-8000-000000000002'
const owner = () => ({ id: 'admin:owner@example.test', email: 'owner@example.test', name: 'Owner', source: 'owner', role: 'admin', administrator: true, sessionVersion: 0 })
const request = (action, extra = {}) => ({ action, requestId: randomUUID(), ...extra })
function fixture() {
  const db = new DatabaseSync(':memory:')
  let actor = owner(), tick = 0, lock = Promise.resolve(), failAudit = false, failReceipt = false, loseCommit = false, beforeLock, automation = false, clockDate = '2026-11-28T12:00:00Z'
  installCrmSqliteFunctions(db, () => new Date(Date.parse('2026-11-28T12:00:00Z') + ++tick).toISOString())
  db.exec(`CREATE TABLE orders(id TEXT PRIMARY KEY,ordernumber TEXT,status TEXT,customer_name TEXT,customer_email TEXT,customer_phone TEXT,totalamount NUMERIC,createdat TEXT,updatedat TEXT,email_verify_token TEXT);
    CREATE TABLE leads(id INTEGER PRIMARY KEY,full_name TEXT,email TEXT,phone TEXT,status TEXT,quote_amount NUMERIC,year TEXT,make TEXT,model TEXT,part_type TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,password_hash TEXT,session_version INTEGER);
    CREATE TABLE admin_security_settings(id INTEGER PRIMARY KEY,session_version INTEGER);
    INSERT INTO admin_security_settings VALUES(1,0);
    INSERT INTO staff_members VALUES('sales','Sales Person','sales@example.test','sales_agent','active','limited'),('support','Support Person','support@example.test','support_team','active','limited'),('manager','Current Manager','manager@example.test','support_team','active','all');
    INSERT INTO staff_credentials VALUES('manager','private-password-hash',4);
    CREATE TABLE chat_conversations(id TEXT PRIMARY KEY,customer_name TEXT,customer_email TEXT,status TEXT,last_message_at TEXT,created_at TEXT);
    CREATE TABLE order_ops_cases(id TEXT PRIMARY KEY,order_id TEXT,title TEXT,status TEXT,assigned_staff_id TEXT,due_on TEXT,updated_at TEXT);
    CREATE TABLE followup_assignments(record_type TEXT,record_id TEXT,staff_id TEXT);
    INSERT INTO followup_assignments VALUES('order','o1','sales');
    INSERT INTO orders VALUES('o1','AUA-1','paid','Alice','alice@example.test','5550101000',123.45,'2026-11-27T10:00:00Z','2026-11-27T10:00:00Z','private-order-token'),('o2','AUA-2','pending','Alice','ALICE@example.test','(555) 010-1000',50,'2026-11-27T10:00:00Z','2026-11-27T10:00:00Z','private-order-token2'),('o3','AUA-3','confirmed','Bob','bob@example.test','5550102000',25,'2026-11-27T10:00:00Z','2026-11-27T10:00:00Z',NULL);
    INSERT INTO leads VALUES(1,'Phone Lead',NULL,'5550101000','new',NULL,'2020','Make','Model','Engine','2026-11-27T10:00:00Z','2026-11-27T10:00:00Z'),(2,'Alice Lead','alice@example.test','5550101000','quoted',200,'2020','Make','Model','Transmission','2026-11-27T10:00:00Z','2026-11-27T10:00:00Z'),(3,'Separate Phone',NULL,'5550103000','new',NULL,'2020','Make','Model','Engine','2026-11-27T10:00:00Z','2026-11-27T10:00:00Z'),(4,'Test Customer','test@example.test','5550104000','new',NULL,'2020','Make','Model','Engine','2026-11-27T10:00:00Z','2026-11-27T10:00:00Z');
    INSERT INTO chat_conversations VALUES('chat1','Alice Chat','alice@example.test','open','2026-11-27T10:00:00Z','2026-11-27T10:00:00Z'),('chat2','Chat Only','chatonly@example.test','open','2026-11-27T10:00:00Z','2026-11-27T10:00:00Z');
    INSERT INTO order_ops_cases VALUES('${caseId}','o1','Existing support case','open','support','2026-11-27','2026-11-27T10:00:00Z');`)
  for (const path of ['scripts/crm.sql', 'scripts/crm-sync.sql']) db.exec(readFileSync(path, 'utf8').replace(/public\./g, '').replace(/::jsonb/g, '').replace(/DEFAULT NOW\(\)/gi, 'DEFAULT (test_now())'))
  db.prepare('INSERT INTO crm_contacts(id,contact_key,name,email,phone,created_by) VALUES(?,?,?,?,?,?)').run(contactId, key('email', 'manual@example.test'), 'Manual Contact', 'manual@example.test', '5550105000', owner().id)
  const calls = [], revalidated = []
  async function query(sql, args = []) {
    calls.push({ sql, args })
    if (sql.includes('pg_advisory_xact_lock')) { if (sql.includes('auapw-crm-sync')) await beforeLock?.(); return { rows: [] } }
    if (failAudit && sql.includes('INSERT INTO public.crm_sync_events')) throw Error('private audit failure')
    if (failReceipt && sql.includes('INSERT INTO public.crm_sync_requests')) throw Error('private receipt failure')
    try {
      const statement = prepareCrmSqliteQuery(db, sql, args)
      const rows = db.prepare(statement.sql).all(...statement.values).map(row => ({ ...row }))
      return { rows, rowCount: /^\s*(SELECT|WITH)/i.test(sql) ? rows.length : rows.length || db.prepare('SELECT changes() AS n').get().n }
    } catch (error) {
      if (/no such table/.test(error.message)) error.code = '42P01'
      if (/no such column/.test(error.message)) error.code = '42703'
      throw error
    }
  }
  const database = { query, async connect() {
    let unlock
    return { async query(sql, args) {
      if (sql === 'BEGIN') { const previous = lock; lock = new Promise(resolve => { unlock = resolve }); await previous; db.exec('BEGIN'); return { rows: [] } }
      if (sql === 'COMMIT') { db.exec('COMMIT'); unlock?.(); unlock = null; if (loseCommit) { loseCommit = false; throw Error('Commit acknowledgement lost') }; return { rows: [] } }
      if (sql === 'ROLLBACK') { if (unlock) db.exec('ROLLBACK'); unlock?.(); unlock = null; return { rows: [] } }
      return query(sql, args)
    }, release() { unlock?.() } }
  } }
  const authorize = async () => { if (!actor) throw new portal.PortalAccessError(); return { ...actor } }
  const service = helpers.createCrmSyncService({ database, authorize, now: () => new Date(clockDate), automationEnabled: () => automation })
  const crm = crmHelpers.createCrmService({ database, session: async () => actor ? { email: actor.email, source: actor.source, staffId: actor.source === 'staff' ? actor.id : undefined, name: actor.name, staffRole: actor.role, sessionVersion: actor.sessionVersion } : null })
  const route = load('app/api/admin/crm/sync/route.ts', { 'next/cache': { revalidatePath: path => revalidated.push(path) }, '@/lib/portal-employee': { requirePortalEmployee: async () => { const person = await authorize(); if (!person.administrator) throw new portal.PortalAccessError('Forbidden', 403, 'FORBIDDEN'); return person } }, '@/lib/crm-sync': { ...helpers, ...service }, '@/lib/crm-sync-http': http })
  const cron = load('app/api/cron/crm-sync/route.ts', { '@/lib/crm-sync': service, '@/lib/crm-sync-http': http })
  const count = table => Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n)
  return { db, calls, revalidated, service, crm, route, cron, count, setAutomation(value) { automation = value }, setClock(value) { clockDate = value }, setActor(value) { actor = value }, setFailAudit(value) { failAudit = value }, setFailReceipt(value) { failReceipt = value }, setLoseCommit(value) { loseCommit = value }, setBeforeLock(value) { beforeLock = value },
    sourceState: () => JSON.stringify({ orders: db.prepare('SELECT * FROM orders ORDER BY id').all(), leads: db.prepare('SELECT * FROM leads ORDER BY id').all(), assignments: db.prepare('SELECT * FROM followup_assignments').all(), cases: db.prepare('SELECT * FROM order_ops_cases ORDER BY id').all() }),
    get: async (type, id, scope = 'all') => (await service.getCrmSyncSnapshot({ recordType: type, recordId: id, scope })).records[0],
  }
}

test('sync reads real sources, makes one durable exact phone association and keeps exact order relations separate', async () => {
  const f = fixture(), before = f.sourceState(), initial = await f.service.getCrmSyncSnapshot()
  assert.equal(initial.summary.sourceRecords, 11); assert.equal(initial.summary.unreviewed, 11); assert.equal(initial.vinAvailable, false)
  const result = await f.service.mutateCrmSync(request('sync'))
  assert.equal(result.run.processed, 11); assert.equal(result.run.remaining, 0)
  const lead = await f.get('quote', '1'), chat = await f.get('chat', 'chat1'), support = await f.get('case', caseId)
  assert.equal(lead.contactKey, aliceKey); assert.equal(lead.matchStatus, 'linked'); assert.equal(lead.relatedOrderId, null)
  assert.equal(chat.contactKey, aliceKey); assert.equal(chat.relatedOrderId, null)
  assert.equal(support.relatedOrderId, 'o1'); assert.equal(support.contactKey, aliceKey)
  assert.equal((await f.get('chat', 'chat2')).contactKey, null)
  assert.equal(f.sourceState(), before)
  assert.doesNotMatch(JSON.stringify(await f.service.getCrmSyncSnapshot()), /private-order-token|private-password-hash/)
  assert.ok(f.calls.filter(item => /^(INSERT|UPDATE|DELETE)/.test(item.sql)).every(item => !/public\.(orders|leads|followup_assignments|chat_conversations|order_ops_cases)\b/.test(item.sql)))
  f.db.close()
})

test('a source identity change immediately stops applying a saved link until re-reviewed', async () => {
  const f = fixture(); await f.service.mutateCrmSync(request('sync'))
  f.db.prepare("UPDATE leads SET phone='5550103999',updated_at='2026-11-28T11:00:00Z' WHERE id=1").run()
  const stale = await f.get('quote', '1')
  assert.equal(stale.matchStatus, 'stale'); assert.equal(stale.contactKey, key('phone', '5550103999'))
  assert.ok(!(await f.crm.getCrmContact(aliceKey)).leads.some(row => row.id === '1'))
  await f.service.mutateCrmSync(request('sync')); assert.equal((await f.get('quote', '1')).matchStatus, 'standalone')
  f.db.close()
})

test('new conflicting shared-phone evidence invalidates an old link immediately and produces an ambiguity queue', async () => {
  const f = fixture(); await f.service.mutateCrmSync(request('sync'))
  f.db.exec("INSERT INTO orders VALUES('o4','AUA-4','pending','Different Person','different@example.test','5550101000',40,'2026-11-27T10:00:00Z','2026-11-27T10:00:00Z',NULL)")
  const stale = await f.get('quote', '1'); assert.equal(stale.matchStatus, 'stale'); assert.equal(stale.contactKey, phoneKey)
  assert.ok(!(await f.crm.getCrmContact(aliceKey)).leads.some(row => row.id === '1'))
  await f.service.mutateCrmSync(request('sync'))
  const record = await f.get('quote', '1'); assert.equal(record.matchStatus, 'ambiguous'); assert.equal(record.relatedOrderId, null)
  assert.ok(record.candidates.some(row => row.contactKey === aliceKey)); assert.ok(record.candidates.some(row => row.contactKey === key('email', 'different@example.test')))
  assert.match(record.reasonCodes.join(' '), /shared_phone_multiple_emails/)
  assert.ok((await f.service.getCrmSyncSnapshot({ status: 'ambiguous' })).records.some(row => row.recordId === '1'))
  f.db.close()
})

test('administrator resolution is versioned, exact-candidate constrained and requires explicit order selection', async () => {
  const f = fixture(); await f.service.mutateCrmSync(request('sync')); const record = await f.get('quote', '1')
  const resolve = request('resolve', { recordType: 'quote', recordId: '1', expectedVersion: record.version, sourceFingerprint: record.sourceFingerprint, contactKey: aliceKey, orderId: 'o1', reason: 'Reviewed original order reference.' })
  await assert.rejects(f.service.mutateCrmSync({ ...resolve, contactKey: key('email', 'outsider@example.test') }), error => error.code === 'CRM_MATCH_CANDIDATE_CHANGED')
  await assert.rejects(f.service.mutateCrmSync({ ...resolve, orderId: 'o3' }), error => error.code === 'CRM_ORDER_CONTACT_MISMATCH')
  const saved = await f.service.mutateCrmSync(resolve); assert.equal((await f.get('quote', '1')).relatedOrderId, 'o1')
  const duplicate = await f.service.mutateCrmSync(resolve); assert.equal(duplicate.duplicate, true); assert.equal(duplicate.version, saved.version)
  await assert.rejects(f.service.mutateCrmSync({ ...resolve, requestId: randomUUID() }), error => error.code === 'CRM_MATCH_STALE')
  await assert.rejects(f.service.mutateCrmSync({ ...resolve, reason: 'Different intent' }), error => error.code === 'CRM_SYNC_REQUEST_CONFLICT')
  f.db.close()
})

test('source changes after manual review require another review and never silently auto-reassign', async () => {
  const f = fixture(); await f.service.mutateCrmSync(request('sync')); const record = await f.get('quote', '1')
  await f.service.mutateCrmSync(request('resolve', { recordType: 'quote', recordId: '1', expectedVersion: record.version, sourceFingerprint: record.sourceFingerprint, contactKey: null, reason: 'Keep separate pending review.' }))
  f.db.exec("UPDATE leads SET full_name='Changed source name',updated_at='2026-11-28T11:00:00Z' WHERE id=1")
  await f.service.mutateCrmSync(request('sync'))
  const current = await f.get('quote', '1'); assert.equal(current.matchStatus, 'ambiguous'); assert.equal(current.contactKey, phoneKey)
  assert.ok(current.reasonCodes.includes('manual_review_required'))
  await f.service.mutateCrmSync(request('reset_match', { recordType: 'quote', recordId: '1', expectedVersion: current.version, sourceFingerprint: current.sourceFingerprint, reason: 'Allow current exact matching again.' }))
  assert.equal((await f.get('quote', '1')).contactKey, aliceKey); f.db.close()
})

test('order-linked cases cannot be detached or switched to another same-email order', async () => {
  const f = fixture(); await f.service.mutateCrmSync(request('sync')); const record = await f.get('case', caseId)
  for (const change of [{ contactKey: null, orderId: null }, { contactKey: aliceKey, orderId: 'o2' }]) await assert.rejects(f.service.mutateCrmSync(request('resolve', { recordType: 'case', recordId: caseId, expectedVersion: record.version, sourceFingerprint: record.sourceFingerprint, reason: 'Wrong reference review', ...change })), error => error.code === 'CRM_AUTHORITATIVE_ORDER_REQUIRED')
  assert.equal((await f.get('case', caseId)).relatedOrderId, 'o1'); f.db.close()
})

test('confirmed test classification is explicit, defaults include unreviewed and parent case exclusion is truthful', async () => {
  const f = fixture(), initial = await f.service.getCrmSyncSnapshot()
  assert.ok(initial.records.some(row => row.name === 'Test Customer'))
  await f.service.mutateCrmSync(request('classify', { recordType: 'order', recordId: 'o1', expectedVersion: 0, isTest: true, reason: 'Administrator confirmed a training record.' }))
  let current = await f.service.getCrmSyncSnapshot()
  assert.equal(current.summary.sourceRecords, 9); assert.equal(current.summary.confirmedTest, 2)
  assert.ok(!current.records.some(row => row.recordId === 'o1' || row.recordId === caseId))
  const tests = await f.service.getCrmSyncSnapshot({ scope: 'test' }); assert.deepEqual(tests.records.map(row => row.recordId).sort(), [caseId, 'o1'].sort())
  assert.equal(tests.records.find(row => row.recordType === 'case').excludedByParentTest, true)
  const orders = await f.crm.getCrmSnapshot({ view: 'orders' }); assert.equal(orders.summary.orders, 2); assert.equal(orders.pagination.total, 2)
  assert.equal((await f.crm.getCrmSnapshot({ view: 'orders', scope: 'all' })).pagination.total, 3)
  await f.service.mutateCrmSync(request('classify', { recordType: 'case', recordId: caseId, expectedVersion: 0, isTest: false, reason: 'Case review cannot override test parent.' }))
  assert.equal((await f.service.getCrmSyncSnapshot()).summary.sourceRecords, 9)
  await assert.rejects(f.service.mutateCrmSync(request('classify', { recordType: 'order', recordId: 'o1', expectedVersion: 0, isTest: false, reason: 'Stale version' })), error => error.code === 'CRM_CLASSIFICATION_STALE')
  await f.service.mutateCrmSync(request('classify', { recordType: 'order', recordId: 'o1', expectedVersion: 1, isTest: null, reason: 'Reset pending investigation.' }))
  current = await f.service.getCrmSyncSnapshot(); assert.equal(current.summary.sourceRecords, 11); assert.equal(current.summary.confirmedTest, 0)
  f.db.close()
})

test('classification filters apply before pagination, CRM pipeline counts and source-task totals', async () => {
  const f = fixture()
  await f.crm.createCrmItem({ action: 'create_task', task: { contactKey: aliceKey, title: 'Follow up test order', ownerId: 'sales', sourceType: 'order', sourceId: 'o1', dueAt: '2026-11-27T12:00:00Z' } })
  await f.service.mutateCrmSync(request('classify', { recordType: 'order', recordId: 'o1', expectedVersion: 0, isTest: true, reason: 'Explicit training order.' }))
  await f.service.mutateCrmSync(request('classify', { recordType: 'quote', recordId: '2', expectedVersion: 0, isTest: true, reason: 'Explicit training quote.' }))
  const crm = await f.crm.getCrmSnapshot({ view: 'orders', pageSize: 1 })
  assert.equal(crm.pagination.total, 2); assert.equal(crm.items.length, 1); assert.equal(crm.pagination.hasMore, true)
  assert.equal(crm.summary.leads, 3); assert.equal(crm.summary.openTasks, 0); assert.ok(!crm.pipeline.some(row => row.status === 'quoted'))
  assert.equal((await f.crm.getCrmSnapshot({ view: 'tasks', scope: 'test' })).summary.openTasks, 1)
  f.db.close()
})

test('exact association retains earlier source-key notes, tasks and a unique CRM owner without rewriting them', async () => {
  const f = fixture()
  await f.crm.createCrmItem({ action: 'add_note', note: { contactKey: phoneKey, body: 'Original phone-only note.' } })
  const task = await f.crm.createCrmItem({ action: 'create_task', task: { contactKey: phoneKey, title: 'Original phone follow-up', ownerId: 'sales', sourceType: 'quote', sourceId: '1' } })
  await f.crm.createCrmItem({ action: 'assign_contact', assignment: { contactKey: phoneKey, ownerId: 'sales' } })
  await f.service.mutateCrmSync(request('sync'))
  const detail = await f.crm.getCrmContact(phoneKey)
  assert.equal(detail.contact.key, aliceKey); assert.equal(detail.notes[0].body, 'Original phone-only note.'); assert.ok(detail.tasks.some(row => row.id === task.task.id)); assert.equal(detail.contact.ownerId, 'sales')
  assert.equal(f.db.prepare('SELECT contact_key FROM crm_tasks WHERE id=?').get(task.task.id).contact_key, phoneKey)
  assert.equal(f.db.prepare('SELECT contact_key FROM crm_notes').get().contact_key, phoneKey)
  await f.crm.createCrmItem({ action: 'assign_contact', assignment: { contactKey: aliceKey, ownerId: null } })
  assert.equal((await f.crm.getCrmContact(phoneKey)).contact.ownerId, null)
  f.db.close()
})

test('due work reflects saved deadlines and case due dates, not fabricated SLA timers or agents', async () => {
  const f = fixture()
  await f.crm.createCrmItem({ action: 'create_task', task: { contactKey: aliceKey, title: 'Overdue recorded follow-up', ownerId: 'sales', sourceType: 'order', sourceId: 'o1', dueAt: '2026-11-27T12:00:00Z' } })
  await f.crm.createCrmItem({ action: 'create_task', task: { contactKey: aliceKey, title: 'Future recorded follow-up', ownerId: 'support', dueAt: '2026-11-29T12:00:00Z' } })
  const result = await f.service.getCrmSyncSnapshot({ view: 'followups' })
  assert.equal(result.summary.overdueTasks, 1); assert.equal(result.summary.overdueCases, 1); assert.equal(result.followups.length, 3)
  assert.equal(result.followups.filter(row => row.overdue).length, 2); assert.ok(result.followups.every(row => ['Sales Person', 'Support Person'].includes(row.ownerName)))
  f.db.exec("UPDATE order_ops_cases SET due_on='2026-11-28' WHERE id='" + caseId + "'")
  assert.equal((await f.service.getCrmSyncSnapshot()).summary.overdueCases, 0)
  f.db.close()
})

test('bounded batches handle shared timestamps without skipping records and rerunning a request is an immutable receipt', async () => {
  const f = fixture(); let remaining = 100, rounds = 0
  while (remaining && rounds < 10) { const result = await f.service.mutateCrmSync(request('sync', { limit: 2 })); assert.ok(result.run.processed <= 2); remaining = result.run.remaining; rounds++ }
  assert.equal(remaining, 0); assert.equal(f.count('crm_sync_records'), 11)
  const input = request('sync', { limit: 2 }), [a, b] = await Promise.all([f.service.mutateCrmSync(input), f.service.mutateCrmSync(input)])
  assert.equal(a.run.id, b.run.id); assert.equal(b.duplicate, true); assert.equal(a.run.processed, 0)
  assert.equal(f.count('crm_sync_runs'), rounds + 1)
  await assert.rejects(f.service.mutateCrmSync({ ...input, limit: 3 }), error => error.code === 'CRM_SYNC_REQUEST_CONFLICT')
  f.setActor({ ...owner(), id: 'admin:other@example.test', email: 'other@example.test' })
  await assert.rejects(f.service.mutateCrmSync(input), error => error.code === 'CRM_SYNC_REQUEST_CONFLICT')
  f.db.close()
})

test('audit or receipt failure rolls all matching/classification writes back', async () => {
  for (const field of ['setFailAudit', 'setFailReceipt']) {
    const f = fixture(), original = f.sourceState(); f[field](true)
    await assert.rejects(f.service.mutateCrmSync(request('sync')), error => error.status === 503 && !error.message.includes('private'))
    assert.equal(f.count('crm_sync_records'), 0); assert.equal(f.count('crm_sync_runs'), 0); assert.equal(f.count('crm_sync_events'), 0)
    await assert.rejects(f.service.mutateCrmSync(request('classify', { recordType: 'order', recordId: 'o1', expectedVersion: 0, isTest: true, reason: 'Test rollback evidence' })), error => error.status === 503)
    assert.equal(f.count('crm_record_classifications'), 0); assert.equal(f.sourceState(), original); f.db.close()
  }
})

test('lost commit acknowledgement can safely replay its original receipt without a second audit or run', async () => {
  const f = fixture(), input = request('sync'); f.setLoseCommit(true)
  await assert.rejects(f.service.mutateCrmSync(input), error => error.code === 'CRM_SYNC_SAVE_UNCERTAIN')
  assert.equal(f.count('crm_sync_runs'), 1); const events = f.count('crm_sync_events')
  const replay = await f.service.mutateCrmSync(input); assert.equal(replay.duplicate, true); assert.equal(f.count('crm_sync_runs'), 1); assert.equal(f.count('crm_sync_events'), events)
  f.db.close()
})

test('only live full administrators can read or mutate; revoked owner and staff access fail under the transaction', async () => {
  const f = fixture(); f.setActor(null)
  await assert.rejects(f.service.getCrmSyncSnapshot(), error => error.status === 401); assert.equal(f.calls.length, 0)
  f.setActor({ ...owner(), administrator: false }); await assert.rejects(f.service.mutateCrmSync(request('sync')), error => error.status === 403)
  f.setActor(owner()); f.setBeforeLock(() => f.db.exec('UPDATE admin_security_settings SET session_version=1 WHERE id=1'))
  await assert.rejects(f.service.mutateCrmSync(request('sync')), error => error.code === 'AUTH_REVOKED'); assert.equal(f.count('crm_sync_runs'), 0)
  f.setBeforeLock(null); f.setActor({ id: 'manager', email: 'manager@example.test', name: 'Old Manager Name', source: 'staff', role: 'support_team', administrator: true, sessionVersion: 4 })
  await f.service.mutateCrmSync(request('sync')); assert.equal(f.db.prepare('SELECT actor_name FROM crm_sync_runs').get().actor_name, 'Current Manager')
  f.db.exec("UPDATE staff_credentials SET session_version=5 WHERE staff_id='manager'")
  await assert.rejects(f.service.getCrmSyncSnapshot(), error => error.status === 401); f.db.close()
})

test('missing migrations and source tables are explicit unavailable errors rather than empty or fabricated totals', async () => {
  for (const table of ['crm_record_classifications', 'crm_sync_records', 'crm_sync_runs', 'order_ops_cases']) {
    const f = fixture(); f.db.exec(`DROP TABLE ${table}`)
    await assert.rejects(f.service.getCrmSyncSnapshot(), error => error.code === 'CRM_SYNC_STORAGE_UNAVAILABLE'); f.db.close()
  }
})

test('SQL query parameters remain literal, source type is allowlisted and impossible record IDs cannot link', async () => {
  const f = fixture()
  f.db.exec("UPDATE orders SET customer_name='100% exact' WHERE id='o1'")
  assert.deepEqual((await f.service.getCrmSyncSnapshot({ q: '100%' })).records.map(row => row.recordId).sort(), ['o1', caseId].sort())
  assert.equal((await f.service.getCrmSyncSnapshot({ q: "' OR 1=1 --" })).records.length, 0)
  await assert.rejects(f.service.getCrmSyncSnapshot({ recordType: 'secrets' }), error => error.status === 400)
  await assert.rejects(f.service.mutateCrmSync(request('classify', { recordType: 'order', recordId: 'missing', expectedVersion: 0, isTest: true, reason: 'Missing record test' })), error => error.status === 404)
  for (const extra of [{ force: true }, { actorId: 'forged' }, { limit: 101 }]) await assert.rejects(f.service.mutateCrmSync(request('sync', extra)), error => error.status === 400)
  f.db.close()
})

test('HTTP mutations require current admin, same origin, bounded strict JSON and no-store results', async () => {
  const f = fixture(), body = request('sync', { limit: 1 })
  const req = (value, origin = 'https://portal.example.test') => new Request('https://portal.example.test/api/admin/crm/sync', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(value) })
  assert.equal((await f.route.POST(req(body, 'https://evil.example.test'))).status, 403)
  assert.equal((await f.route.POST(req({ ...body, unknown: true }))).status, 400)
  assert.equal((await f.route.POST(req({ ...body, reason: 'x'.repeat(5000) }))).status, 413)
  const response = await f.route.POST(req(body)); assert.equal(response.status, 200); assert.match(response.headers.get('cache-control'), /no-store/); assert.equal((await response.json()).run.processed, 1)
  assert.deepEqual(f.revalidated, ['/admin/crm', '/admin/crm-sync', '/admin/analytics'])
  f.setActor(null); assert.equal((await f.route.POST(req(body))).status, 401); assert.equal((await f.route.GET(new Request('https://portal.example.test/api/admin/crm/sync'))).status, 401)
  f.db.close()
})


test('an explicit related order stops applying when its live contact or test scope changes', async () => {
  const f = fixture(); await f.service.mutateCrmSync(request('sync')); const record = await f.get('quote', '1')
  await f.service.mutateCrmSync(request('resolve', { recordType: 'quote', recordId: '1', expectedVersion: record.version, sourceFingerprint: record.sourceFingerprint, contactKey: aliceKey, orderId: 'o1', reason: 'Reviewed the exact source order.' }))
  f.db.exec("UPDATE orders SET customer_email='changed@example.test',customer_phone='5550109999',updatedat='2026-11-28T12:00:00Z' WHERE id='o1'")
  const stale = await f.get('quote', '1'); assert.equal(stale.matchStatus, 'stale'); assert.equal(stale.relatedOrderId, null)
  await f.service.mutateCrmSync(request('sync')); assert.equal((await f.get('quote', '1')).matchStatus, 'ambiguous')
  f.db.close()
})


test('background sync defaults off and uses a bounded, idempotent daily system principal when enabled', async () => {
  const f = fixture(); f.setActor(null)
  const off = await f.service.runScheduledCrmSync(); assert.equal(off.enabled, false); assert.equal(off.receipt, null); assert.equal(f.calls.length, 0)
  f.setAutomation(true)
  const first = await f.service.runScheduledCrmSync(); assert.equal(first.enabled, true); assert.ok(first.receipt.run.processed <= 100)
  assert.equal(f.db.prepare('SELECT actor_id FROM crm_sync_runs').get().actor_id, 'system:crm-sync')
  assert.ok(f.db.prepare('SELECT DISTINCT actor_id FROM crm_sync_events').all().every(row => row.actor_id === 'system:crm-sync'))
  const replay = await f.service.runScheduledCrmSync(); assert.equal(replay.receipt.duplicate, true); assert.equal(replay.receipt.requestId, first.receipt.requestId); assert.equal(f.count('crm_sync_runs'), 1)
  f.setClock('2026-11-29T13:40:00Z'); const next = await f.service.runScheduledCrmSync(); assert.notEqual(next.receipt.requestId, first.receipt.requestId); assert.equal(f.count('crm_sync_runs'), 2)
  f.db.close()
})

test('background enablement is checked again after waiting for the matcher lock', async () => {
  const f = fixture(); f.setAutomation(true); f.setBeforeLock(() => f.setAutomation(false))
  await assert.rejects(f.service.runScheduledCrmSync(), error => error.code === 'CRM_SYNC_DISABLED')
  assert.equal(f.count('crm_sync_records'), 0); assert.equal(f.count('crm_sync_runs'), 0); f.db.close()
})

test('cron rejects absent or invalid secrets and never accepts a browser actor or model payload', async () => {
  const f = fixture(), saved = process.env.CRON_SECRET
  try {
    delete process.env.CRON_SECRET
    assert.equal((await f.cron.GET(new Request('https://portal.example.test/api/cron/crm-sync'))).status, 401)
    process.env.CRON_SECRET = 'fixture-cron-secret'
    assert.equal((await f.cron.GET(new Request('https://portal.example.test/api/cron/crm-sync', { headers: { authorization: 'Bearer wrong' } }))).status, 401)
    assert.equal(f.calls.length, 0)
    let response = await f.cron.GET(new Request('https://portal.example.test/api/cron/crm-sync', { headers: { authorization: 'Bearer fixture-cron-secret' } }))
    assert.equal(response.status, 200); assert.equal((await response.json()).enabled, false)
    f.setAutomation(true); f.setActor(null)
    response = await f.cron.GET(new Request('https://portal.example.test/api/cron/crm-sync', { headers: { authorization: 'Bearer fixture-cron-secret' } }))
    assert.equal(response.status, 200); assert.equal((await response.json()).receipt.run.actorName, 'CRM background sync')
  } finally { if (saved === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = saved; f.db.close() }
})

test('valid but different emails are never merged using a shared phone, even by a mismatched candidate request', async () => {
  const f = fixture(); f.db.exec("UPDATE orders SET customer_phone='5550101000' WHERE id='o3'")
  await f.service.mutateCrmSync(request('sync')); const source = await f.get('order', 'o3')
  assert.equal(source.matchStatus, 'ambiguous'); assert.ok(source.candidates.every(row => row.contactKey === key('email', 'bob@example.test')))
  await assert.rejects(f.service.mutateCrmSync(request('resolve', { recordType: 'order', recordId: 'o3', expectedVersion: source.version, sourceFingerprint: source.sourceFingerprint, contactKey: aliceKey, reason: 'A shared telephone is insufficient.' })), error => error.code === 'CRM_MATCH_CANDIDATE_CHANGED')
  f.db.close()
})

test('editing manual identity keeps its original key and later exact email/phone sync attaches only to that stable anchor', async () => {
  const f = fixture(), stableKey = key('email', 'manual@example.test')
  await f.service.mutateCrmSync(request('sync'))
  const before = (await f.crm.getCrmContact(stableKey)).contact
  await f.crm.createCrmItem({ action: 'add_note', note: { contactKey: stableKey, body: 'History before correction' } })
  await f.crm.createCrmItem({ action: 'assign_contact', assignment: { contactKey: stableKey, ownerId: 'support' } })
  const task = await f.crm.createCrmItem({ action: 'create_task', task: { contactKey: stableKey, title: 'Original follow-up', ownerId: 'support' } })
  const sources = f.sourceState()
  const saved = await f.crm.updateCrmItem({ action: 'update_contact', id: contactId, expectedUpdatedAt: before.manualUpdatedAt, patch: { email: 'corrected@example.test', phone: '5550199000' } })
  assert.equal(saved.contact.key, stableKey); assert.equal(saved.rekeyed, false); assert.equal(f.sourceState(), sources)
  await f.service.mutateCrmSync(request('sync'))
  assert.equal((await f.get('contact', contactId)).contactKey, stableKey)
  f.db.exec("INSERT INTO orders VALUES('o4','AUA-4','pending','Exact new order','corrected@example.test','5550199000',100,'2026-11-28T11:00:00Z','2026-11-28T11:00:00Z',NULL)")
  f.db.exec("INSERT INTO leads VALUES(5,'Exact phone lead',NULL,'5550199000','new',NULL,'2020','Make','Model','Engine','2026-11-28T11:00:00Z','2026-11-28T11:00:00Z')")
  await f.service.mutateCrmSync(request('sync'))
  const order = await f.get('order', 'o4'), lead = await f.get('quote', '5')
  assert.equal(order.contactKey, stableKey); assert.equal(lead.contactKey, stableKey)
  assert.ok(order.candidates.every(row => row.contactKey === stableKey))
  const detail = await f.crm.getCrmContact(stableKey)
  assert.equal(detail.contact.manualValues.id, contactId); assert.equal(detail.contact.ordersCount, 1); assert.equal(detail.contact.leadsCount, 1)
  assert.equal(detail.tasks[0].id, task.task.id); assert.equal(detail.notes[0].body, 'History before correction'); assert.equal(detail.contact.ownerId, 'support')
  const alias = await f.crm.getCrmContact(key('email', 'corrected@example.test'))
  assert.equal(alias.requestedKey, key('email', 'corrected@example.test')); assert.equal(alias.resolution.canonicalKey, stableKey); assert.equal(alias.resolution.alias, true)
  f.db.close()
})

test('a unique phone-only manual record stays the anchor when an exact email order arrives and existing source annotations remain reachable', async () => {
  const f = fixture(), created = await f.crm.createCrmItem({ action: 'create_contact', contact: { name: 'Phone Manual', phone: '5550177000' } })
  const stableKey = created.contact.key, sourceKey = key('email', 'phone-anchor@example.test')
  f.db.exec("INSERT INTO orders VALUES('o4','AUA-4','pending','Exact phone order','phone-anchor@example.test','5550177000',10,'2026-11-28T11:00:00Z','2026-11-28T11:00:00Z',NULL)")
  await f.crm.createCrmItem({ action: 'add_note', note: { contactKey: sourceKey, body: 'Original order contact note' } })
  await f.crm.createCrmItem({ action: 'assign_contact', assignment: { contactKey: sourceKey, ownerId: 'sales' } })
  await f.service.mutateCrmSync(request('sync'))
  assert.equal((await f.get('contact', created.contact.manualId)).contactKey, stableKey)
  assert.equal((await f.get('order', 'o4')).contactKey, stableKey)
  const detail = await f.crm.getCrmContact(stableKey)
  assert.equal(detail.notes[0].body, 'Original order contact note'); assert.equal(detail.contact.ownerId, 'sales')
  assert.equal(detail.contact.ordersCount, 1); assert.equal(detail.contact.manualValues.email, null)
  f.db.close()
})

test('manual anchors respect explicit test classification and conflicting manual anchors require review', async () => {
  const f = fixture(), stableKey = key('email', 'manual@example.test'), before = (await f.crm.getCrmContact(stableKey)).contact
  await f.crm.updateCrmItem({ action: 'update_contact', id: contactId, expectedUpdatedAt: before.manualUpdatedAt, patch: { email: 'corrected@example.test' } })
  await f.service.mutateCrmSync(request('classify', { recordType: 'contact', recordId: contactId, expectedVersion: 0, isTest: true, reason: 'Explicit isolated test contact' }))
  f.db.exec("INSERT INTO orders VALUES('o4','AUA-4','pending','Operational order','corrected@example.test',NULL,10,'2026-11-28T11:00:00Z','2026-11-28T11:00:00Z',NULL)")
  await f.service.mutateCrmSync(request('sync'))
  assert.equal((await f.get('order', 'o4')).contactKey, key('email', 'corrected@example.test'))
  assert.equal((await f.crm.getCrmContact(key('email', 'corrected@example.test'))).contact.manualValues, null)
  const secondId = '00000000-0000-4000-8000-000000000088'
  f.db.prepare('INSERT INTO crm_contacts(id,contact_key,name,email,created_by) VALUES(?,?,?,?,?)').run(secondId, key('email', 'second-stable@example.test'), 'Legacy duplicate', 'alice@example.test', owner().id)
  f.db.prepare('INSERT INTO crm_contacts(id,contact_key,name,email,created_by) VALUES(?,?,?,?,?)').run('00000000-0000-4000-8000-000000000089', key('email', 'third-stable@example.test'), 'Other legacy duplicate', 'alice@example.test', owner().id)
  await f.service.mutateCrmSync(request('sync'))
  const record = await f.get('order', 'o1')
  assert.equal(record.matchStatus, 'ambiguous'); assert.equal(record.contactKey, aliceKey)
  assert.ok(record.reasonCodes.includes('manual_review_required'))
  assert.notEqual((await f.get('contact', secondId)).contactKey, aliceKey)
  f.db.close()
})

test('a previously redirected manual record cannot be edited into a silent history split', async () => {
  const f = fixture(), stableKey = key('email', 'manual@example.test')
  await f.service.mutateCrmSync(request('sync'))
  f.db.prepare('UPDATE crm_sync_records SET contact_key=?,reviewed=1 WHERE record_type=? AND record_id=?').run(aliceKey, 'contact', contactId)
  const originalVersion = f.db.prepare('SELECT updated_at FROM crm_contacts WHERE id=?').get(contactId).updated_at
  await assert.rejects(f.crm.updateCrmItem({ action: 'update_contact', id: contactId, expectedUpdatedAt: originalVersion, patch: { name: 'Unexpected split' } }), error => error.code === 'CRM_IDENTITY_REVIEW_REQUIRED')
  assert.equal(f.db.prepare('SELECT contact_key FROM crm_contacts WHERE id=?').get(contactId).contact_key, stableKey)
  assert.equal(f.db.prepare('SELECT name FROM crm_contacts WHERE id=?').get(contactId).name, 'Manual Contact')
  f.db.close()
})
