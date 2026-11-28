const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')
function load(path, dependencies = {}) {
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', output)(name => name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/work-routing-policy.ts')
const routing = load('lib/work-routing.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/staff-auth': {}, '@/lib/admin-auth': {}, '@/lib/work-routing-policy': policy })
const http = load('lib/work-routing-http.ts', { 'server-only': {}, '@/lib/work-routing': routing })
const CHAT = '10000000-0000-4000-8000-000000000001'
const OTHER_CHAT = '10000000-0000-4000-8000-000000000002'
const CLOSED_CHAT = '10000000-0000-4000-8000-000000000003'

function fixture() {
  const db = new DatabaseSync(':memory:')
  let clock = Date.parse('2026-11-28T12:00:00.000Z'), staff = null, admin = { email: ' OWNER@example.test ', source: 'owner' }, failAudit = false, loseCommit = false, lock = Promise.resolve()
  db.function('test_now', () => new Date(clock).toISOString())
  db.exec(`CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,session_version INTEGER);
    CREATE TABLE orders(id TEXT PRIMARY KEY,status TEXT,createdat TEXT);
    CREATE TABLE leads(id INTEGER PRIMARY KEY,status TEXT,created_at TEXT);
    CREATE TABLE chat_conversations(id TEXT PRIMARY KEY,guest_id TEXT,customer_name TEXT,customer_email TEXT,page_url TEXT,status TEXT,unread_for_admin BOOLEAN,unread_for_customer BOOLEAN,last_message_at TEXT,created_at TEXT);
    CREATE TABLE chat_messages(id TEXT PRIMARY KEY,conversation_id TEXT,sender TEXT,body TEXT,is_bot BOOLEAN,created_at TEXT);
    INSERT INTO staff_members VALUES('a_sales','Sales A','a@example.test','sales_agent','active','limited'),('b_sales','Sales B','b@example.test','sales_agent','active','limited'),('support','Support','support@example.test','support_team','active','limited'),('developer','Developer','dev@example.test','developer_team','active','limited'),('inactive','Inactive','inactive@example.test','sales_agent','inactive','limited');
    INSERT INTO staff_credentials SELECT id,1 FROM staff_members;
    INSERT INTO orders VALUES('order_1','pending','2026-11-28T09:00:00.000Z'),('order_2','paid','2026-11-28T09:20:00.000Z'),('manual','pending','2026-11-28T08:00:00.000Z'),('cancelled','cancelled','2026-11-28T07:00:00.000Z');
    INSERT INTO leads VALUES(1,'new','2026-11-28T08:30:00.000Z'),(2,'quoted','2026-11-28T09:30:00.000Z'),(3,'won','2026-11-28T07:00:00.000Z');`)
  for (const [id, status, createdAt] of [[CHAT, 'open', '2026-11-28T08:00:00.000Z'], [OTHER_CHAT, 'open', '2026-11-28T10:00:00.000Z'], [CLOSED_CHAT, 'closed', '2026-11-28T07:00:00.000Z']]) db.prepare('INSERT INTO chat_conversations VALUES(?,?,?,?,?,?,?,?,?,?)').run(id, `private-guest-${id}`, 'Customer', 'private-email', 'private-page-token', status, 1, 0, createdAt, createdAt)
  db.prepare('INSERT INTO chat_messages VALUES(?,?,?,?,?,?)').run('message_1', CHAT, 'customer', 'Please check my order.', 0, '2026-11-28T08:00:00.000Z')
  db.exec(readFileSync('scripts/work-routing.sql', 'utf8').replace(/public\./g, '').replace(/DEFAULT NOW\(\)/gi, 'DEFAULT (test_now())').replace(/ALTER TABLE[^;]+;/g, ''))
  db.prepare("INSERT INTO followup_assignments(record_type,record_id,staff_id,assigned_by_email) VALUES('order','manual','inactive','human@example.test')").run()
  const calls = [], scheduled = [], revalidated = []
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, args, source })
    if (/pg_advisory_xact_lock/.test(sql)) return { rows: [] }
    if (failAudit && sql.includes('INSERT INTO public.work_routing_events')) throw Error('private-audit-error')
    const binds = []
    // Keep source predicates, claims, joins, uniqueness and writes real. Only
    // PostgreSQL casts/locks/time-format and boolean aggregation are translated.
    const translated = sql.replace(/public\./g, '').replace(/ FOR (UPDATE|SHARE)(?: OF [A-Za-z0-9_,]+)?/g, '')
      .replace(/coalesce\(to_jsonb\(s\)->>'access_level','limited'\)/g, "coalesce(s.access_level,'limited')")
      .replace(/to_char\(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'\)/g, 'updated_at')
      .replace(/([A-Za-z_]\w*(?:\.\w+)?|\$\d+)::text/g, 'CAST($1 AS TEXT)').replace(/::(?:int|boolean|text)/g, '')
      .replace(/bool_or\(/g, 'max(').replace(/NOW\(\)/gi, 'test_now()')
      .replace(/\$(\d+)/g, (_, n) => { const value = args[Number(n) - 1] ?? null; binds.push(typeof value === 'boolean' ? Number(value) : value); return '?' })
    try {
      const rows = db.prepare(translated).all(...binds).map(row => {
        const result = { ...row }
        for (const key of ['enabled', 'visible', 'visible_recent', 'active_recent', 'unread_for_admin', 'unread_for_customer']) if (key in result) result[key] = Boolean(result[key])
        return result
      })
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
      if (sql === 'BEGIN') { const previous = lock; lock = new Promise(resolve => { unlock = resolve }); await previous; db.exec(sql); calls.push({ sql, source: 'client' }); return { rows: [] } }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') {
        calls.push({ sql, source: 'client' })
        try { db.exec(sql) } finally { unlock?.(); unlock = null }
        if (sql === 'COMMIT' && loseCommit) throw Error('private-lost-commit-response')
        return { rows: [] }
      }
      return query(sql, args, 'client')
    }, release() { unlock?.() } }
  } }
  const service = routing.createWorkRoutingService({ database, staff: async () => staff, admin: async () => admin, now: () => new Date(clock) })
  const dependencies = { '@/lib/work-routing': { ...routing, ...service }, '@/lib/work-routing-http': http, '@/lib/work-routing-schedule': { scheduleWorkRouting: value => scheduled.push(value) }, '@/lib/order-operations-schedule': { scheduleOrderOperationsRouting: () => {} }, 'next/cache': { revalidatePath: value => revalidated.push(value) } }
  const tabs = new Map()
  function setStaff(id, overrides = {}) {
    const row = db.prepare('SELECT * FROM staff_members WHERE id=?').get(id)
    staff = row ? { id, name: row.name, email: row.email, role: row.role, accessLevel: row.access_level, exp: Math.floor(clock / 1000) + 28800, sessionVersion: db.prepare('SELECT session_version FROM staff_credentials WHERE staff_id=?').get(id)?.session_version, ...overrides } : null
    return staff
  }
  return {
    db, calls, scheduled, revalidated, service, database,
    presenceRoute: load('app/api/staff/presence/route.ts', dependencies), adminRoute: load('app/api/admin/work-routing/route.ts', dependencies),
    chatsRoute: load('app/api/staff/chats/route.ts', dependencies), chatRoute: load('app/api/staff/chats/[id]/route.ts', dependencies), cronRoute: load('app/api/cron/work-routing/route.ts', dependencies),
    advance(seconds) { clock += seconds * 1000 }, setStaff, setAdmin(value) { admin = value },
    setFailAudit(value) { failAudit = value }, setLoseCommit(value) { loseCommit = value },
    events: () => db.prepare('SELECT * FROM work_routing_events ORDER BY rowid').all(),
    count: table => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n,
    async available(id, extras = {}) {
      setStaff(id)
      const previous = tabs.get(id), current = { tabId: previous?.tabId || randomUUID(), sequence: previous ? previous.sequence + 1 : 0 }
      tabs.set(id, current)
      return service.savePresence({ action: 'availability', availability: 'available', ...current, visible: true, interactionAgeSeconds: 0, ...extras })
    },
    async enabled() { return service.setRoutingSettings({ enabled: true }) },
  }
}
const request = (path, method, body, origin = 'https://admin.example.test') => new Request(`https://admin.example.test${path}`, { method, headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
const heartbeat = (extra = {}) => ({ action: 'heartbeat', tabId: randomUUID(), sequence: 0, visible: true, interactionAgeSeconds: 0, ...extra })
const context = id => ({ params: Promise.resolve({ id }) })

test('routing defaults off and presence starts away, without automatic claims', async () => {
  const f = fixture(); f.setStaff('a_sales')
  const initial = await f.service.readMyPresence()
  assert.equal(initial.availability, 'away'); assert.equal(initial.eligible, false); assert.equal(initial.routingEnabled, false)
  await f.available('a_sales')
  const result = await f.service.runRoutingSweep()
  assert.equal(result.enabled, false); assert.equal(result.assigned, 0)
  assert.equal(f.count('followup_assignments'), 1); assert.equal(f.count('chat_assignments'), 0)
  assert.ok(f.calls.some(call => /pg_advisory_xact_lock/.test(call.sql))); f.db.close()
})

test('buying and finance can declare current availability without receiving sales or chat work', async () => {
  const f = fixture()
  f.db.exec("INSERT INTO staff_members VALUES('buyer','Buyer','buyer@example.test','buying_team','active','limited'),('finance','Finance','finance@example.test','finance_team','active','limited'); INSERT INTO staff_credentials VALUES('buyer',1),('finance',1)")
  assert.equal((await f.available('buyer')).eligible, true)
  assert.equal((await f.available('finance')).eligible, true)
  await f.enabled()
  const overview = await f.service.getRoutingOverview()
  assert.deepEqual(overview.eligibleUsers, { sales: 0, support: 0, buying: 1, finance: 1 })
  assert.equal((await f.service.runRoutingSweep()).assigned, 0)
})

test('presence reasons distinguish visible activity, hidden tabs, idle, expired, away and ineligible roles', async () => {
  const f = fixture(); f.setStaff('a_sales')
  const tabId = randomUUID()
  let result = await f.service.savePresence({ ...heartbeat({ tabId }), action: 'availability', availability: 'available' })
  assert.equal(result.reason, 'available'); assert.equal(result.eligible, true)
  result = await f.service.savePresence(heartbeat({ tabId, sequence: 1, visible: false }))
  assert.equal(result.reason, 'hidden')
  result = await f.service.savePresence(heartbeat({ tabId, sequence: 2, interactionAgeSeconds: 301 }))
  assert.equal(result.reason, 'idle')
  result = await f.service.savePresence(heartbeat({ tabId, sequence: 3, interactionAgeSeconds: null }))
  assert.equal(result.reason, 'idle')
  f.advance(91); assert.equal((await f.service.readMyPresence()).reason, 'expired')
  result = await f.service.savePresence({ ...heartbeat({ tabId, sequence: 4 }), action: 'availability', availability: 'away' })
  assert.equal(result.reason, 'away')
  assert.equal((await f.available('developer')).reason, 'ineligible')
  f.db.close()
})

test('any current visible active tab qualifies and older hidden/visible messages cannot roll state back', async () => {
  const f = fixture(); f.setStaff('a_sales')
  const a = randomUUID(), b = randomUUID()
  await f.service.savePresence({ ...heartbeat({ tabId: a }), action: 'availability', availability: 'available' })
  await f.service.savePresence(heartbeat({ tabId: b }))
  assert.equal((await f.service.savePresence(heartbeat({ tabId: a, sequence: 4, visible: false }))).eligible, true)
  await f.service.savePresence(heartbeat({ tabId: b, sequence: 4, visible: false }))
  assert.equal((await f.service.savePresence(heartbeat({ tabId: a, sequence: 2 }))).reason, 'hidden')
  assert.equal(f.db.prepare('SELECT sequence FROM staff_presence_tabs WHERE tab_id=?').get(a).sequence, 4)
  await f.service.savePresence({ ...heartbeat({ tabId: a, sequence: 6 }), action: 'availability', availability: 'away' })
  assert.equal((await f.service.savePresence({ ...heartbeat({ tabId: a, sequence: 5 }), action: 'availability', availability: 'available' })).availability, 'away')
  assert.equal((await f.service.savePresence(heartbeat({ tabId: b, sequence: 7 }))).availability, 'away')
  assert.equal(f.events().filter(row => row.action === 'availability_changed').length, 2)
  f.db.close()
})

test('expired tabs remain sequencing tombstones without exhausting the current-tab cap after reloads', async () => {
  const f = fixture(); f.setStaff('a_sales')
  for (let i = 0; i < 20; i++) await f.service.savePresence(heartbeat())
  await assert.rejects(f.service.savePresence(heartbeat()), error => error.status === 429)
  f.advance(91)
  await f.service.savePresence({ ...heartbeat(), action: 'availability', availability: 'available' })
  assert.equal(f.count('staff_presence_tabs'), 21)
  assert.equal((await f.service.readMyPresence()).eligible, true)
  f.db.close()
})

test('revoked/expired or changed staff sessions cannot remain routable or renew presence', async () => {
  const f = fixture(); await f.available('a_sales'); await f.enabled()
  f.db.prepare("UPDATE staff_credentials SET session_version=2 WHERE staff_id='a_sales'").run()
  assert.equal((await f.service.readMyPresence()).reason, 'expired')
  assert.equal((await f.service.runRoutingSweep()).assigned, 0)
  await assert.rejects(f.service.savePresence(heartbeat()), error => error.code === 'ACCESS_CHANGED')
  f.setStaff('a_sales', { exp: Math.floor(Date.parse('2026-11-28T11:00:00Z') / 1000) })
  await assert.rejects(f.service.savePresence(heartbeat()), error => error.status === 401)
  f.setStaff('a_sales'); f.db.prepare("UPDATE staff_members SET status='inactive' WHERE id='a_sales'").run()
  await assert.rejects(f.service.savePresence(heartbeat()), error => error.status === 401)
  f.db.close()
})

test('eligible users receive oldest actionable work by least active load; existing and terminal records stay untouched', async () => {
  const f = fixture(); await f.available('a_sales'); await f.available('b_sales'); await f.available('support'); await f.enabled()
  const result = await f.service.runRoutingSweep()
  assert.equal(result.assigned, 6)
  assert.equal(result.assignments[0].recordId, CHAT)
  assert.deepEqual(result.assignments.filter(row => row.recordType === 'chat').map(row => row.staffId), ['support', 'support'])
  const sales = result.assignments.filter(row => row.recordType !== 'chat')
  assert.deepEqual(sales.map(row => row.staffId), ['a_sales', 'b_sales', 'a_sales', 'b_sales'])
  assert.equal(f.db.prepare("SELECT staff_id FROM followup_assignments WHERE record_id='manual'").get().staff_id, 'inactive')
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM followup_assignments WHERE record_id IN ('cancelled','3')").get().n, 0)
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM chat_assignments WHERE conversation_id=?').get(CLOSED_CHAT).n, 0)
  const assignedEvents = f.events().filter(row => row.action === 'work_assigned')
  assert.equal(assignedEvents.length, 6)
  assert.ok(assignedEvents.every(row => row.actor_id === 'system' && row.outcome === 'assigned'))
  assert.doesNotMatch(JSON.stringify(assignedEvents), /private-email|private-page|Please check/)
  const overview = await f.service.getRoutingOverview()
  assert.deepEqual(overview.backlog, { orders: 0, quotes: 0, chats: 0 })
  assert.deepEqual(overview.eligibleUsers, { sales: 2, support: 1, buying: 0, finance: 0 })
  f.db.close()
})

test('no eligible department leaves an honest backlog while other eligible work still routes', async () => {
  const f = fixture(); await f.available('support'); await f.enabled()
  const result = await f.service.runRoutingSweep()
  assert.equal(result.assigned, 2)
  assert.ok(result.assignments.every(row => row.recordType === 'chat'))
  const report = await f.service.getRoutingOverview()
  assert.deepEqual(report.backlog, { orders: 2, quotes: 2, chats: 0 })
  assert.deepEqual(report.eligibleUsers, { sales: 0, support: 1, buying: 0, finance: 0 })
  f.db.close()
})

test('concurrent bounded sweeps create one owner and one audit per record without reassignment', async () => {
  const f = fixture(); await f.available('a_sales'); await f.available('support'); await f.enabled()
  const results = await Promise.all([f.service.runRoutingSweep({ limit: 2 }), f.service.runRoutingSweep({ limit: 2 }), f.service.runRoutingSweep({ limit: 100 })])
  assert.equal(results.reduce((sum, result) => sum + result.assigned, 0), 6)
  assert.equal(results[2].limit, 20)
  assert.equal((await f.service.runRoutingSweep()).assigned, 0)
  assert.equal(f.events().filter(row => row.action === 'work_assigned').length, 6)
  f.db.close()
})

test('assignment audit failures roll the whole claim batch back and do not fake success', async () => {
  const f = fixture(); await f.available('a_sales'); await f.available('support'); await f.enabled(); f.setFailAudit(true)
  await assert.rejects(f.service.runRoutingSweep(), error => error.status === 503)
  assert.equal(f.count('followup_assignments'), 1); assert.equal(f.count('chat_assignments'), 0)
  f.setFailAudit(false)
  assert.equal((await f.service.runRoutingSweep()).assigned, 6)
  f.db.close()
})

test('presence/settings changes are audited atomically and settings honor stale version guards', async () => {
  const f = fixture(); f.setStaff('a_sales'); f.setFailAudit(true)
  await assert.rejects(f.available('a_sales'), error => error.status === 503)
  assert.equal(f.count('staff_presence_tabs'), 0); assert.equal(f.count('staff_work_presence'), 0)
  await assert.rejects(f.enabled(), error => error.status === 503)
  assert.equal(f.db.prepare('SELECT enabled FROM work_routing_settings').get().enabled, 0)
  f.setFailAudit(false)
  const before = await f.service.getRoutingOverview(); f.advance(1)
  await f.service.setRoutingSettings({ enabled: true, expectedUpdatedAt: before.settings.updatedAt })
  await assert.rejects(f.service.setRoutingSettings({ enabled: false, expectedUpdatedAt: before.settings.updatedAt }), error => error.code === 'ROUTING_STALE')
  assert.equal(f.events().at(-1).actor_id, 'admin:owner@example.test')
  f.db.close()
})

test('global eligible counts are not truncated by the admin staff display cap', async () => {
  const f = fixture()
  const member = f.db.prepare("INSERT INTO staff_members VALUES(?,?,?,'sales_agent','active','limited')"), credentials = f.db.prepare('INSERT INTO staff_credentials VALUES(?,1)'), presence = f.db.prepare("INSERT INTO staff_work_presence(staff_id,availability) VALUES(?,'available')"), tab = f.db.prepare('INSERT INTO staff_presence_tabs VALUES(?,?,0,1,?,?,1,?,?,?)')
  for (let i = 0; i < 505; i++) {
    const id = `global-${i}`; member.run(id, `Global ${i}`, `${id}@example.test`); credentials.run(id); presence.run(id)
    tab.run(id, randomUUID(), '2026-11-28T12:00:00.000Z', '2026-11-28T12:00:00.000Z', '2026-11-28T20:00:00.000Z', 'sales_agent', `${id}@example.test`)
  }
  const report = await f.service.getRoutingOverview()
  assert.equal(report.staff.length, 500); assert.equal(report.limits.staffTotal, 510); assert.equal(report.limits.staffTruncated, true)
  assert.equal(report.eligibleUsers.sales, 505)
  f.db.close()
})

test('assignment version changes when actual owned work changes and scoped staff chats expose only assigned data', async () => {
  const f = fixture(); await f.available('support'); await f.enabled()
  const before = await f.service.readMyPresence(); await f.service.runRoutingSweep(); const after = await f.service.readMyPresence()
  assert.notEqual(after.assignmentVersion, before.assignmentVersion); assert.equal(after.assignments.chats, 2)
  const index = await f.service.listAssignedChats({ pageSize: 1 })
  assert.equal(index.conversations.length, 1); assert.equal(index.pagination.total, 2); assert.equal(index.pagination.hasMore, true)
  assert.doesNotMatch(JSON.stringify(index), /private-email|private-guest|private-page/)
  const detail = await f.service.getAssignedChat(CHAT)
  assert.equal(detail.messages[0].body, 'Please check my order.')
  assert.equal(detail.conversation.sourceUrl, `/staff/support?chatId=${CHAT}`)
  assert.equal(f.events().filter(row => row.action === 'chat_opened').length, 0)
  f.setStaff('a_sales'); await assert.rejects(f.service.getAssignedChat(CHAT), error => error.status === 403)
  f.setStaff('support'); f.db.prepare('UPDATE chat_assignments SET staff_id=? WHERE conversation_id=?').run('inactive', CHAT)
  await assert.rejects(f.service.getAssignedChat(CHAT), error => error.status === 404)
  await assert.rejects(f.service.saveAssignedChat(CHAT, { action: 'mark_read' }), error => error.status === 404)
  f.db.close()
})

test('assigned support replies save atomically and exact retry is idempotent and owner/body bound', async () => {
  const f = fixture(); await f.available('support'); await f.enabled(); await f.service.runRoutingSweep()
  const input = { action: 'reply', requestId: randomUUID(), body: 'We are checking the recorded fitment details.' }
  const results = await Promise.all([f.service.saveAssignedChat(CHAT, input), f.service.saveAssignedChat(CHAT, input)])
  assert.deepEqual(results.map(row => row.duplicate).sort(), [false, true])
  assert.ok(results.every(row => row.saved === true && row.messageId === input.requestId))
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM chat_messages WHERE id=?').get(input.requestId).n, 1)
  assert.equal(f.count('staff_chat_reply_receipts'), 1)
  assert.equal(f.events().filter(row => row.action === 'chat_replied').length, 1)
  assert.doesNotMatch(JSON.stringify(f.events()), /We are checking/)
  assert.equal(f.events().at(-1).actor_id, 'support')
  await assert.rejects(f.service.saveAssignedChat(CHAT, { ...input, body: 'Different text' }), error => error.code === 'CHAT_REPLY_MISMATCH')
  await assert.rejects(f.service.saveAssignedChat(OTHER_CHAT, input), error => error.code === 'CHAT_REPLY_MISMATCH')
  const row = f.db.prepare('SELECT * FROM chat_conversations WHERE id=?').get(CHAT)
  assert.equal(row.unread_for_customer, 1); assert.equal(row.unread_for_admin, 0)
  f.db.close()
})

test('unknown reply commit is recoverable with the original request and never creates a second message', async () => {
  const f = fixture(); await f.available('support'); await f.enabled(); await f.service.runRoutingSweep()
  const input = { action: 'reply', requestId: randomUUID(), body: 'A factual customer reply.' }
  f.setLoseCommit(true)
  await assert.rejects(f.service.saveAssignedChat(CHAT, input), error => error.code === 'WORK_SAVE_UNCERTAIN')
  f.setLoseCommit(false)
  const result = await f.service.saveAssignedChat(CHAT, input)
  assert.equal(result.saved, true); assert.equal(result.duplicate, true)
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM chat_messages WHERE id=?').get(input.requestId).n, 1)
  f.db.close()
})

test('chat audit failure rolls reply, unread state and receipt back; opens/status updates have explicit audits', async () => {
  const f = fixture(); await f.available('support'); await f.enabled(); await f.service.runRoutingSweep()
  f.setFailAudit(true)
  await assert.rejects(f.service.saveAssignedChat(CHAT, { action: 'reply', requestId: randomUUID(), body: 'Must roll back' }), error => error.status === 503)
  assert.equal(f.count('chat_messages'), 1); assert.equal(f.count('staff_chat_reply_receipts'), 0)
  assert.equal(f.db.prepare('SELECT unread_for_admin FROM chat_conversations WHERE id=?').get(CHAT).unread_for_admin, 1)
  f.setFailAudit(false)
  await f.service.saveAssignedChat(CHAT, { action: 'mark_read' })
  await f.service.saveAssignedChat(CHAT, { action: 'set_status', status: 'closed' })
  assert.equal((await f.service.readMyPresence()).assignments.chats, 1)
  assert.deepEqual(f.events().slice(-2).map(row => row.action), ['chat_opened', 'chat_status_saved'])
  f.db.close()
})

test('chat history is bounded to the latest100 with explicit truncation and chronological output', async () => {
  const f = fixture(); await f.available('support'); await f.enabled(); await f.service.runRoutingSweep()
  const insert = f.db.prepare("INSERT INTO chat_messages VALUES(?,?,'customer',?,0,?)")
  for (let i = 0; i < 110; i++) insert.run(`history-${String(i).padStart(3, '0')}`, CHAT, `Message ${i}`, new Date(Date.parse('2026-11-28T09:00:00Z') + i * 1000).toISOString())
  const result = await f.service.getAssignedChat(CHAT)
  assert.equal(result.messageLimit, 100); assert.equal(result.messages.length, 100); assert.equal(result.hasMore, true)
  assert.equal(result.messages[0].body, 'Message 10'); assert.equal(result.messages.at(-1).body, 'Message 109')
  f.db.close()
})

test('staff/admin routes fail closed, validate origin/bounds, and only schedule after a successful eligible heartbeat', async () => {
  const f = fixture()
  assert.equal((await f.presenceRoute.GET()).status, 401)
  f.setStaff('a_sales')
  assert.equal((await f.presenceRoute.POST(request('/api/staff/presence', 'POST', heartbeat(), 'https://other.example.test'))).status, 403)
  assert.equal((await f.presenceRoute.POST(request('/api/staff/presence', 'POST', { ...heartbeat(), staffId: 'support' }))).status, 400)
  assert.equal((await f.presenceRoute.POST(request('/api/staff/presence', 'POST', { ...heartbeat(), sequence: -1 }))).status, 400)
  assert.equal((await f.presenceRoute.POST(request('/api/staff/presence', 'POST', { ...heartbeat(), interactionAgeSeconds: -1 }))).status, 400)
  await f.enabled()
  const response = await f.presenceRoute.POST(request('/api/staff/presence', 'POST', { ...heartbeat(), action: 'availability', availability: 'available' }))
  assert.equal(response.status, 200); assert.equal(f.scheduled.length, 1)
  f.setAdmin(null); assert.equal((await f.adminRoute.GET()).status, 401)
  assert.equal((await f.adminRoute.POST(request('/api/admin/work-routing', 'POST', { action: 'sweep' }))).status, 401)
  const oversized = request('/api/staff/presence', 'POST', { text: 'x'.repeat(9000) })
  assert.equal((await f.presenceRoute.POST(oversized)).status, 413)
  f.db.close()
})

test('all-access administrator revocation is rechecked under lock and manual sweeps record the requester', async () => {
  const f = fixture(); await f.available('a_sales'); await f.enabled()
  f.db.prepare("UPDATE staff_members SET access_level='all' WHERE id='support'").run()
  f.setAdmin({ email: 'support@example.test', source: 'staff', staffId: 'support', staffRole: 'support_team', name: 'Support Admin' })
  const result = await f.service.runAdminRoutingSweep()
  assert.equal(result.assigned, 4)
  assert.ok(f.events().filter(row => row.action === 'work_assigned').every(row => row.actor_id === 'support'))
  f.db.prepare("UPDATE staff_members SET access_level='limited' WHERE id='support'").run()
  await assert.rejects(f.service.setRoutingSettings({ enabled: false }), error => error.status === 401)
  await assert.rejects(f.service.runAdminRoutingSweep(), error => error.status === 401)
  f.db.close()
})

test('missing routing migration returns useful503 rather than empty data or successful writes', async () => {
  const f = fixture(); f.setStaff('a_sales'); f.db.exec('DROP TABLE staff_presence_tabs')
  const response = await f.presenceRoute.GET(), body = await response.json()
  assert.equal(response.status, 503); assert.equal(body.code, 'WORK_ROUTING_STORAGE_UNAVAILABLE')
  assert.match(body.error, /reviewed staff-access, live-chat and work-routing migrations/)
  assert.equal(body.assignments, undefined)
  f.db.close()
})

test('cron requires its configured secret and missing/spoofed scheduler headers never authorize a sweep', async t => {
  const f = fixture(), original = process.env.CRON_SECRET
  t.after(() => { if (original === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = original; f.db.close() })
  delete process.env.CRON_SECRET
  assert.equal((await f.cronRoute.GET(new Request('https://example.test/api/cron/work-routing', { headers: { 'x-vercel-cron': '1' } }))).status, 401)
  process.env.CRON_SECRET = 'private-test-secret'
  assert.equal((await f.cronRoute.GET(new Request('https://example.test/api/cron/work-routing', { headers: { authorization: 'Bearer wrong' } }))).status, 401)
  const response = await f.cronRoute.GET(new Request('https://example.test/api/cron/work-routing', { headers: { authorization: 'Bearer private-test-secret' } }))
  assert.equal(response.status, 200); assert.equal((await response.json()).enabled, false)
})

test('post-response schedule is bounded and source creation hooks run only after saved source work', async () => {
  const callbacks = [], sweeps = []
  const scheduled = load('lib/work-routing-schedule.ts', { 'server-only': {}, 'next/server': { after: fn => callbacks.push(fn) }, '@/lib/work-routing': { runRoutingSweep: async value => sweeps.push(value) } })
  scheduled.scheduleWorkRouting({ recordType: 'quote', recordId: '42' })
  assert.equal(sweeps.length, 0); await callbacks.shift()()
  assert.deepEqual(sweeps[0], { limit: 1, recordType: 'quote', recordId: '42' })
  scheduled.scheduleWorkRouting(); await callbacks.shift()(); assert.deepEqual(sweeps[1], { limit: 5 })
  const source = readFileSync('lib/followup.ts', 'utf8'), chat = readFileSync('lib/live-chat.ts', 'utf8')
  assert.match(source, /const lead = mapLead\(rows\[0\]\)\s+scheduleWorkRouting\(\{ recordType: "quote"/)
  assert.match(source, /await client.query\("COMMIT"\)\s+const order = mapOrder\(rows\[0\]\)\s+scheduleWorkRouting\(\{ recordType: "order"/)
  assert.ok(chat.indexOf('if (isNew) scheduleWorkRouting') > chat.indexOf('SET last_message_at = now(), unread_for_admin = true'))
})

test('real quote/order creation registers routing only after a successful insert or transaction commit', async () => {
  const queued = [], statements = []
  let failLead = false, failOrderCommit = false, committed = false
  const pool = {
    async query(sql) {
      if (sql.includes('INSERT INTO public.leads')) {
        if (failLead) throw Error('lead insert rejected')
        return { rows: [{ id: 42, status: 'new', created_at: '2026-11-28T12:00:00Z' }] }
      }
      return { rows: [] }
    },
    async connect() { return {
      async query(sql, args) {
        statements.push(sql)
        if (sql === 'COMMIT') { if (failOrderCommit) throw Error('order commit uncertain'); committed = true }
        if (sql.includes('INSERT INTO public.orders')) return { rows: [{ id: args[0], ordernumber: 'AUA-TEST', status: 'pending', items: [], createdat: '2026-11-28T12:00:00Z' }] }
        return { rows: [] }
      }, release() {},
    } },
  }
  const followup = load('lib/followup.ts', { 'server-only': {}, '@/lib/db': { pool }, '@/lib/order-status': { parseStatusHistory: () => [] }, '@/lib/record-activity': {}, '@/lib/work-routing-schedule': { scheduleWorkRouting: value => { if (value.recordType === 'order') assert.equal(committed, true); queued.push(value) } } })
  const quote = { fullName: 'Test', phone: '5550100', email: 'test@example.test', partType: 'Engine', make: 'Example', source: 'form' }
  await followup.createQuoteLead(quote); assert.deepEqual(queued, [{ recordType: 'quote', recordId: '42' }])
  failLead = true; await assert.rejects(followup.createQuoteLead(quote), /lead insert rejected/); assert.equal(queued.length, 1)
  const order = { customerName: 'Test', customerEmail: 'test@example.test', customerPhone: '5550100', shippingAddress: 'Test', items: [], subtotal: 100, tax: 0, shippingCost: 0, totalAmount: 100 }
  const created = await followup.createOrder(order)
  assert.deepEqual(queued[1], { recordType: 'order', recordId: created.id })
  committed = false; failOrderCommit = true
  await assert.rejects(followup.createOrder(order), /order commit uncertain/)
  assert.equal(queued.length, 2); assert.equal(statements.at(-1), 'ROLLBACK')
})

test('real new-chat hook waits for the initial message and unread state and never runs after a failed message insert', async () => {
  let messageSaved = false, unreadSaved = false, failMessage = false
  const queued = []
  const pool = { async query(sql, args) {
    if (sql.includes('SELECT * FROM chat_conversations WHERE guest_id')) return { rows: [] }
    if (sql.includes('INSERT INTO chat_conversations')) return { rows: [{ id: args[0], guest_id: args[1], status: 'open', last_message_at: '2026-11-28T12:00:00Z', created_at: '2026-11-28T12:00:00Z' }] }
    if (sql.includes('INSERT INTO chat_messages')) { if (failMessage) throw Error('message insert failed'); messageSaved = true }
    if (sql.includes('unread_for_admin = true')) unreadSaved = true
    return { rows: [] }
  } }
  const chat = load('lib/live-chat.ts', { '@/lib/db': { pool }, '@/lib/work-routing-schedule': { scheduleWorkRouting: value => { assert.equal(messageSaved, true); assert.equal(unreadSaved, true); queued.push(value) } } })
  const result = await chat.addCustomerMessage({ guestId: 'guest', body: 'Please help.' })
  assert.equal(result.isNew, true); assert.deepEqual(queued, [{ recordType: 'chat', recordId: result.conversationId }])
  messageSaved = false; unreadSaved = false; failMessage = true
  await assert.rejects(chat.addCustomerMessage({ guestId: 'guest-two', body: 'Another question.' }), /message insert failed/)
  assert.equal(queued.length, 1)
})
