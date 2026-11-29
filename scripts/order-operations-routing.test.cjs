const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')
function load(path, dependencies = {}) {
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const module = { exports: {} }
  new Function('require', 'module', 'exports', output)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
class AccessError extends Error { constructor(message = 'Sign in.', status = 401, code = 'UNAUTHORIZED') { super(message); this.status = status; this.code = code } }
const now = '2026-11-28T14:00:00.000Z'
const ids = Array.from({ length: 12 }, (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`)
function fixture() {
  const db = new DatabaseSync(':memory:'); db.function('test_now', () => now)
  db.exec(`CREATE TABLE orders(id TEXT PRIMARY KEY,status TEXT); INSERT INTO orders VALUES('one','paid'),('two','confirmed'),('cancelled','cancelled');
    CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    INSERT INTO staff_members VALUES('buyer-a','Buyer A','a@example.test','buying_team','active','limited'),('buyer-b','Buyer B','b@example.test','buying_team','active','limited'),('finance','Finance','f@example.test','finance_team','active','limited'),('support','Support','s@example.test','support_team','active','limited');
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,session_version INTEGER); INSERT INTO staff_credentials SELECT id,1 FROM staff_members;
    CREATE TABLE chat_conversations(id TEXT PRIMARY KEY,status TEXT);`)
  for (const path of ['scripts/work-routing.sql', 'scripts/order-operations.sql']) db.exec(readFileSync(path, 'utf8').replace(/public\./g, '').replace(/DEFAULT NOW\(\)/gi, 'DEFAULT (test_now())').replace(/ALTER TABLE[^;]+;/g, ''))
  db.exec(`INSERT INTO order_ops_orders(order_id) SELECT id FROM orders;
    INSERT INTO staff_work_presence(staff_id,availability) SELECT id,'available' FROM staff_members;
    INSERT INTO staff_presence_tabs(staff_id,tab_id,sequence,visible,last_seen_at,last_interaction_at,session_version,session_expires_at,staff_role,staff_email)
      SELECT id,id,1,TRUE,'${now}','${now}',1,'2026-11-28T18:00:00.000Z',role,email FROM staff_members;`)
  db.prepare('INSERT INTO order_ops_suppliers(id,name) VALUES(?,?)').run(ids[0], 'Sample yard')
  const insertPo = db.prepare('INSERT INTO order_ops_purchase_orders(id,order_id,supplier_id,buyer_id,status,created_at) VALUES(?,?,?,?,?,?)')
  for (const [id, order, owner, status] of [[ids[1], 'one', null, 'draft'], [ids[2], 'two', null, 'sent'], [ids[3], 'one', 'buyer-a', 'confirmed'], [ids[4], 'one', null, 'received'], [ids[5], 'cancelled', null, 'draft']]) insertPo.run(id, order, ids[0], owner, status, '2026-11-28T10:00:00.000Z')
  const insertCase = db.prepare('INSERT INTO order_ops_cases(id,order_id,kind,title,status,created_at) VALUES(?,?,?,?,?,?)')
  for (const [id, kind, status] of [[ids[6], 'support', 'open'], [ids[7], 'supplier_recovery', 'awaiting_supplier'], [ids[8], 'customer_refund', 'approved'], [ids[9], 'dispute', 'settled'], [ids[10], 'store_credit', 'open']]) insertCase.run(id, 'one', kind, 'Sample case', status, '2026-11-28T11:00:00.000Z')
  let actor = { id: 'owner', name: 'Owner', role: 'admin', source: 'owner', administrator: true, email: 'owner@example.test', sessionVersion: null }, failAudit = false, loseCommit = false, verifyDenied = false, lock = Promise.resolve(), preclaim = null
  const calls = []
  async function query(sql, values = []) {
    calls.push({ sql, values })
    if (/pg_advisory_xact_lock/.test(sql)) { if (/order-operations:'/.test(sql) && preclaim) { const action = preclaim; preclaim = null; action() } return { rows: [] } }
    if (failAudit && sql.includes('INSERT INTO public.order_ops_events')) throw Error('private-audit-detail')
    const binds = []
    const translated = sql.replace(/public\./g, '').replace(/ FOR (UPDATE|SHARE)(?: OF [a-zA-Z_,]+)?/g, '').replace(/::(?:text|int|boolean|jsonb)/g, '').replace(/\$(\d+)/g, (_, number) => { const value = values[Number(number) - 1] ?? null; binds.push(typeof value === 'boolean' ? Number(value) : value); return '?' })
    try {
      const rows = db.prepare(translated).all(...binds).map(row => ({ ...row, ...('enabled' in row ? { enabled: !!row.enabled } : {}) }))
      return { rows, rowCount: rows.length }
    } catch (error) { if (/no such table/.test(error.message)) error.code = '42P01'; throw error }
  }
  const database = { query, async connect() {
    let unlock
    return { async query(sql, values) {
      if (sql === 'BEGIN') { const previous = lock; lock = new Promise(resolve => { unlock = resolve }); await previous; db.exec(sql); return { rows: [] } }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') { try { db.exec(sql) } finally { unlock?.(); unlock = null } if (sql === 'COMMIT' && loseCommit) throw Error('commit response lost'); return { rows: [] } }
      return query(sql, values)
    }, release() { unlock?.() } }
  } }
  const portal = { PortalAccessError: AccessError, requirePortalEmployee: async () => { if (!actor) throw new AccessError(); if (!actor.administrator) throw new AccessError('Admin required.', 403); return actor }, verifyPortalEmployee: async () => { if (verifyDenied) throw new AccessError('Access changed.'); } }
  const policy = load('lib/work-routing-policy.ts')
  const routing = load('lib/order-operations-routing.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/portal-employee': portal, '@/lib/work-routing-policy': policy })
  const service = routing.createOperationsRoutingService({ database, actor: portal.requirePortalEmployee, verify: portal.verifyPortalEmployee, now: () => new Date(now) })
  const http = load('lib/order-operations-routing-http.ts', { 'server-only': {}, '@/lib/order-operations-routing': routing, '@/lib/portal-employee': portal, '@/lib/request-origin': load('lib/request-origin.ts') })
  const routes = { '@/lib/order-operations-routing': { ...routing, getOperationsRoutingOverview: service.getOverview, runAdminOperationsRoutingSweep: service.runAdminSweep, runOrderOperationsRoutingSweep: service.sweep }, '@/lib/order-operations-routing-http': http }
  return { db, calls, service, route: load('app/api/admin/order-operations-routing/route.ts', routes), cron: load('app/api/cron/order-operations-routing/route.ts', routes),
    enable: () => db.exec('UPDATE work_routing_settings SET enabled=TRUE'), setActor: value => { actor = value }, denyVerify: () => { verifyDenied = true }, auditFailure: () => { failAudit = true }, loseCommit: value => { loseCommit = value }, beforeClaim: action => { preclaim = action } }
}
test('operations routing starts paused and claims only eligible departments with least active load', async () => {
  const f = fixture(); assert.equal((await f.service.sweep()).assigned, 0); f.enable()
  const result = await f.service.sweep()
  assert.equal(result.assigned, 6)
  assert.equal(result.assignments.find(item => item.entityId === ids[1]).staffId, 'buyer-b')
  for (const item of result.assignments) {
    if (item.entityId === ids[6]) assert.equal(item.staffId, 'support')
    if ([ids[8], ids[10]].includes(item.entityId)) assert.equal(item.staffId, 'finance')
    if (item.entityId === ids[7]) assert.match(item.staffId, /^buyer-/)
  }
  assert.equal(f.db.prepare('SELECT buyer_id FROM order_ops_purchase_orders WHERE id=?').get(ids[3]).buyer_id, 'buyer-a')
  for (const id of [ids[4], ids[5]]) assert.equal(f.db.prepare('SELECT buyer_id FROM order_ops_purchase_orders WHERE id=?').get(id).buyer_id, null)
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM order_ops_events').get().n, 6)
  assert.equal(f.db.prepare("SELECT version FROM order_ops_orders WHERE order_id='one'").get().version, 6)
  assert.equal((await f.service.sweep()).assigned, 0)
})
test('revoked credentials, stale heartbeat, hidden tabs and inactive users leave work waiting', async () => {
  const f = fixture(); f.enable()
  f.db.exec("UPDATE staff_credentials SET session_version=2 WHERE staff_id='buyer-a'; UPDATE staff_presence_tabs SET visible=FALSE WHERE staff_id='buyer-b'; UPDATE staff_presence_tabs SET last_seen_at='2026-11-28T12:00:00Z' WHERE staff_id='finance'; UPDATE staff_members SET status='inactive' WHERE id='support'")
  assert.equal((await f.service.sweep()).assigned, 0)
  assert.deepEqual((await f.service.getOverview()).waiting, { purchaseOrders: 2, supportCases: 1, supplierRecoveries: 1, financialCases: 2 })
})
test('concurrent bounded sweeps preserve one owner and one audit, including intervening manual claims', async () => {
  const f = fixture(); f.enable()
  f.beforeClaim(() => f.db.prepare('UPDATE order_ops_purchase_orders SET buyer_id=? WHERE id=?').run('manual-owner', ids[1]))
  const results = await Promise.all([f.service.sweep({ limit: 3 }), f.service.sweep({ limit: 3 }), f.service.sweep({ limit: 3 })])
  assert.equal(results.reduce((sum, item) => sum + item.assigned, 0), 5)
  assert.equal(f.db.prepare('SELECT buyer_id FROM order_ops_purchase_orders WHERE id=?').get(ids[1]).buyer_id, 'manual-owner')
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM order_ops_events').get().n, 5)
})
test('audit failure rolls all claims and profile versions back', async () => {
  const f = fixture(); f.enable(); f.auditFailure()
  await assert.rejects(f.service.sweep(), error => error.code === 'OPERATIONS_ROUTING_UNAVAILABLE' && !error.message.includes('private'))
  assert.equal(f.db.prepare('SELECT buyer_id FROM order_ops_purchase_orders WHERE id=?').get(ids[1]).buyer_id, null)
  assert.equal(f.db.prepare("SELECT version FROM order_ops_orders WHERE order_id='one'").get().version, 1)
})
test('unknown commit is reported honestly and a subsequent sweep never reassigns committed work', async () => {
  const f = fixture(); f.enable(); f.loseCommit(true)
  await assert.rejects(f.service.sweep(), error => error.code === 'OPERATIONS_ROUTING_UNCERTAIN')
  f.loseCommit(false); assert.equal((await f.service.sweep()).assigned, 0)
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM order_ops_events').get().n, 6)
})
test('admin route verifies live grants, origin, request shape and preserves explicit requester audit', async () => {
  const f = fixture(); f.enable()
  const request = (body, origin = 'https://portal.example.test') => new Request('https://portal.example.test/api/admin/order-operations-routing', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await f.route.POST(request({ action: 'sweep' }, 'https://other.example'))).status, 403)
  assert.equal((await f.route.POST(request({ action: 'sweep', actor: 'owner' }))).status, 400)
  assert.equal((await f.route.POST(request({ action: 'sweep' }))).status, 200)
  assert.equal(f.db.prepare('SELECT actor_id FROM order_ops_events LIMIT 1').get().actor_id, 'owner')
  f.denyVerify(); assert.equal((await f.route.GET()).status, 401)
  f.setActor(null); assert.equal((await f.route.POST(request({ action: 'sweep' }))).status, 401)
})
test('cron requires configured bearer secret and missing schema is explicit', async () => {
  const f = fixture(), previous = process.env.CRON_SECRET; process.env.CRON_SECRET = 'test-only-cron'
  try {
    assert.equal((await f.cron.GET(new Request('https://portal.example.test/api/cron/order-operations-routing'))).status, 401)
    assert.equal((await f.cron.GET(new Request('https://portal.example.test/api/cron/order-operations-routing', { headers: { authorization: 'Bearer test-only-cron' } }))).status, 200)
    f.db.exec('DROP TABLE order_ops_cases')
    await assert.rejects(f.service.getOverview(), error => error.code === 'OPERATIONS_ROUTING_STORAGE_UNAVAILABLE')
  } finally { if (previous === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = previous }
})
test('operations scheduler awaits bounded sweeps and handles deferred assignment without an untracked promise', async () => {
  const callbacks = [], calls = []
  const scheduler = load('lib/order-operations-schedule.ts', { 'server-only': {}, 'next/server': { after: callback => callbacks.push(callback) }, '@/lib/order-operations-routing': { runOrderOperationsRoutingSweep: async options => { calls.push(options) } } })
  scheduler.scheduleOrderOperationsRouting(); assert.equal(calls.length, 0)
  await callbacks[0](); assert.deepEqual(calls, [{ limit: 5 }])
})
