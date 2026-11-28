const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

function load(path, dependencies = {}) {
  const module = { exports: {} }
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', output)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/order-operations-policy.ts'), origin = load('lib/request-origin.ts')
const owner = { email: 'owner@example.test', source: 'owner', name: 'Owner' }
const staff = Object.fromEntries(['sales', 'support', 'buyer', 'finance', 'developer', 'other'].map((id, index) => [id, { id, name: `Token ${id}`, email: `${id}@example.test`, role: ['sales_agent', 'support_team', 'buying_team', 'finance_team', 'developer_team', 'sales_agent'][index], accessLevel: 'limited', exp: 9999999999, sessionVersion: 1 }]))
const now = '2026-11-28T18:00:00.000Z'
function fixture() {
  const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON')
  db.function('test_now', () => now); db.function('to_char', (value, format) => format === 'YYYY-MM' ? String(value).slice(0, 7) : String(value))
  db.exec(`CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,session_version INTEGER);
    CREATE TABLE orders(id TEXT PRIMARY KEY,ordernumber TEXT,status TEXT,customer_name TEXT,customer_email TEXT,customer_phone TEXT,shippingaddress TEXT,items TEXT,totalamount NUMERIC,createdat TEXT,updatedat TEXT,checkout_details TEXT,invoice_token TEXT);
    CREATE TABLE followup_assignments(record_type TEXT,record_id TEXT,staff_id TEXT);`)
  for (const member of Object.values(staff)) { db.prepare('INSERT INTO staff_members VALUES(?,?,?,?,?,?)').run(member.id, `Live ${member.id}`, member.email, member.role, 'active', member.accessLevel); db.prepare('INSERT INTO staff_credentials VALUES(?,?)').run(member.id, 1) }
  const source = db.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
  for (const id of ['one', 'two', 'new']) source.run(id, `ORDER-${id}`, 'paid', `Customer ${id}`, `${id}@example.test`, '555-0100', 'Sample shipping location', JSON.stringify([{ productId: 'unit-1', name: 'Sample engine', quantity: 1, unitPrice: '1000.10', url: '/brands/mazda/sample-engine', secret: 'DO NOT RETURN ITEM EXTRA' }, { productId: 'unit-2', name: 'Legacy part', quantity: 1, unitPrice: '0', url: 'https://untrusted.test/brands/mazda/sample-engine' }]), '1000.10', '2026-11-20T00:00:00Z', '2026-11-20T00:00:00Z', JSON.stringify({ addressType: 'commercial', liftgateRequired: true, billingSameAsShipping: false, billingAddress: { name: 'Billing recipient', address: 'Sample billing', city: 'Sample', state: 'NY', zipCode: '10000', country: 'US', secret: 'DO NOT RETURN BILLING EXTRA' }, invoiceToken: 'DO NOT RETURN CHECKOUT TOKEN' }), 'DO NOT RETURN INVOICE TOKEN')
  db.exec(fs.readFileSync('scripts/order-operations.sql', 'utf8').replace(/public\./g, '').replace(/DEFAULT now\(\)/gi, 'DEFAULT (test_now())'))
  db.exec("INSERT INTO order_ops_orders(order_id,sales_owner_id,handler_id,buyer_id,finance_owner_id) VALUES('one','sales','support','buyer','finance'),('two','other',NULL,NULL,NULL); INSERT INTO followup_assignments VALUES('order','one','sales');")
  let admin = owner, member = null, lock = Promise.resolve(), auditFails = false, commitLost = false, beforeBegin = null
  const calls = [], schedules = [], revalidated = []
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, args, source })
    if (/pg_advisory_xact_lock/.test(sql)) return { rows: [] }
    if (auditFails && sql.includes('INSERT INTO public.order_ops_events')) throw Error('private audit connection string')
    const binds = []
    const translated = sql.replace(/public\./g, '').replace(/ FOR (?:UPDATE|SHARE)(?: OF [a-zA-Z_,]+)?/g, '')
      .replace(/coalesce\(to_jsonb\(s\)->>'access_level','limited'\)/g, "coalesce(s.access_level,'limited')")
      .replace(/([\w.]+)=ANY\((\$\d+)::text\[\]\)/g, '$1 IN (SELECT value FROM json_each($2))')
      .replace(/round\(o\.totalamount::numeric\*100\)::bigint/g, 'CAST(round(o.totalamount*100) AS INTEGER)')
      .replace(/ AT TIME ZONE 'UTC'/g, '').replace(/ILIKE (\$\d+)/g, "LIKE $1 ESCAPE '\\'")
      .replace(/::(?:boolean|jsonb|numeric|bigint|text|int|date)/g, '').replace(/NOW\(\)/gi, 'test_now()')
      .replace(/\$(\d+)/g, (_, number) => { const value = args[Number(number) - 1] ?? null; binds.push(Array.isArray(value) ? JSON.stringify(value) : typeof value === 'boolean' ? Number(value) : value); return '?' })
    try {
      const rows = db.prepare(translated).all(...binds).map(row => ({ ...row, ...('followup_owned' in row ? { followup_owned: Boolean(row.followup_owned) } : {}), ...('liftgate_required' in row ? { liftgate_required: row.liftgate_required === 1 ? 'true' : row.liftgate_required === 0 ? 'false' : row.liftgate_required } : {}), ...('billing_same' in row ? { billing_same: row.billing_same === 1 ? 'true' : row.billing_same === 0 ? 'false' : row.billing_same } : {}) }))
      return { rows, rowCount: rows.length || db.prepare('SELECT changes() AS n').get().n }
    } catch (error) {
      if (/no such table/.test(error.message)) error.code = '42P01'
      if (/no such column/.test(error.message)) error.code = '42703'
      if (/UNIQUE constraint/.test(error.message)) error.code = '23505'
      error.sql = translated
      throw error
    }
  }
  const database = { query, async connect() { let unlock; return { async query(sql, args) {
    if (sql === 'BEGIN') { const prior = lock; lock = new Promise(resolve => { unlock = resolve }); await prior; if (beforeBegin) { const run = beforeBegin; beforeBegin = null; run() } db.exec('BEGIN'); return { rows: [] } }
    if (sql === 'COMMIT' || sql === 'ROLLBACK') { try { db.exec(sql); if (sql === 'COMMIT' && commitLost) { commitLost = false; throw Error('commit acknowledgment lost') } } finally { unlock?.(); unlock = null } return { rows: [] } }
    return query(sql, args, 'client')
  }, release() { unlock?.() } } } }
  const sessions = { admin: async () => admin, staff: async () => member }
  const sessionDeps = { '@/lib/admin-auth': { getAdminSession: sessions.admin }, '@/lib/staff-auth': { getStaffSession: sessions.staff } }
  const employee = load('lib/portal-employee.ts', { 'server-only': {}, ...sessionDeps })
  const module = load('lib/order-operations.ts', { 'server-only': {}, ...sessionDeps, '@/lib/db': { pool: database }, '@/lib/portal-employee': employee, '@/lib/order-operations-policy': policy })
  const service = module.createOrderOperationsService({ database, ...sessions, now: () => new Date(now) })
  const http = load('lib/order-operations-http.ts', { '@/lib/request-origin': origin, '@/lib/order-operations': module, '@/lib/portal-employee': employee })
  const route = load('app/api/order-operations/route.ts', { 'next/cache': { revalidatePath: path => revalidated.push(path) }, '@/lib/order-operations': { ...module, ...service }, '@/lib/order-operations-http': http, '@/lib/order-operations-schedule': { scheduleOrderOperationsRouting: () => schedules.push('after-commit') } })
  return { db, calls, service, route, schedules, revalidated, act(value) { if (!value || value === 'owner') { admin = value === 'owner' ? owner : null; member = null } else { member = { ...staff[value] }; admin = null } }, all(value) { member = { ...staff[value], accessLevel: 'all' }; admin = { source: 'staff', staffId: member.id, email: member.email }; db.prepare("UPDATE staff_members SET access_level='all' WHERE id=?").run(value) }, auditFailure: value => { auditFails = value }, loseCommit: () => { commitLost = true }, beforeBegin: callback => { beforeBegin = callback }, events: () => db.prepare('SELECT * FROM order_ops_events ORDER BY rowid').all() }
}
const mutation = (action, expectedVersion, fields = {}) => ({ action, requestId: randomUUID(), expectedVersion, ...fields })
async function supplier(f, changes = {}) { return f.service.mutateOrderOperations(mutation('save_supplier', 0, { supplierId: null, changes: { name: 'Sample yard', ownerId: 'buyer', ...changes } })) }
async function po(f, yard, changes = {}) { return f.service.mutateOrderOperations(mutation('save_po', 0, { orderId: 'one', purchaseOrderId: null, changes: { supplierId: yard.entityId, buyerId: 'buyer', expectedAmount: '100.00', ...changes } })) }
async function caseRecord(f, changes = {}) { return f.service.mutateOrderOperations(mutation('save_case', 0, { orderId: 'one', caseId: null, changes: { kind: 'customer_refund', title: 'Recorded refund case', assignedToId: 'finance', expectedAmount: '30.00', status: 'approved', ...changes } })) }
async function post(f, category, amount, reference = randomUUID(), orderId = 'one') { const version = (await f.service.getOrderOperationsDetail(orderId)).order.version; return f.service.mutateOrderOperations(mutation('post_ledger', version, { orderId, category, amount, occurredOn: '2026-11-28', reference, note: 'Recorded evidence only' })) }
async function detail(f) { return f.service.getOrderOperationsDetail('one') }
const request = (value, origin = 'https://portal.example.test') => new Request('https://portal.example.test/api/order-operations', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: typeof value === 'string' ? value : JSON.stringify(value) })

test('anonymous, developer and revoked users cannot read or mutate operations', async () => {
  const f = fixture(); f.act(null)
  for (const work of [() => f.service.getOrderOperationsIndex({}), () => detail(f), () => f.service.mutateOrderOperations({})]) await assert.rejects(work(), error => error.status === 401)
  assert.equal((await f.route.POST(request({}))).status, 401); assert.equal(f.calls.length, 0)
  f.act('developer'); await assert.rejects(detail(f), error => error.status === 403)
  f.act('sales'); f.db.exec("UPDATE staff_members SET status='inactive' WHERE id='sales'")
  await assert.rejects(detail(f), error => error.code === 'ACCESS_CHANGED')
})
test('assigned reads happen before pagination, forbid unrelated orders and minimize customer/financial data by department', async () => {
  const f = fixture(); await post(f, 'cost_price', '100.00')
  for (const role of ['sales', 'support', 'buyer', 'finance']) {
    f.act(role)
    const index = await f.service.getOrderOperationsIndex({}); assert.deepEqual(index.items.map(item => item.id), ['one'])
    await assert.rejects(f.service.getOrderOperationsDetail('two'), error => error.status === 404)
    const result = await detail(f); assert.doesNotMatch(JSON.stringify(result), /DO NOT RETURN/)
    assert.equal(result.order.items[0].productPath, '/staff/catalog/mazda/sample-engine'); assert.equal(result.order.items[1].productPath, null)
    assert.equal(result.order.addressType, 'commercial'); assert.equal(result.order.liftgateRequired, true)
    if (role === 'buyer') { assert.equal(result.order.customerEmail, null); assert.equal(result.order.billingAddress, null); assert.equal(result.order.sellingPrice, null); assert.equal(result.order.items[0].unitPrice, null) }
    if (role !== 'finance') { assert.equal(result.financials, null); assert.deepEqual(index.financialsByOrderId, {}); assert.deepEqual(result.ledger, []); await assert.rejects(f.service.getOrderOperationsIndex({ view: 'reports' }), error => error.status === 403) }
  }
  const sql = f.calls.find(call => call.sql.includes('LIMIT $8 OFFSET $9') && call.sql.includes('o.customer_name'))
  assert.ok(sql.sql.indexOf('WHERE') < sql.sql.indexOf('LIMIT')); assert.match(sql.sql, /sales_owner_id=\$2/)
})
test('all-access staff gets full scope only while their live grant remains all', async () => {
  const f = fixture(); f.all('sales')
  assert.equal((await f.service.getOrderOperationsIndex({})).pagination.total, 3)
  assert.equal((await detail(f)).order.items[0].productPath, '/admin/products/mazda/sample-engine')
  f.db.exec("UPDATE staff_members SET access_level='limited' WHERE id='sales'")
  await assert.rejects(detail(f), error => error.code === 'ACCESS_CHANGED')
})
test('precise decimal parsing excludes floating inputs, invalid dates and undeclared identity or payment fields', () => {
  assert.equal(policy.operationsCents('0.10') + policy.operationsCents('0.20'), 30n)
  assert.equal(policy.operationsAmount(-30n), '-0.30'); assert.equal(policy.operationsAmount(policy.operationsCents('99999999.99')), '99999999.99')
  for (const amount of [-1, 10.1, '-1', '1e3', '1,000', '1.001', '100000000.00', '00.10']) assert.equal(policy.operationsMoneySchema.safeParse(amount).success, false)
  const base = mutation('post_ledger', 1, { orderId: 'one', category: 'cost_price', amount: '0.01', occurredOn: '2026-02-30', reference: 'sample', note: '' })
  assert.equal(policy.operationsMutationSchema.safeParse(base).success, false)
  assert.equal(policy.operationsMutationSchema.safeParse({ ...base, occurredOn: '2026-11-28', cardNumber: 'forbidden', actorId: 'owner' }).success, false)
})
test('order promises, responsibilities, invoice author and prices have distinct role gates and stale protection', async () => {
  const f = fixture(); f.act('sales')
  const saved = await f.service.mutateOrderOperations(mutation('save_order', 1, { orderId: 'one', changes: { warrantyTerms: 'Written agreement reference only', promisedMileage: 80000, promiseNotes: 'Verify the offered unit', saleDate: '2026-10-31' } }))
  assert.equal(saved.version, 2); assert.equal(f.events()[0].actor_name, 'Live sales')
  for (const changes of [{ sellingPrice: '1.00' }, { financeOwnerId: 'sales' }, { invoiceAuthorId: 'sales' }]) await assert.rejects(f.service.mutateOrderOperations(mutation('save_order', 2, { orderId: 'one', changes })), error => error.status === 403)
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_order', 1, { orderId: 'one', changes: { promiseNotes: 'stale' } })), error => error.code === 'OPERATIONS_STALE')
  f.act('finance'); await f.service.mutateOrderOperations(mutation('save_order', 2, { orderId: 'one', changes: { sellingPrice: '1200.30', invoiceStatus: 'issued' } }))
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_order', 3, { orderId: 'one', changes: { promisedMileage: 1 } })), error => error.status === 403)
  f.act('owner'); await assert.rejects(f.service.mutateOrderOperations(mutation('save_order', 3, { orderId: 'one', changes: { buyerId: 'support' } })), error => error.status === 400)
  const result = await detail(f); assert.equal(result.order.sellingPrice, '1200.30'); assert.equal(result.order.sourceTotal, '1000.1')
  assert.equal(f.db.prepare("SELECT totalamount FROM orders WHERE id='one'").get().totalamount, 1000.1)
})
test('new order metadata uses version zero and creates no fictional source order', async () => {
  const f = fixture()
  assert.equal((await f.service.getOrderOperationsDetail('new')).order.version, 0)
  const saved = await f.service.mutateOrderOperations(mutation('save_order', 0, { orderId: 'new', changes: { salesOwnerId: 'sales' } }))
  assert.equal(saved.version, 1)
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_order', 0, { orderId: 'missing', changes: { salesOwnerId: 'sales' } })), error => error.status === 404)
})
test('DNC is audited, blocks new purchasing and stage advancement, and only all-access users can lift it', async () => {
  const f = fixture(), yard = await supplier(f), purchase = await po(f, yard)
  f.act('buyer')
  const blocked = await f.service.mutateOrderOperations(mutation('save_supplier', yard.version, { supplierId: yard.entityId, changes: { status: 'dnc', restrictionReason: 'Recorded supplier restriction reason' } }))
  assert.equal((await f.service.getOrderOperationsIndex({ view: 'suppliers', status: 'dnc' })).items.length, 1)
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_po', purchase.version, { orderId: 'one', purchaseOrderId: purchase.entityId, changes: { status: 'sent' } })), error => error.status === 400)
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_po', 0, { orderId: 'one', purchaseOrderId: null, changes: { supplierId: yard.entityId, expectedAmount: '50' } })), error => error.status === 400)
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_supplier', blocked.version, { supplierId: yard.entityId, changes: { status: 'active' } })), error => error.status === 403)
  const cancelled = await f.service.mutateOrderOperations(mutation('save_po', purchase.version, { orderId: 'one', purchaseOrderId: purchase.entityId, changes: { status: 'cancelled' } })); assert.equal(cancelled.version, 2)
  f.act('owner'); await f.service.mutateOrderOperations(mutation('save_supplier', blocked.version, { supplierId: yard.entityId, changes: { status: 'active', restrictionReason: 'Administrator reviewed evidence' } }))
  assert.equal(f.events().filter(row => row.entity_type === 'supplier').length, 3)
})
test('PO progression, recorded charges and refunds share one ledger and expected amounts are not expenses', async () => {
  const f = fixture(), yard = await supplier(f), purchase = await po(f, yard)
  assert.equal((await detail(f)).financials.totalBuy, '0.00'); assert.equal((await detail(f)).financials.gp, null)
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_po', 1, { orderId: 'one', purchaseOrderId: purchase.entityId, changes: { status: 'received' } })), error => error.status === 400)
  await f.service.mutateOrderOperations(mutation('save_po', 1, { orderId: 'one', purchaseOrderId: purchase.entityId, changes: { status: 'sent' } }))
  f.act('finance')
  const charge = await f.service.mutateOrderOperations(mutation('record_po_payment', 2, { purchaseOrderId: purchase.entityId, kind: 'charge', amount: '90.10', occurredOn: '2026-11-28', reference: 'yard-charge-one', note: 'Existing provider receipt' }))
  assert.equal(charge.version, 3)
  await f.service.mutateOrderOperations(mutation('record_po_payment', 3, { purchaseOrderId: purchase.entityId, kind: 'refund', amount: '20.05', occurredOn: '2026-11-28', reference: 'yard-refund-one', note: 'Existing refund receipt' }))
  const result = await detail(f), record = result.purchaseOrders[0]
  assert.equal(record.chargedAmount, '90.10'); assert.equal(record.refundedAmount, '20.05'); assert.equal(record.differenceAmount, '29.95')
  assert.equal(result.financials.costPrice, '90.10'); assert.equal(result.financials.yardRefund, '20.05'); assert.equal(result.ledger.length, 2)
  await assert.rejects(f.service.mutateOrderOperations(mutation('record_po_payment', 4, { purchaseOrderId: purchase.entityId, kind: 'refund', amount: '70.06', occurredOn: '2026-11-28', reference: 'excess-refund', note: '' })), error => error.status === 400)
})
test('the verified worksheet GP formula uses every adjustment exactly once and incomplete costs remain explicit', async () => {
  const f = fixture()
  for (const [category, amount] of [['cost_price', '400.10'], ['own_shipping', '20.20'], ['additional_shipping', '0.30'], ['customer_refund_dispute', '50.40'], ['return_shipment', '10.50'], ['replacement_buy', '100.60'], ['replacement_shipment', '5.70'], ['yard_refund', '30.80'], ['write_off', '4.90']]) await post(f, category, amount)
  const result = await detail(f), money = result.financials
  assert.equal(money.totalBuy, '420.60'); assert.equal(money.gp, '579.50'); assert.equal(money.finalGp, '443.10'); assert.equal(money.afterWriteOff, '438.20')
  assert.equal(money.entryCount, 9)
  const report = (await f.service.getOrderOperationsIndex({ view: 'reports', month: '2026-11' })).report
  assert.equal(report.orders, 3); assert.equal(report.ordersWithRecordedCosts, 1); assert.equal(report.finalGp, '443.10')
  assert.equal((await f.service.getOrderOperationsIndex({ ownerId: 'sales' })).financialsByOrderId.one.finalGp, '443.10')
})
test('partial case settlement, bounded balance and subsequent reversal preserve exact history', async () => {
  const f = fixture(), record = await caseRecord(f)
  const settle = async (version, amount, reference) => f.service.mutateOrderOperations(mutation('record_case_entry', version, { caseId: record.entityId, kind: 'settlement', amount, occurredOn: '2026-11-28', reference, note: 'Externally confirmed existing settlement' }))
  await settle(1, '10.10', 'customer-part-one')
  let result = await detail(f); assert.equal(result.cases[0].balanceAmount, '19.90'); assert.equal(result.cases[0].status, 'partially_settled')
  await assert.rejects(settle(2, '20.00', 'too-much'), error => error.status === 400)
  await settle(2, '19.90', 'customer-part-two')
  result = await detail(f); assert.equal(result.cases[0].status, 'settled'); assert.equal(result.financials.customerRefundDispute, '30.00')
  const first = result.ledger.find(item => item.reference === 'customer-part-one')
  await f.service.mutateOrderOperations(mutation('reverse_entry', result.order.version, { orderId: 'one', entryId: first.id, occurredOn: '2026-11-28', reference: 'correct-customer-one', note: 'Correction of recorded receipt' }))
  result = await detail(f); assert.equal(result.cases[0].balanceAmount, '10.10'); assert.equal(result.cases[0].status, 'partially_settled'); assert.equal(result.financials.customerRefundDispute, '19.90')
  assert.equal(result.ledger.filter(item => item.direction === 'reversal').length, 1); assert.equal(f.db.prepare('SELECT amount_cents FROM order_ops_entries WHERE id=?').get(first.id).amount_cents, 1010)
})
test('case write-off and store-credit redemption do not charge purchase losses a second time', async () => {
  const f = fixture(), yard = await supplier(f)
  await post(f, 'cost_price', '100.00')
  const recovery = await caseRecord(f, { kind: 'supplier_recovery', supplierId: yard.entityId, expectedAmount: '40.00' })
  await f.service.mutateOrderOperations(mutation('record_case_entry', 1, { caseId: recovery.entityId, kind: 'write_off', amount: '40.00', occurredOn: '2026-11-28', reference: 'unrecovered-yard-balance', note: 'Recovery no longer expected; existing purchase cost retained' }))
  const credit = await caseRecord(f, { kind: 'store_credit', expectedAmount: '25.00' })
  await f.service.mutateOrderOperations(mutation('record_case_entry', 1, { caseId: credit.entityId, kind: 'settlement', amount: '10.00', occurredOn: '2026-11-28', reference: 'credit-used-existing', note: 'Existing redemption receipt; no credit issued by this request' }))
  const result = await detail(f)
  assert.equal(result.financials.finalGp, '900.10'); assert.equal(result.financials.afterWriteOff, '900.10')
  assert.equal(result.cases.find(item => item.id === recovery.entityId).writtenOffAmount, '40.00')
  assert.equal((await f.service.getOrderOperationsIndex({ view: 'reports' })).report.storeCreditBalance, '15.00')
})
test('linked supplier recovery updates PO refund totals without a duplicate ledger charge', async () => {
  const f = fixture(), yard = await supplier(f), purchase = await po(f, yard)
  await f.service.mutateOrderOperations(mutation('save_po', 1, { orderId: 'one', purchaseOrderId: purchase.entityId, changes: { status: 'sent' } }))
  await f.service.mutateOrderOperations(mutation('record_po_payment', 2, { purchaseOrderId: purchase.entityId, kind: 'charge', amount: '100.00', occurredOn: '2026-11-28', reference: 'linked-purchase', note: '' }))
  const recovery = await caseRecord(f, { kind: 'supplier_recovery', supplierId: yard.entityId, purchaseOrderId: purchase.entityId, expectedAmount: '20.00' })
  await f.service.mutateOrderOperations(mutation('record_case_entry', 1, { caseId: recovery.entityId, kind: 'settlement', amount: '20.00', occurredOn: '2026-11-28', reference: 'linked-recovery', note: '' }))
  const result = await detail(f); assert.equal(result.purchaseOrders[0].refundedAmount, '20.00'); assert.equal(result.financials.yardRefund, '20.00'); assert.equal(result.ledger.length, 2)
  await assert.rejects(post(f, 'yard_refund', '20.00', 'linked-recovery'), error => error.code === 'OPERATIONS_DUPLICATE')
})
test('limited support and sales cannot approve financial cases, change amounts or gain additional ownership', async () => {
  const f = fixture(), refund = await caseRecord(f, { assignedToId: 'support', status: 'open' })
  f.act('support')
  assert.equal((await detail(f)).cases[0].expectedAmount, '30.00')
  for (const changes of [{ expectedAmount: '100.00' }, { status: 'approved' }, { promisedOn: '2026-12-01' }, { assignedToId: 'finance' }]) await assert.rejects(f.service.mutateOrderOperations(mutation('save_case', 1, { orderId: 'one', caseId: refund.entityId, changes })), error => error.status === 403)
  await f.service.mutateOrderOperations(mutation('save_case', 1, { orderId: 'one', caseId: refund.entityId, changes: { notes: 'Contact attempted; no payment promise', dueOn: '2026-12-01', status: 'awaiting_customer' } }))
  await assert.rejects(f.service.mutateOrderOperations(mutation('record_case_entry', 2, { caseId: refund.entityId, kind: 'settlement', amount: '1', occurredOn: '2026-11-28', reference: 'forbidden-settlement', note: '' })), error => error.status === 403)
  f.act('sales'); const support = await f.service.mutateOrderOperations(mutation('save_case', 0, { orderId: 'one', caseId: null, changes: { kind: 'support', title: 'Assigned customer question', expectedAmount: '0.00' } }))
  assert.ok(support.entityId); assert.equal((await detail(f)).cases.length, 1)
})
test('case assignment grants read context without granting source sales promises, and changed roles cannot read old cases', async () => {
  const f = fixture()
  await f.service.mutateOrderOperations(mutation('save_case', 0, { orderId: 'two', caseId: null, changes: { kind: 'support', title: 'Limited context', assignedToId: 'sales' } }))
  f.act('sales'); const result = await f.service.getOrderOperationsDetail('two')
  assert.equal(result.permissions.canEditPromises, false)
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_order', result.order.version, { orderId: 'two', changes: { promisedMileage: 90000 } })), error => error.status === 403)
  f.act('owner'); const financeCase = await caseRecord(f, { kind: 'store_credit', assignedToId: 'finance' })
  f.db.exec("UPDATE order_ops_cases SET assigned_staff_id='sales' WHERE id='" + financeCase.entityId + "'")
  f.act('sales'); assert.equal((await f.service.getOrderOperationsIndex({ view: 'cases' })).items.some(item => item.id === financeCase.entityId), false)
})
test('case-only buying and finance assignments expose only their linked supplier work, never another department’s stale assignment', async () => {
  const f = fixture(), yard = await supplier(f, { ownerId: null })
  const recovery = await f.service.mutateOrderOperations(mutation('save_case', 0, { orderId: 'two', caseId: null, changes: { kind: 'supplier_recovery', title: 'Assigned supplier recovery', supplierId: yard.entityId, assignedToId: 'buyer', expectedAmount: '15.00' } }))
  f.act('buyer'); assert.equal((await f.service.getOrderOperationsDetail('two')).suppliers[0].id, yard.entityId)
  await f.service.mutateOrderOperations(mutation('save_case', recovery.version, { orderId: 'two', caseId: recovery.entityId, changes: { notes: 'Supplier recovery evidence reviewed' } }))
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_case', 2, { orderId: 'two', caseId: recovery.entityId, changes: { status: 'approved' } })), error => error.status === 403)
  f.act('owner'); const financial = await f.service.mutateOrderOperations(mutation('save_case', 0, { orderId: 'new', caseId: null, changes: { kind: 'store_credit', title: 'Finance only', assignedToId: 'finance', expectedAmount: '10.00' } }))
  f.db.prepare('UPDATE order_ops_cases SET assigned_staff_id=? WHERE id=?').run('support', financial.entityId)
  f.act('support'); await assert.rejects(f.service.getOrderOperationsDetail('new'), error => error.status === 404)
  assert.equal((await f.service.getOrderOperationsIndex({ view: 'cases' })).items.some(item => item.id === financial.entityId), false)
})
test('cancelled or refunded source orders retain recovery history but cannot create or advance purchases', async () => {
  const f = fixture(), yard = await supplier(f), purchase = await po(f, yard)
  f.db.exec("UPDATE orders SET status='cancelled' WHERE id='one'")
  await assert.rejects(po(f, yard), error => error.status === 400)
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_po', purchase.version, { orderId: 'one', purchaseOrderId: purchase.entityId, changes: { status: 'sent' } })), error => error.status === 400)
  await f.service.mutateOrderOperations(mutation('save_po', purchase.version, { orderId: 'one', purchaseOrderId: purchase.entityId, changes: { status: 'cancelled', notes: 'Source order cancelled; preserve history' } }))
  assert.equal((await detail(f)).purchaseOrders[0].status, 'cancelled')
})
test('same request retries exactly once, mismatched payloads conflict and uncertain commit is safely replayed', async () => {
  const f = fixture(), input = mutation('post_ledger', 1, { orderId: 'one', category: 'cost_price', amount: '0.10', occurredOn: '2026-11-28', reference: 'same-request', note: '' })
  f.loseCommit(); await assert.rejects(f.service.mutateOrderOperations(input), error => error.code === 'OPERATIONS_SAVE_UNCERTAIN')
  const replay = await f.service.mutateOrderOperations(input); assert.equal(replay.duplicate, true)
  assert.equal(f.events().length, 1); assert.equal(f.db.prepare('SELECT count(*) AS n FROM order_ops_entries').get().n, 1)
  await assert.rejects(f.service.mutateOrderOperations({ ...input, amount: '0.20' }), error => error.code === 'OPERATIONS_REQUEST_CONFLICT')
  const results = await Promise.all([f.service.mutateOrderOperations(input), f.service.mutateOrderOperations(input)])
  assert.ok(results.every(item => item.duplicate)); assert.equal(f.events().length, 1)
})
test('two distinct stale edits cannot both post and replay stops when the source assignment is revoked', async () => {
  const f = fixture(); f.act('finance')
  const make = reference => mutation('post_ledger', 1, { orderId: 'one', category: 'cost_price', amount: '1.00', occurredOn: '2026-11-28', reference, note: '' })
  const input = make('race-one'), results = await Promise.allSettled([f.service.mutateOrderOperations(input), f.service.mutateOrderOperations(make('race-two'))])
  assert.equal(results.filter(item => item.status === 'fulfilled').length, 1); assert.equal(results.find(item => item.status === 'rejected').reason.code, 'OPERATIONS_STALE')
  f.db.exec("UPDATE order_ops_orders SET finance_owner_id=NULL WHERE order_id='one'")
  await assert.rejects(f.service.mutateOrderOperations(input), error => error.status === 404)
})
test('audit failure and access revocation inside the transaction roll every change back', async () => {
  const f = fixture(); f.auditFailure(true)
  await assert.rejects(post(f, 'cost_price', '10.00'), error => error.status === 503 && !error.message.includes('private'))
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM order_ops_entries').get().n, 0); assert.equal((await detail(f)).order.version, 1)
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM order_ops_requests').get().n, 0)
  f.auditFailure(false); f.act('sales'); f.beforeBegin(() => f.db.exec("UPDATE staff_credentials SET session_version=2 WHERE staff_id='sales'"))
  await assert.rejects(f.service.mutateOrderOperations(mutation('save_order', 1, { orderId: 'one', changes: { promiseNotes: 'Must roll back' } })), error => error.code === 'ACCESS_CHANGED')
  assert.equal(f.db.prepare("SELECT promise_notes FROM order_ops_orders WHERE order_id='one'").get().promise_notes, '')
})
test('reversals cannot be duplicated, altered, deleted or detach a recorded refund from its purchase', async () => {
  const f = fixture(), yard = await supplier(f), purchase = await po(f, yard)
  await f.service.mutateOrderOperations(mutation('save_po', 1, { orderId: 'one', purchaseOrderId: purchase.entityId, changes: { status: 'sent' } }))
  await f.service.mutateOrderOperations(mutation('record_po_payment', 2, { purchaseOrderId: purchase.entityId, kind: 'charge', amount: '100', occurredOn: '2026-11-28', reference: 'reverse-charge', note: '' }))
  await f.service.mutateOrderOperations(mutation('record_po_payment', 3, { purchaseOrderId: purchase.entityId, kind: 'refund', amount: '10', occurredOn: '2026-11-28', reference: 'reverse-refund', note: '' }))
  let result = await detail(f), charge = result.ledger.find(item => item.reference === 'reverse-charge'), refund = result.ledger.find(item => item.reference === 'reverse-refund')
  const reverse = (entryId, reference) => f.service.mutateOrderOperations(mutation('reverse_entry', result.order.version, { orderId: 'one', entryId, occurredOn: '2026-11-28', reference, note: 'Correct original recorded evidence' }))
  await assert.rejects(reverse(charge.id, 'bad-reverse'), error => error.status === 400)
  await reverse(refund.id, 'refund-corrected'); result = await detail(f)
  await assert.rejects(reverse(refund.id, 'refund-corrected-twice'), error => error.status === 400)
  await reverse(charge.id, 'charge-corrected'); result = await detail(f)
  assert.equal(result.financials.totalBuy, '0.00'); assert.equal(result.financials.gp, null); assert.equal(result.ledger.length, 4)
  assert.ok(!f.calls.some(call => /(?:UPDATE|DELETE FROM) public\.order_ops_entries/.test(call.sql)))
})
test('literal filters, month, owner, page counts and unavailable storage are truthful', async () => {
  const f = fixture(); f.db.exec("UPDATE orders SET ordernumber='ORDER-10%' WHERE id='one'; UPDATE orders SET ordernumber='ORDER-100' WHERE id='two'")
  assert.deepEqual((await f.service.getOrderOperationsIndex({ q: '10%' })).items.map(item => item.id), ['one'])
  assert.equal((await f.service.getOrderOperationsIndex({ q: "' OR 1=1 --" })).pagination.total, 0)
  assert.equal((await f.service.getOrderOperationsIndex({ month: '2026-10' })).pagination.total, 0)
  assert.equal((await f.service.getOrderOperationsIndex({ ownerId: 'finance' })).pagination.total, 1)
  f.act('sales'); await assert.rejects(f.service.getOrderOperationsIndex({ ownerId: 'other' }), error => error.status === 403)
  f.act('owner'); f.db.exec('DROP TABLE order_ops_requests')
  await assert.rejects(supplier(f), error => error.code === 'OPERATIONS_STORAGE_UNAVAILABLE')
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM order_ops_suppliers').get().n, 0)
})
test('HTTP validates live access, exact origin, JSON bounds and schedules routing only after committed saves', async () => {
  const f = fixture(), input = mutation('save_supplier', 0, { supplierId: null, changes: { name: 'HTTP yard' } })
  assert.equal((await f.route.POST(request(input, 'https://attacker.example'))).status, 403)
  assert.equal((await f.route.POST(request('{'))).status, 400)
  assert.equal((await f.route.POST(request(' '.repeat(65537)))).status, 413)
  assert.equal((await f.route.POST(request({ ...input, actor: 'owner' }))).status, 400)
  assert.equal(f.schedules.length, 0)
  const response = await f.route.POST(request(input)); assert.equal(response.status, 200); assert.match(response.headers.get('cache-control'), /no-store/)
  assert.equal(f.schedules.length, 1); assert.equal(f.events().length, 1)
  assert.equal((await f.route.GET(new Request('https://portal.example.test/api/order-operations?orderId=one'))).status, 200)
  assert.equal((await f.route.GET(new Request('https://portal.example.test/api/order-operations?view=orders&page=1&page=2'))).status, 400)
  const { NextRequest } = require('next/server')
  const local = new NextRequest('http://127.0.0.1:3100/api/order-operations', { method: 'POST', headers: { origin: 'http://127.0.0.1:3100', host: '127.0.0.1:3100', 'content-type': 'application/json' }, body: '{}' })
  assert.equal((await f.route.POST(local)).status, 400)
  assert.ok(!f.calls.some(call => /(?:INSERT INTO|UPDATE|DELETE FROM) public\.orders\b/.test(call.sql)))
})
