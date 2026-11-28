const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
function load(file, dependencies) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
  new Function('require', 'module', 'exports', outputText)(name => {
    if (name in dependencies) return dependencies[name]
    throw Error(`Unexpected dependency: ${name}`)
  }, module, module.exports)
  return module.exports
}
const policy = load('lib/order-operations-policy.ts', { zod: require('zod') })
const api = load('lib/operations-assistant-tools.ts', {
  'server-only': {}, ai: { tool: value => value }, zod: require('zod'),
  '@/lib/order-operations': {}, '@/lib/order-operations-policy': policy,
})
const checkedAt = '2026-11-28T16:00:00Z'
const poId = '11111111-1111-4111-8111-111111111111', caseId = '22222222-2222-4222-8222-222222222222'
const order = {
  id: 'order_1', orderNumber: 'AU-1', status: 'confirmed', customerName: 'Private Person', customerEmail: 'private@example.test', customerPhone: 'private-phone',
  shippingAddress: 'Private address', billingAddress: 'Private billing', items: [{ productId: 'p1', name: 'Engine', quantity: 1, unitPrice: '1000.01', secret: 'not-returned' }],
  itemsOmitted: 0, sourceTotal: '1000.01', sellingPrice: '1000.01', sellingPriceSource: 'source_order_total', currency: 'USD',
  salesOwnerId: 'sales1', invoiceAuthorId: null, handlerId: 'support1', buyerId: 'buy1', financeOwnerId: 'finance1',
  warrantyTerms: 'Private freeform', promisedMileage: null, promiseNotes: 'Private freeform', saleDate: '2026-11-28', invoiceStatus: 'issued',
  version: 1, createdAt: checkedAt, updatedAt: checkedAt, sourceUrl: '/staff/operations/order_1', allowedActions: ['post_ledger'],
}
const purchaseOrder = {
  id: poId, orderId: 'order_1', orderNumber: 'AU-1', supplierId: 'supplier1', supplierName: 'Sample Yard', supplierStatus: 'dnc',
  buyerId: 'buy1', status: 'confirmed', reference: 'PO-AU-1', description: 'Private description', expectedAmount: '400.01',
  chargedAmount: '300.01', refundedAmount: '0.01', differenceAmount: '100.00', expectedOn: '2026-12-01', notes: 'Private supplier note',
  version: 1, createdAt: checkedAt, updatedAt: checkedAt, sourceUrl: `/staff/operations/order_1?po=${poId}`, allowedActions: ['record_po_payment'],
}
const operationalCase = {
  id: caseId, orderId: 'order_1', orderNumber: 'AU-1', kind: 'customer_refund', title: 'Recorded refund request', status: 'partially_settled', assignedToId: 'finance1',
  supplierId: null, purchaseOrderId: poId, reason: 'Private reason', notes: 'Private case note', expectedAmount: '100.01', settledAmount: '50.01',
  writtenOffAmount: '0.00', balanceAmount: '50.00', promisedOn: null, dueOn: '2026-12-01', version: 1,
  createdAt: checkedAt, updatedAt: checkedAt, sourceUrl: `/staff/operations/order_1?case=${caseId}`, allowedActions: ['record_case_entry'],
}
const financials = {
  currency: 'USD', sellingPrice: '1000.01', costPrice: '300.01', ownShipping: '25.00', additionalShipping: '0.00', totalBuy: '325.01',
  gp: '675.00', customerRefundDispute: '50.01', returnShipment: '0.00', replacementBuy: '0.00', replacementShipment: '0.00',
  yardRefund: '0.01', finalGp: '625.00', writeOff: '0.00', afterWriteOff: '625.00', hasRecordedCosts: true, entryCount: 110, note: 'Private aggregation note',
}
const ledger = Array.from({ length: 100 }, (_, i) => ({ id: `entry-${i}`, orderId: order.id, purchaseOrderId: poId, caseId: null, category: 'cost_price', amount: '0.01',
  direction: 'posted', reversesId: null, reversedById: null, occurredOn: '2026-11-28', reference: `record-${i}`, note: 'Private ledger note', actorName: 'Sample Finance', createdAt: checkedAt, allowedActions: ['reverse_entry'] }))
function fixture(overrides = {}) {
  const calls = [], detail = {
    order, purchaseOrders: [purchaseOrder], cases: [operationalCase], suppliers: [{ name: 'Private entire supplier' }], ledger,
    financials, permissions: { canViewFinancials: true }, events: [{ summary: 'Private event' }], checkedAt,
    truncated: { purchaseOrders: false, cases: false, ledger: false, events: false, suppliers: false },
  }
  const deps = {
    authorize: async () => { calls.push('auth'); return { role: 'finance_team', accessLevel: 'limited' } }, workspace: 'staff',
    detail: async id => { calls.push(['detail', id]); return detail },
    index: async input => { calls.push(['index', input]); return { checkedAt, scope: 'Current finance assignments only',
      permissions: { canViewFinancials: true }, pagination: { page: 1, pageSize: 25, total: 101, hasMore: true },
      items: input.view === 'purchase_orders' ? [purchaseOrder] : input.view === 'cases' ? [operationalCase] : [order],
      report: { orders: 101, ordersWithRecordedCosts: 99, sellingPrice: '123456.01', totalBuy: '90000.01', finalGp: '33000.00', afterWriteOff: '32000.00',
        customerRefundBalance: '500.01', supplierRecoveryBalance: '50.00', storeCreditBalance: '0.00', currency: 'USD', note: 'Private report note' },
    } },
    ...overrides,
  }
  return { tools: api.createOperationsAssistantTools(deps), calls, detail }
}

test('operations tools authenticate every read before source access and exclude developer/customer permission bypasses', async () => {
  for (const viewer of [null, { role: 'developer_team' }, { role: 'owner' }, { role: 'forged' }]) {
    const f = fixture({ authorize: async () => viewer })
    for (const [name, input] of [['listOperationsWork', {}], ['readOrderOperations', { orderId: 'order_1' }], ['getOrderCostProfit', { orderId: 'order_1' }]]) {
      await assert.rejects(f.tools[name].execute(input), error => [401, 403].includes(error.status))
    }
    assert.equal(f.calls.length, 0)
  }
  const f = fixture({ authorize: async () => { throw Error('auth unavailable') } })
  await assert.rejects(f.tools.listOperationsWork.execute({}), /auth unavailable/)
  assert.equal(f.calls.length, 0)
})

test('five staff departments retain distinct read-only financial gates independent of arbitrary browser fields', async () => {
  for (const role of ['sales_agent', 'support_team', 'buying_team']) {
    const f = fixture({ authorize: async () => ({ role, accessLevel: 'limited' }) })
    assert.equal((await f.tools.listOperationsWork.execute({ view: 'purchase_orders' })).items[0].chargedAmount, '300.01')
    await assert.rejects(f.tools.getOrderCostProfit.execute({ orderId: 'order_1' }), error => error.status === 403)
    await assert.rejects(f.tools.getOperationsFinancialReport.execute({}), error => error.status === 403)
    assert.equal(f.calls.filter(Array.isArray).length, 1)
  }
  for (const [name, input] of [['listOperationsWork', { ownerId: 'another-staff' }], ['listOperationsWork', { page: 10001 }], ['readOrderOperations', { orderId: '../other' }], ['getOrderCostProfit', { orderId: 'order_1', accessLevel: 'all' }]]) {
    const f = fixture()
    await assert.rejects(f.tools[name].execute(input), error => error.status === 400)
    assert.deepEqual(f.calls, ['auth'])
  }
  const tools = Object.keys(fixture().tools)
  assert.equal(tools.some(name => /mutate|send|approve|pay|create|update|refund/i.test(name)), false)
})

test('source service exact scope and failures are preserved; no query can supply a customer owner or fake zero totals', async () => {
  const f = fixture(), result = await f.tools.listOperationsWork.execute({ q: 'AU-1', view: 'orders', page: 2 })
  assert.deepEqual(f.calls, ['auth', ['index', { view: 'orders', q: 'AU-1', page: 2 }]])
  assert.equal(result.scope, 'Current finance assignments only'); assert.equal(result.pagination.total, 101)
  const error = Object.assign(Error('record unavailable'), { status: 404 })
  const denied = fixture({ detail: async () => { throw error } })
  await assert.rejects(denied.tools.readOrderOperations.execute({ orderId: 'order_1' }), value => value.status === 404)
  const unavailable = fixture({ index: async () => { throw Object.assign(Error('storage unavailable'), { status: 503 }) } })
  await assert.rejects(unavailable.tools.getOperationsFinancialReport.execute({}), value => value.status === 503)
})

test('exact order and PO/case projections preserve cents and evidence while excluding private contacts, notes and secrets', async () => {
  const f = fixture()
  const whole = await f.tools.readOrderOperations.execute({ orderId: 'order_1' })
  assert.equal(whole.order.items[0].unitPrice, '1000.01'); assert.equal(whole.order.promisedMileage, null)
  assert.equal(whole.purchaseOrders[0].supplierStatus, 'dnc'); assert.equal(whole.cases[0].balanceAmount, '50.00')
  const po = await f.tools.readOperationsPurchaseOrder.execute({ orderId: 'order_1', purchaseOrderId: poId })
  const c = await f.tools.readOperationalCase.execute({ orderId: 'order_1', caseId })
  assert.equal(po.found, true); assert.equal(po.purchaseOrder.refundedAmount, '0.01')
  assert.equal(c.found, true); assert.equal(c.case.settledAmount, '50.01')
  assert.equal(whole.checkedAt, checkedAt); assert.match(whole.sourceUrl, /^\/staff\/operations\//)
  assert.doesNotMatch(JSON.stringify([whole.order, whole.purchaseOrders, whole.cases, whole.financials, po.purchaseOrder, c.case]), /Private|private@example|private-phone|not-returned|allowedActions|token|password|note"|reason"/i)
})

test('financial service totals are not recomputed from truncated ledger pages and unknown costs stay unknown', async () => {
  const f = fixture()
  const result = await f.tools.getOrderCostProfit.execute({ orderId: 'order_1' })
  assert.equal(result.financials.finalGp, '625.00'); assert.equal(result.financials.entryCount, 110)
  assert.equal(result.ledger.length, 80); assert.equal(result.ledgerTruncated, true)
  assert.equal(result.ledger[0].amount, '0.01'); assert.equal(result.amountUnit, 'decimal dollars')
  assert.doesNotMatch(JSON.stringify(result.ledger), /Private|allowedActions|note/)
  f.detail.financials = { ...financials, gp: null, finalGp: null, afterWriteOff: null, hasRecordedCosts: false }
  const missing = await f.tools.getOrderCostProfit.execute({ orderId: 'order_1' })
  assert.equal(missing.financials.finalGp, null); assert.equal(missing.financials.hasRecordedCosts, false)
  f.detail.permissions.canViewFinancials = false
  assert.equal((await f.tools.readOrderOperations.execute({ orderId: 'order_1' })).financials, null)
  await assert.rejects(f.tools.getOrderCostProfit.execute({ orderId: 'order_1' }), error => error.status === 403)
})

test('bounded exact snapshots disclose limits rather than treating a missing PO/case as globally nonexistent', async () => {
  const f = fixture(); f.detail.truncated.cases = true; f.detail.truncated.purchaseOrders = true
  const id = '33333333-3333-4333-8333-333333333333'
  const c = await f.tools.readOperationalCase.execute({ orderId: 'order_1', caseId: id })
  const po = await f.tools.readOperationsPurchaseOrder.execute({ orderId: 'order_1', purchaseOrderId: id })
  assert.equal(c.found, false); assert.equal(c.case, null); assert.equal(c.searchTruncated, true)
  assert.equal(po.found, false); assert.equal(po.purchaseOrder, null); assert.equal(po.searchTruncated, true)
  assert.match(c.note, /does not establish existence outside/)
})

test('finance reports are full scoped aggregates with selected month and trusted decimal amounts, never a list sum', async () => {
  const f = fixture(), report = await f.tools.getOperationsFinancialReport.execute({ month: '2026-11' })
  assert.deepEqual(f.calls, ['auth', ['index', { view: 'reports', month: '2026-11' }]])
  assert.equal(report.report.orders, 101); assert.equal(report.report.sellingPrice, '123456.01')
  assert.equal(report.report.ordersWithRecordedCosts, 99); assert.equal(report.currency, 'USD')
  assert.equal(report.sourceUrl, '/staff/operations?view=reports&month=2026-11')
  assert.equal(report.scope, 'Current finance assignments only')
  assert.doesNotMatch(JSON.stringify(report), /Private report note/)
  const admin = fixture({ workspace: 'admin', authorize: async () => ({ email: 'owner@example.test' }) })
  assert.equal((await admin.tools.getOperationsFinancialReport.execute({})).sourceUrl, '/admin/order-operations?view=reports')
})
