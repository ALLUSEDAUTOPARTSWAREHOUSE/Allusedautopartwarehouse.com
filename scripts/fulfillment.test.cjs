const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

function load(path, dependencies = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } })
  new Function('require', 'module', 'exports', outputText)(name => name === '@/lib/request-origin' ? load('lib/request-origin.ts', {}) : name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/fulfillment-policy.ts')
const owner = { email: 'owner@example.test', source: 'owner' }
const alice = { id: 'alice', email: 'alice@example.test', name: 'Alice Sales', role: 'sales_agent', accessLevel: 'limited', exp: 9999999999 }
const input = (changes = {}) => ({ eventId: randomUUID(), orderId: 'order_1', expectedEventId: null, carrier: 'UPS', trackingNumber: '1Z-TEST-TRACKING', shipmentStatus: 'tracking_recorded', customerNote: 'Staff-recorded tracking details.', ...changes })

function fixture() {
  const db = new DatabaseSync(':memory:')
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE orders(id TEXT PRIMARY KEY,ordernumber TEXT,status TEXT,userid TEXT,customer_name TEXT,customer_email TEXT,invoice_token TEXT,updatedat TEXT,createdat TEXT);
    CREATE TABLE staff_members(id TEXT PRIMARY KEY,email TEXT,name TEXT,role TEXT,status TEXT,access_level TEXT);
    CREATE TABLE followup_assignments(record_type TEXT,record_id TEXT,staff_id TEXT);
    CREATE TABLE record_activity(id TEXT PRIMARY KEY,actor_id TEXT,actor_name TEXT,actor_role TEXT,record_type TEXT,record_id TEXT,action TEXT,outcome TEXT,source_status TEXT,note TEXT);
    INSERT INTO orders VALUES('order_1','AUA-100','paid','customer_1','Customer One','customer1@example.test','private-invoice-one','2026-11-28','2026-11-27'),('order_2','AUA-200','paid','customer_2','Customer Two','customer2@example.test','private-invoice-two','2026-11-28','2026-11-27'),('order_3','AUA-300','paid','guest','Guest','guest@example.test','private-guest-token','2026-11-28','2026-11-27');
    INSERT INTO staff_members VALUES('alice','alice@example.test','Alice Sales','sales_agent','active','limited'),('bob','bob@example.test','Bob Support','support_team','active','limited'),('all_staff','all@example.test','Full Developer','developer_team','active','all');
    INSERT INTO followup_assignments VALUES('order','order_1','alice'),('order','order_2','bob');`)
  db.exec(readFileSync('scripts/fulfillment.sql', 'utf8').replace(/public\./g, '').replace('id uuid PRIMARY KEY, sequence bigserial NOT NULL UNIQUE', 'sequence INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE').replace(/\buuid\b/g, 'TEXT').replace(/\btimestamptz\b/g, 'TEXT').replace(/\bjsonb\b/g, 'TEXT').replace(/\bboolean\b/g, 'INTEGER').replace(/now\(\)/gi, 'CURRENT_TIMESTAMP'))
  let admin = null, staff = alice, timestamp = new Date('2026-11-28T10:00:00Z'), failAudit = false, failAcknowledgment = false
  let configuration = { ready: true, sender: 'Warehouse <updates@example.test>', origin: 'https://store.example', cronConfigured: true }
  let sendResult = { ok: true, deliveryState: 'accepted', providerId: 'provider-test-id' }, lock = Promise.resolve()
  const calls = [], sent = [], releases = []
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, source })
    if (failAudit && /INSERT INTO public.record_activity/.test(sql)) throw Object.assign(Error('private database audit failure'), { code: '42P01' })
    if (failAcknowledgment && /SET status=\$3,provider_id/.test(sql)) throw Error('lost provider acknowledgement storage')
    const binds = []
    const sqlite = sql.replace(/public\./g, '').replace(/to_jsonb\(s\)->>'access_level'/g, 's.access_level')
      .replace(/=ANY\(\$(\d+)::text\[\]\)/g, '=ANY($$$1)').replace(/=ANY\(\$(\d+)\)/g, ' IN (SELECT value FROM json_each($$$1))')
      .replace(/ILIKE (\$\d+)/g, "LIKE $1 ESCAPE '\\'")
      .replace(/::text|::int/g, '').replace(/ FOR (?:UPDATE(?: OF o)?(?: SKIP LOCKED)?|SHARE)/g, '')
      .replace(/NOW\(\)/gi, 'CURRENT_TIMESTAMP')
      .replace(/\$(\d+)/g, (_, n) => { const value = args[Number(n) - 1]; binds.push(Array.isArray(value) ? JSON.stringify(value) : typeof value === 'boolean' ? Number(value) : value ?? null); return '?' })
    const rows = db.prepare(sqlite).all(...binds).map(row => ({ ...row, ...('automatic_email' in row ? { automatic_email: Boolean(row.automatic_email) } : {}) }))
    return { rows, rowCount: rows.length }
  }
  const database = { query, async connect() { let unlock; return {
    async query(sql, args) { if (sql === 'BEGIN') { const previous = lock; lock = new Promise(resolve => { unlock = resolve }); await previous } return query(sql, args, 'client') },
    release(discard) { releases.push(discard); unlock?.() },
  } } }
  const identity = session => session.source === 'staff' ? { id: session.staffId, name: session.name, role: session.staffRole, accessLevel: 'all' } : { id: `admin:${session.email}`, name: session.email, role: 'admin' }
  const dependencies = { 'server-only': {}, '@/lib/db': { pool: database }, '@/lib/admin-auth': { getAdminSession: async () => admin }, '@/lib/staff-auth': { getStaffSession: async () => staff }, '@/lib/record-activity': { activityActorFromAdminSession: identity }, '@/lib/mailer': { emailFromAddress: () => configuration.sender }, '@/lib/fulfillment-mail': { sendShipmentEmail: () => assert.fail('Unexpected live mail transport') }, '@/lib/fulfillment-policy': policy }
  const module = load('lib/fulfillment.ts', dependencies)
  const service = module.createFulfillmentService({ database, admin: async () => admin, staff: async () => staff, now: () => timestamp, mailConfiguration: () => configuration, send: async (snapshot, key) => { sent.push({ snapshot: structuredClone(snapshot), key }); if (sendResult instanceof Error) throw sendResult; return sendResult } })
  return {
    ...service, module, database, dependencies, db, calls, sent, releases,
    setAdmin: value => { admin = value }, setStaff: value => { staff = value }, setConfiguration: value => { configuration = value },
    setSendResult: value => { sendResult = value }, setFailAudit: value => { failAudit = value }, setFailAcknowledgment: value => { failAcknowledgment = value }, advance: ms => { timestamp = new Date(timestamp.getTime() + ms) },
    jobs: () => db.prepare('SELECT * FROM shipment_email_outbox ORDER BY created_at,id').all(),
    events: () => db.prepare('SELECT * FROM shipment_events ORDER BY sequence').all(),
  }
}

test('shipment reads and writes enforce live assigned scope before pagination and reject developer/anonymous access', async () => {
  const f = fixture()
  assert.deepEqual((await f.listOrders()).orders.map(order => order.id), ['order_1'])
  assert.equal((await f.listOrders("%' OR 1=1 --")).orders.length, 0)
  await assert.rejects(f.readOrder('order_2'), error => error.status === 404)
  await assert.rejects(f.saveShipment(input({ orderId: 'order_2' })), error => error.status === 404)
  await assert.rejects(f.saveShipment(input({ actorId: 'all_staff', allAccess: true })), error => error.status === 400)
  f.setStaff({ ...alice, role: 'developer_team' })
  await assert.rejects(f.listOrders(), error => error.status === 403)
  f.setStaff(null)
  await assert.rejects(f.readOrder('order_1'), error => error.status === 401)
  assert.equal(f.events().length, 0)
  f.db.close()
})

test('tracking, manual timeline, identity audit and held notification commit together without inferring order delivery', async () => {
  const f = fixture(), request = input()
  const saved = await f.saveShipment(request)
  assert.equal(saved.emailStatus, 'held')
  assert.equal(saved.shipment.evidence, 'manual_staff_entry')
  assert.equal(f.db.prepare('SELECT status FROM orders WHERE id=?').get('order_1').status, 'paid')
  assert.equal(f.events()[0].actor_id, 'alice')
  assert.equal(f.db.prepare('SELECT action FROM record_activity').get().action, 'tracking_saved')
  assert.equal(f.jobs().length, 1)
  assert.equal(f.jobs()[0].status, 'held')
  assert.equal((await f.processOutbox()).processed, 0)
  assert.equal(f.sent.length, 0)
  const detail = await f.readOrder('order_1')
  assert.equal(detail.current.eventId, request.eventId)
  assert.doesNotMatch(JSON.stringify(detail), /customer1@example|private-invoice|actor_id|payload_hash/)
  const writes = f.calls.filter(call => /INSERT INTO public\.(shipment_events|order_shipments|record_activity|shipment_email_outbox)/.test(call.sql))
  assert.equal(writes.length, 4)
  assert.ok(writes.every(call => call.source === 'client'))
  f.db.close()
})

test('same-request retries and unchanged submissions never duplicate tracking events or emails; stale/different payloads conflict', async () => {
  const f = fixture(), first = input()
  await f.saveShipment(first)
  assert.equal((await f.saveShipment(first)).duplicate, true)
  assert.equal((await f.saveShipment(input({ expectedEventId: first.eventId }))).unchanged, true)
  await assert.rejects(f.saveShipment({ ...first, trackingNumber: 'different-tracking' }), error => error.status === 409)
  await assert.rejects(f.saveShipment(input({ trackingNumber: 'different-tracking' })), error => error.status === 409)
  assert.equal(f.events().length, 1); assert.equal(f.jobs().length, 1)
  f.db.close()
})

test('audit failure rolls back shipment/current pointer/outbox; concurrent first saves produce one winner', async () => {
  const f = fixture()
  f.setFailAudit(true)
  await assert.rejects(f.saveShipment(input()), error => error.code === 'SHIPMENT_STORAGE_UNAVAILABLE')
  assert.equal(f.events().length, 0); assert.equal(f.jobs().length, 0)
  assert.equal(f.db.prepare('SELECT count(*) n FROM order_shipments').get().n, 0)
  f.setFailAudit(false)
  const results = await Promise.allSettled([f.saveShipment(input()), f.saveShipment(input({ trackingNumber: 'another-tracking' }))])
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.equal(results.find(result => result.status === 'rejected').reason.status, 409)
  assert.equal(f.events().length, 1); assert.equal(f.jobs().length, 1)
  f.db.close()
})

test('Auto mode is admin-only, default off, configuration-gated, auditable and does not release held events', async () => {
  const f = fixture()
  await f.saveShipment(input())
  await assert.rejects(f.setAutomaticEmail(true), error => error.status === 403)
  f.setAdmin(owner)
  assert.equal((await f.adminOverview()).automaticEmail, false)
  f.setConfiguration({ ready: false, sender: null, origin: 'https://store.example', cronConfigured: false })
  await assert.rejects(f.setAutomaticEmail(true), error => error.code === 'EMAIL_CONFIGURATION_REQUIRED')
  f.setConfiguration({ ready: true, sender: 'Warehouse <updates@example.test>', origin: 'https://store.example', cronConfigured: true })
  assert.equal((await f.setAutomaticEmail(true)).automaticEmail, true)
  assert.equal(f.db.prepare('SELECT count(*) n FROM fulfillment_settings_events').get().n, 1)
  assert.equal((await f.processOutbox()).processed, 0)
  assert.equal(f.jobs()[0].status, 'held'); assert.equal(f.sent.length, 0)
  f.setAdmin({ email: 'all@example.test', source: 'staff', staffId: 'all_staff', name: 'Full Developer', staffRole: 'developer_team' })
  const saved = await f.saveShipment(input({ orderId: 'order_2', trackingNumber: 'full-access-tracking' }))
  assert.equal(saved.emailStatus, 'queued')
  assert.equal(f.events()[1].actor_id, 'all_staff'); assert.equal(f.events()[1].actor_role, 'developer_team')
  f.db.exec("UPDATE staff_members SET access_level='limited' WHERE id='all_staff'")
  await assert.rejects(f.saveShipment(input({ orderId: 'order_3' })), error => error.status === 401)
  f.db.close()
})

test('worker sends exactly one frozen factual message using the event idempotency key and records acceptance separately from delivery', async () => {
  const f = fixture(); f.setAdmin(owner); await f.setAutomaticEmail(true)
  const first = input(); await f.saveShipment(first)
  const results = await Promise.all([f.processOutbox(), f.processOutbox()])
  assert.equal(results.reduce((sum, result) => sum + result.processed, 0), 1)
  assert.equal(f.sent.length, 1)
  assert.equal(f.sent[0].key, `shipment-update/${first.eventId}`)
  assert.equal(f.sent[0].snapshot.recipient, 'customer1@example.test')
  assert.equal(f.sent[0].snapshot.statusLabel, 'Tracking details recorded')
  assert.equal(f.sent[0].snapshot.orderUrl, 'https://store.example/customer/dashboard')
  assert.equal(f.jobs()[0].status, 'accepted'); assert.equal(f.jobs()[0].provider_id, 'provider-test-id')
  assert.equal(f.db.prepare('SELECT status FROM orders WHERE id=?').get('order_1').status, 'paid')
  await f.processOutbox(); assert.equal(f.sent.length, 1)
  assert.doesNotMatch(JSON.stringify(await f.adminOverview()), /private-invoice|snapshot|customer1@example/)
  f.db.close()
})

test('explicit retryable rejection retries at most three times with identical payload and key', async () => {
  const f = fixture(); f.setAdmin(owner); await f.setAutomaticEmail(true); await f.saveShipment(input())
  f.setSendResult({ ok: false, deliveryState: 'rejected', retryable: true })
  await f.processOutbox(); assert.equal(f.jobs()[0].status, 'retry_pending')
  await f.processOutbox(); assert.equal(f.sent.length, 1)
  f.advance(24 * 60 * 60_000); await f.processOutbox()
  f.advance(24 * 60 * 60_000); await f.processOutbox()
  f.advance(10 * 60_000); await f.processOutbox()
  assert.equal(f.sent.length, 3); assert.equal(f.jobs()[0].status, 'failed')
  assert.deepEqual(f.sent[0], f.sent[1]); assert.deepEqual(f.sent[1], f.sent[2])
  f.db.close()
})

test('immediate processing targets the newly saved event rather than displacing it with an older queued order', async () => {
  const f = fixture(); f.setAdmin(owner); await f.setAutomaticEmail(true)
  const older = input(), newest = input({ orderId: 'order_2' })
  await f.saveShipment(older); f.advance(1000); await f.saveShipment(newest)
  await f.processOutbox(1, newest.eventId)
  assert.equal(f.sent.length, 1)
  assert.equal(f.sent[0].key, `shipment-update/${newest.eventId}`)
  assert.equal(f.jobs().find(job => job.event_id === older.eventId).status, 'queued')
  f.db.close()
})

test('uncertain provider or post-send acknowledgment results never cause automatic duplicate sends', async () => {
  for (const failure of ['provider', 'persistence']) {
    const f = fixture(); f.setAdmin(owner); await f.setAutomaticEmail(true); await f.saveShipment(input())
    if (failure === 'provider') f.setSendResult(new Error('network acknowledgment lost'))
    else f.setFailAcknowledgment(true)
    if (failure === 'provider') await f.processOutbox(); else await assert.rejects(f.processOutbox())
    f.setFailAcknowledgment(false); f.advance(6 * 60_000)
    await f.processOutbox(); f.advance(25 * 60 * 60_000); await f.processOutbox()
    assert.equal(f.sent.length, 1); assert.equal(f.jobs()[0].status, 'needs_review')
    f.db.close()
  }
})

test('a newer tracking event supersedes an unsent email, timestamps can tie, and changed recipients cancel stale sends', async () => {
  const f = fixture(); f.setAdmin(owner); await f.setAutomaticEmail(true)
  const first = input(); await f.saveShipment(first)
  const second = input({ expectedEventId: first.eventId, trackingNumber: 'new-tracking-number', shipmentStatus: 'dispatched' }); await f.saveShipment(second)
  assert.equal(f.events()[0].created_at, f.events()[1].created_at)
  assert.equal((await f.readOrder('order_1')).current.eventId, second.eventId)
  assert.equal(f.jobs().find(job => job.event_id === first.eventId).status, 'cancelled')
  f.db.exec("UPDATE orders SET customer_email='changed@example.test' WHERE id='order_1'")
  await f.processOutbox(); assert.equal(f.sent.length, 0)
  assert.ok(f.jobs().every(job => job.status === 'cancelled'))
  f.db.close()
})

test('customer history rechecks ownership in SQL and guest tracking uses only the existing private invoice boundary', async () => {
  const f = fixture(); f.setAdmin(owner)
  await f.saveShipment(input())
  await f.saveShipment(input({ orderId: 'order_2' }))
  await f.setAutomaticEmail(true)
  await f.saveShipment(input({ orderId: 'order_3' }))
  const own = await f.module.getCustomerShipmentHistory('customer_1', ['order_1', 'order_2', 'order_3'])
  assert.deepEqual([...own.keys()], ['order_1'])
  assert.doesNotMatch(JSON.stringify([...own.values()]), /actor_id|customer2|private-guest|snapshot/)
  assert.equal((await f.module.getCustomerShipmentHistory('guest', ['order_3'])).size, 0)
  await f.processOutbox()
  assert.equal(f.sent.length, 1)
  assert.equal(f.sent[0].snapshot.orderUrl, 'https://store.example/invoice/AUA-300?t=private-guest-token')
  f.db.close()
})

function postRequest(path, body, headers = {}) { return new Request(`https://store.example${path}`, { method: 'POST', headers: { origin: 'https://store.example', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }) }
test('shipment route verifies session/origin/stream size and schedules only its committed queued event', async () => {
  const f = fixture(), callbacks = [], processed = []
  const api = { ...f.module, saveShipment: f.saveShipment, getFulfillmentOrder: f.readOrder, listFulfillmentOrders: f.listOrders, processShipmentOutbox: async (...args) => { processed.push(args) } }
  const http = load('lib/fulfillment-http.ts', { '@/lib/fulfillment': api })
  const route = load('app/api/fulfillment/route.ts', { ...f.dependencies, 'next/server': { after: task => callbacks.push(task) }, '@/lib/fulfillment': api, '@/lib/fulfillment-http': http })
  f.setStaff(null)
  assert.equal((await route.POST(postRequest('/api/fulfillment', input()))).status, 401)
  f.setStaff(alice)
  assert.equal((await route.POST(postRequest('/api/fulfillment', input(), { origin: 'https://attacker.test' }))).status, 403)
  assert.equal((await route.POST(postRequest('/api/fulfillment', input(), { 'content-type': 'text/plain' }))).status, 415)
  assert.equal((await route.POST(postRequest('/api/fulfillment', { customerNote: 'x'.repeat(5000) }))).status, 413)
  assert.equal(f.events().length, 0); assert.equal(callbacks.length, 0)
  f.setAdmin(owner); await f.setAutomaticEmail(true)
  const body = input(), response = await route.POST(postRequest('/api/fulfillment', body))
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.equal(callbacks.length, 1); assert.equal(processed.length, 0)
  await callbacks[0]()
  assert.deepEqual(processed, [[1, body.eventId]])
  assert.equal((await route.POST(postRequest('/api/fulfillment', body))).status, 200)
  assert.equal(callbacks.length, 1)
  f.db.close()
})

test('Auto mode route requires current admin authorization, origin and explicit confirmation; cron requires its secret', async () => {
  const f = fixture(), api = { ...f.module, getFulfillmentOverview: f.adminOverview, setAutomaticEmail: f.setAutomaticEmail }
  const http = load('lib/fulfillment-http.ts', { '@/lib/fulfillment': api })
  const adminRoute = load('app/api/admin/fulfillment/route.ts', { ...f.dependencies, '@/lib/fulfillment': api, '@/lib/fulfillment-http': http })
  assert.equal((await adminRoute.POST(postRequest('/api/admin/fulfillment', { automaticEmail: true, confirm: true }))).status, 401)
  f.setAdmin(owner)
  assert.equal((await adminRoute.POST(postRequest('/api/admin/fulfillment', { automaticEmail: true }))).status, 400)
  assert.equal((await adminRoute.POST(postRequest('/api/admin/fulfillment', { automaticEmail: true, confirm: true }, { origin: 'https://attacker.test' }))).status, 403)
  assert.equal((await adminRoute.POST(postRequest('/api/admin/fulfillment', { automaticEmail: true, confirm: true }))).status, 200)
  const original = process.env.CRON_SECRET, processed = []
  try {
    delete process.env.CRON_SECRET
    const cron = load('app/api/cron/fulfillment/route.ts', { '@/lib/fulfillment': { processShipmentOutbox: async limit => { processed.push(limit); return { processed: 0 } } }, '@/lib/fulfillment-http': http })
    assert.equal((await cron.GET(new Request('https://store.example/api/cron/fulfillment', { headers: { 'user-agent': 'vercel-cron/1.0' } }))).status, 401)
    process.env.CRON_SECRET = 'local-only-cron-test'
    assert.equal((await cron.GET(new Request('https://store.example/api/cron/fulfillment', { headers: { authorization: 'Bearer wrong' } }))).status, 401)
    assert.equal((await cron.GET(new Request('https://store.example/api/cron/fulfillment', { headers: { authorization: 'Bearer local-only-cron-test' } }))).status, 200)
    assert.deepEqual(processed, [10])
  } finally { if (original === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = original }
  f.db.close()
})

test('mailer distinguishes explicit rejection, acceptance and unknown acknowledgment without exposing a success on missing provider ID', async () => {
  const original = process.env.RESEND_API_KEY
  let response = { data: { id: 'provider-id' }, error: null }, rendersFail = false, sent = 0
  const mailer = load('lib/mailer.ts', { 'server-only': {}, 'react-email': { render: async () => { if (rendersFail) throw Error('template failed'); return '<p>test email</p>' } }, resend: { Resend: class { emails = { send: async () => { sent++; if (response instanceof Error) throw response; return response } } } } })
  const options = { to: 'customer@example.test', subject: 'Test', react: {}, idempotencyKey: 'test-key' }
  try {
    delete process.env.RESEND_API_KEY
    assert.equal((await mailer.sendReactEmail(options)).deliveryState, 'not_attempted'); assert.equal(sent, 0)
    process.env.RESEND_API_KEY = 'local-only-test-key'
    assert.deepEqual(await mailer.sendReactEmail(options), { ok: true, deliveryState: 'accepted', providerId: 'provider-id' })
    response = { error: { statusCode: 429, message: 'rate limited' } }
    const rateLimited = await mailer.sendReactEmail(options)
    assert.equal(rateLimited.deliveryState, 'rejected'); assert.equal(rateLimited.retryable, true)
    response = { error: { statusCode: 403, message: 'sender rejected' } }
    assert.equal((await mailer.sendReactEmail(options)).retryable, false)
    for (const outcome of [{ error: { statusCode: 500, message: 'server error' } }, { error: { statusCode: 409, message: 'request may be in progress' } }, { data: null, error: null }, new Error('connection lost')]) {
      response = outcome; const result = await mailer.sendReactEmail(options)
      assert.equal(result.ok, false); assert.equal(result.deliveryState, 'unknown'); assert.notEqual(result.retryable, true)
    }
    const count = sent; rendersFail = true
    assert.equal((await mailer.sendReactEmail(options)).deliveryState, 'not_attempted'); assert.equal(sent, count)
  } finally { if (original === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = original }
})

test('private invoice pages enforce assignment for limited staff and retain the exact existing customer token boundary', async () => {
  const f = fixture(), loadedOrders = []
  const page = load('app/invoice/[orderNumber]/page.tsx', {
    ...f.dependencies, 'next/link': { default: () => null }, 'next/navigation': { notFound: () => { throw Object.assign(new Error('Not found'), { status: 404 }) } },
    '@/lib/followup': { getOrderByNumber: async number => { loadedOrders.push(number); return { id: number === 'AUA-100' ? 'order_1' : 'order_2', orderNumber: number } }, getOrderByInvoiceToken: async (number, token) => number === 'AUA-300' && token === 'private-guest-token' ? { id: 'order_3', orderNumber: number } : null },
    '@/lib/fulfillment': { getAuthorizedInvoiceShipmentHistory: async () => [] }, '@/components/customer/shipment-timeline': { ShipmentTimeline: () => null }, '@/components/invoice/order-invoice': { OrderInvoice: () => null }, '@/components/invoice/print-invoice-button': { PrintInvoiceButton: () => null }, '@/components/ui/button': { Button: () => null },
  }).default
  const render = (orderNumber, t) => page({ params: Promise.resolve({ orderNumber }), searchParams: Promise.resolve({ t }) })
  await assert.rejects(render('AUA-200'), error => error.status === 404)
  assert.equal(loadedOrders.length, 0)
  await render('AUA-100'); assert.deepEqual(loadedOrders, ['AUA-100'])
  f.setStaff({ ...alice, role: 'developer_team' })
  await assert.rejects(render('AUA-100'), error => error.status === 404)
  f.setStaff(null)
  await render('AUA-300', 'private-guest-token')
  await assert.rejects(render('AUA-300', 'wrong-token'), error => error.status === 404)
  f.setAdmin(owner); await render('AUA-200')
  assert.deepEqual(loadedOrders, ['AUA-100', 'AUA-200'])
  f.db.close()
})

test('shipment email rendering is deterministic, escapes notes and contains no inferred arrival promise', async () => {
  const { createElement } = require('react'), { render } = require('react-email')
  const Email = load('emails/shipment-update.tsx').default
  const props = { customerName: 'Customer', orderNumber: 'AUA-100', carrier: 'UPS', trackingNumber: 'TEST-100', statusLabel: 'Tracking details recorded', customerNote: '<script>untrusted note</script>', recordedAt: '2026-11-28T10:00:00.000Z', orderUrl: 'https://store.example/customer/dashboard', trackingUrl: policy.shipmentTrackingUrl('UPS', 'TEST-100') }
  const first = await render(createElement(Email, props)), second = await render(createElement(Email, props))
  assert.equal(first, second)
  assert.match(first, /&lt;script&gt;untrusted note&lt;\/script&gt;/)
  assert.match(first, /manual update from the AUAPW team/)
  assert.doesNotMatch(first, /has arrived|will arrive|guaranteed delivery|payment confirmed/)
  assert.equal(policy.shipmentTrackingUrl('Other / freight', 'https://attacker.test'), null)
})
