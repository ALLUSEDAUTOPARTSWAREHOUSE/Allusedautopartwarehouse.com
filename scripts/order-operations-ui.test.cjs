const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const test = require('node:test')
const ts = require('typescript')

const jsx = (type, props) => ({ type, props: props || {} })
function compile(path, modules, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '..', path), 'utf8'), {
    fileName: path, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(name => {
    if (!(name in modules)) throw new Error(`Unexpected import ${name}`)
    return modules[name]
  }, module, module.exports, ...Object.values(globals))
  return module.exports
}
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(tree.props?.children, type)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ').replace(/\s+/g, ' ')
  if (tree == null || typeof tree === 'boolean') return ''
  return typeof tree === 'object' ? text(tree.props?.children) : String(tree)
}
const jsxModules = {
  'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
  'next/link': { __esModule: true, default: 'Link' },
  'lucide-react': Object.fromEntries(['AlertCircle', 'ArrowDownToLine', 'Loader2', 'CheckCircle2', 'ShieldCheck'].map(name => [name, name])),
}
const shared = compile('components/order-operations/shared.tsx', jsxModules)
const filters = compile('components/order-operations/filters.ts', {})

test('page export uses an explicit permitted-column allowlist and neutralizes spreadsheet formulas', () => {
  const columns = [{ key: 'order', label: 'Order', value: row => row.order }, { key: 'note', label: 'Note', value: row => row.note }]
  const csv = shared.pageCsv(columns, [{ order: 'ORDER-1', note: '=HYPERLINK("https://example.test")', cvv: 'DO-NOT-EXPORT', card: 'DO-NOT-EXPORT' }, { order: 'ORDER-2', note: 'Line one\nLine two, quoted "value"' }])
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/example.test""\)"/)
  assert.match(csv, /"Line one\nLine two, quoted ""value"""/)
  assert.doesNotMatch(csv, /DO-NOT-EXPORT|cvv|card/)
  for (const value of ['+1+1', '-1+1', '@SUM(A1)', '  =2+2', '\t=2+2', '\r=2+2']) assert.ok(shared.csvCell(value).startsWith('"\''), value)
})

test('decimal monetary display preserves cents without floating-point conversion', () => {
  assert.equal(shared.money('12345678901234567890.12'), '$12,345,678,901,234,567,890.12')
  assert.equal(shared.money('-0.01'), '-$0.01')
  assert.equal(shared.money('10.5'), '$10.50')
  assert.equal(shared.money(null), '—')
  assert.equal(shared.money('not recorded'), '—')
})

test('internal order table exposes all configured columns and exact record links', () => {
  const columns = [{ key: 'order', label: 'Order', value: row => row.id, frozen: 'order' }, { key: 'customer', label: 'Customer', value: row => row.name, frozen: 'customer' }, { key: 'amount', label: 'Recorded sale', value: row => row.amount }]
  const tree = shared.DataTable({ rows: [{ id: 'order-1', name: 'Customer', amount: '1500.00' }], columns, rowKey: row => row.id, rowHref: row => `/staff/operations/${row.id}`, label: 'Assigned orders', empty: 'No assigned records.' })
  assert.equal(nodes(tree, 'th').length, 3)
  assert.equal(nodes(tree, 'td').length, 3)
  assert.ok(nodes(tree, 'td')[0].props.className.includes('sticky left-0'))
  assert.ok(nodes(tree, 'td')[1].props.className.includes('md:sticky md:left-44'))
  assert.deepEqual(nodes(tree, 'Link').map(node => node.props.href), ['/staff/operations/order-1', '/staff/operations/order-1'])
  assert.ok(nodes(tree, 'div').some(node => node.props.role === 'region' && node.props.tabIndex === 0))
})

test('desk query parsing keeps exact filters and rejects invalid arrays, months and page numbers', () => {
  const query = { tab: 'customer_refunds', q: ' ORDER-1 ', month: '2026-11', ownerId: 'user-1', status: 'open', page: '3' }
  const parsed = filters.parseDeskQuery(query)
  assert.deepEqual(parsed, { ...query, q: 'ORDER-1', page: 3 })
  assert.match(filters.deskPageQuery(parsed), /month=2026-11/)
  for (const invalid of [{ tab: 'private' }, { q: ['one', 'two'] }, { month: '2026-13' }, { ownerId: '../admin' }, { page: '0' }, { page: '1.5' }]) assert.equal(filters.parseDeskQuery(invalid), null)
  assert.equal(filters.validOrderRouteId('order-123'), true)
  assert.equal(filters.validOrderRouteId('../orders'), false)
})

function reviewFixture(handler, onSaved = async () => {}) {
  const slots = [], requests = [], effects = []
  let cursor = 0, reloads = 0
  const react = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }] },
    useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] },
    useEffect(callback) { cursor++; effects.push(callback) },
  }
  const api = async (url, init) => { requests.push({ url, ...init }); const value = await handler(requests.length, init); return value && typeof value === 'object' ? { requestId: JSON.parse(init.body).requestId, ...value } : value }
  const module = compile('components/order-operations/reviewed-operation.tsx', {
    ...jsxModules, react,
    './shared': { ...shared, operationsRequest: api },
    '@/components/ui/dialog': Object.fromEntries(['Dialog', 'DialogContent', 'DialogDescription', 'DialogHeader', 'DialogTitle'].map(name => [name, name])),
  })
  const render = () => { cursor = 0; return module.useReviewedOperation({ endpoint: '/api/order-operations', validateReceipt: value => value?.ok === true, onSaved, onReload: async () => { reloads++ } }) }
  return {
    render, requests,
    prepare(payload) { render().prepare({ title: 'Record supplier payment', description: 'Record an existing payment.', fields: [{ label: 'Amount', value: payload.amount }], payload, financial: true }) },
    confirm() { nodes(render().dialog, 'input')[0].props.onChange({ target: { checked: true } }) },
    async click(label) { const button = nodes(render().dialog, 'button').find(node => text(node).trim() === label); assert.ok(button, label); assert.equal(Boolean(button.props.disabled), false); await button.props.onClick(); await new Promise(resolve => setImmediate(resolve)) },
    get reloads() { return reloads },
  }
}

test('a reviewed operation freezes values and requires confirmation before any write', async () => {
  const ui = reviewFixture(async () => ({ ok: true }))
  const payload = { requestId: 'request-1', expectedVersion: 3, amount: '125.10' }
  ui.prepare(payload)
  payload.amount = '999.00'
  assert.equal(ui.requests.length, 0)
  assert.equal(nodes(ui.render().dialog, 'button').find(node => text(node) === 'Confirm and record').props.disabled, true)
  assert.match(text(ui.render().dialog), /125.10/)
  assert.match(text(ui.render().dialog), /does not send money/)
  ui.confirm(); await ui.click('Confirm and record')
  assert.deepEqual(JSON.parse(ui.requests[0].body), { requestId: 'request-1', expectedVersion: 3, amount: '125.10' })
})

test('unknown operation results retain the identical request ID, fields and version for explicit retry', async () => {
  const ui = reviewFixture(async call => { if (call === 1) throw new TypeError('Response lost'); return { ok: true } })
  ui.prepare({ requestId: 'request-2', expectedVersion: 4, amount: '120.00' }); ui.confirm(); await ui.click('Confirm and record')
  assert.match(text(ui.render().dialog), /server may have saved this action/i)
  await ui.click('Retry the identical reviewed request')
  assert.equal(ui.requests.length, 2)
  assert.equal(ui.requests[0].body, ui.requests[1].body)
  assert.match(ui.render().receipt, /server confirmed/)
})

test('stale mutations require reloading rather than overwriting a newer version', async () => {
  const ui = reviewFixture(async () => { throw new shared.OperationsRequestError('Version changed', 409) })
  ui.prepare({ requestId: 'request-3', expectedVersion: 1, amount: '100.00' }); ui.confirm(); await ui.click('Confirm and record')
  assert.match(text(ui.render().dialog), /saved record changed/)
  assert.equal(nodes(ui.render().dialog, 'button').some(node => text(node).includes('Retry')), false)
  await ui.click('Reload and review the record')
  assert.equal(ui.requests.length, 1)
  assert.equal(ui.reloads, 1)
})

test('a response for another request is never presented as this action succeeding', async () => {
  const ui = reviewFixture(async () => ({ ok: true, requestId: 'different-request' }))
  ui.prepare({ requestId: 'request-4', expectedVersion: 1, amount: '100.00' }); ui.confirm(); await ui.click('Confirm and record')
  assert.match(text(ui.render().dialog), /did not match this exact reviewed action/)
  assert.equal(ui.render().receipt, '')
  assert.equal(ui.requests.length, 1)
})

const policy = compile('lib/order-operations-policy.ts', { zod: require('zod') })
const columns = compile('components/order-operations/columns.tsx', { ...jsxModules, './shared': shared })
const allPermissions = {
  canViewFinancials: true, canEditOrder: true, canEditPromises: true, canEditInvoice: true, canAssign: true,
  canManageSuppliers: true, canManageRestrictions: true, canManagePurchaseOrders: true, canRecordPurchases: true,
  canManageCases: true, canPostLedger: true, canReverseLedger: true, canViewSuppliers: true, canViewPurchaseOrders: true,
  canEditCaseAmounts: true, canApproveCases: true, canRecordSettlements: true,
  allowedCaseTypes: ['customer_refund', 'supplier_recovery', 'dispute', 'support', 'store_credit'],
}
const supplierId = '20000000-0000-4000-8000-000000000001'
const poId = '30000000-0000-4000-8000-000000000001'
const caseId = '40000000-0000-4000-8000-000000000001'
const timestamp = '2026-11-28T14:00:00.000Z'
const supplier = { id: supplierId, name: 'Test supplier', email: 'yard@example.test', phone: '', address: '', notes: '', status: 'active', restrictionReason: '', ownerId: 'buyer-1', version: 2, createdAt: timestamp, updatedAt: timestamp, allowedActions: ['save_supplier'] }
const order = {
  id: 'order-1', orderNumber: 'TEST-ORDER-1', status: 'confirmed', customerName: 'Test customer', customerEmail: 'customer@example.test', customerPhone: '', shippingAddress: 'Test delivery address', billingAddress: null, addressType: 'commercial', liftgateRequired: false,
  items: [{ productId: 'test-unit', name: 'Test engine', quantity: 1, unitPrice: '1500.00', productPath: '/staff/catalog/honda/test-engine' }], itemsOmitted: 0,
  sourceTotal: '1740.00', sellingPrice: '1740.00', sellingPriceSource: 'source_order_total', currency: 'USD', salesOwnerId: 'sales-1', invoiceAuthorId: null, handlerId: 'support-1', buyerId: 'buyer-1', financeOwnerId: 'finance-1', warrantyTerms: '', promisedMileage: null, promiseNotes: '', saleDate: null, invoiceStatus: 'not_recorded', version: 3, createdAt: timestamp, updatedAt: timestamp, sourceUrl: '/staff/operations/order-1', allowedActions: ['save_order', 'save_po', 'save_case', 'post_ledger', 'reverse_entry'],
}
const po = { id: poId, orderId: order.id, orderNumber: order.orderNumber, supplierId, supplierName: supplier.name, supplierStatus: 'active', buyerId: 'buyer-1', status: 'confirmed', reference: 'TEST-PO-1', description: 'Recorded test unit', expectedAmount: '250.00', chargedAmount: '200.00', refundedAmount: '30.00', differenceAmount: '80.00', expectedOn: null, notes: '', version: 4, createdAt: timestamp, updatedAt: timestamp, sourceUrl: '/staff/operations/order-1', allowedActions: ['save_po', 'record_po_payment'] }
const caseRecord = { id: caseId, orderId: order.id, orderNumber: order.orderNumber, kind: 'customer_refund', title: 'Test partial refund', status: 'partially_settled', assignedToId: 'finance-1', supplierId: null, purchaseOrderId: null, reason: 'Recorded test issue', notes: '', expectedAmount: '100.00', settledAmount: '25.00', writtenOffAmount: '0.00', balanceAmount: '75.00', promisedOn: null, dueOn: null, version: 5, createdAt: timestamp, updatedAt: timestamp, sourceUrl: '/staff/operations/order-1', allowedActions: ['save_case', 'record_case_entry'] }
const staff = [
  { id: 'sales-1', name: 'Test Sales', role: 'sales_agent' }, { id: 'support-1', name: 'Test Support', role: 'support_team' },
  { id: 'buyer-1', name: 'Test Buyer', role: 'buying_team' }, { id: 'finance-1', name: 'Test Finance', role: 'finance_team' },
]
const formContext = { actor: { id: 'admin-1', name: 'Test Admin', role: 'owner', allAccess: true }, permissions: allPermissions, staff, suppliers: [supplier], order, purchaseOrders: [po] }

function expand(tree) {
  if (Array.isArray(tree)) return tree.map(expand)
  if (!tree || typeof tree !== 'object') return tree
  if (typeof tree.type === 'function') return expand(tree.type(tree.props))
  return { ...tree, props: { ...tree.props, children: expand(tree.props?.children) } }
}
function formFixture(name, props = {}) {
  const slots = [], reviews = []
  let cursor = 0, uuid = 0
  const module = compile('components/order-operations/forms.tsx', {
    ...jsxModules,
    react: { useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }] } },
    '@/lib/order-operations-policy': policy, './shared': shared, './columns': columns,
  }, { crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` } })
  const render = () => { cursor = 0; return expand(module[name]({ context: formContext, disabled: false, onReview: value => reviews.push(value), onCancel() {}, ...props })) }
  return {
    render, reviews,
    change(name, value) { const field = ['input', 'select', 'textarea'].flatMap(type => nodes(render(), type)).find(node => node.props.name === name); assert.ok(field, name); field.props.onChange({ target: { value } }) },
    submit() { nodes(render(), 'form')[0].props.onSubmit({ preventDefault() {} }) },
  }
}

test('limited sales edits only permitted promises and preserves separate responsibility and invoice fields', () => {
  const permissions = { ...allPermissions, canAssign: false, canEditInvoice: false }
  const ui = formFixture('OrderProfileForm', { order, context: { ...formContext, permissions, actor: { id: 'sales-1', name: 'Test Sales', role: 'sales_agent', allAccess: false } } })
  const fields = ['input', 'select', 'textarea'].flatMap(type => nodes(ui.render(), type)).map(node => node.props.name)
  assert.equal(fields.includes('salesOwnerId'), false)
  assert.equal(fields.includes('sellingPrice'), false)
  ui.change('warrantyTerms', 'Written unit warranty reference W-1'); ui.change('promisedMileage', '0'); ui.change('saleDate', '2026-11-27'); ui.submit()
  assert.equal(ui.reviews.length, 1)
  assert.deepEqual(ui.reviews[0].payload.changes, { warrantyTerms: 'Written unit warranty reference W-1', promisedMileage: 0, saleDate: '2026-11-27' })
  assert.equal(ui.reviews[0].payload.expectedVersion, order.version)
  assert.equal(ui.reviews[0].payload.orderId, order.id)
})

test('a DNC supplier cannot be selected for new purchasing, while active supplier data creates an exact reviewed PO', () => {
  const blocked = { ...supplier, status: 'dnc' }
  const ui = formFixture('PurchaseOrderForm', { order, purchaseOrder: null, context: { ...formContext, suppliers: [blocked] } })
  ui.change('supplierId', blocked.id); ui.change('expectedAmount', '350.25'); ui.submit()
  assert.equal(ui.reviews.length, 0)
  assert.match(text(ui.render()), /New purchasing is blocked/)
  const allowed = formFixture('PurchaseOrderForm', { order, purchaseOrder: null })
  allowed.change('supplierId', supplier.id); allowed.change('expectedAmount', '350.25'); allowed.change('reference', 'PO-REVIEW-1'); allowed.submit()
  assert.equal(allowed.reviews[0].payload.action, 'save_po')
  assert.equal(allowed.reviews[0].payload.expectedVersion, 0)
  assert.equal(allowed.reviews[0].payload.purchaseOrderId, null)
  assert.equal(allowed.reviews[0].payload.changes.expectedAmount, '350.25')
  assert.equal(allowed.reviews[0].payload.changes.supplierId, supplier.id)
})

test('supplier DNC changes require a reason and remain reviewed operations changes', () => {
  const ui = formFixture('SupplierForm', { supplier })
  ui.change('supplierStatus', 'dnc'); ui.submit()
  assert.equal(ui.reviews.length, 0)
  ui.change('restrictionReason', 'Recorded unresolved supplier issue'); ui.submit()
  assert.equal(ui.reviews[0].payload.action, 'save_supplier')
  assert.equal(ui.reviews[0].payload.expectedVersion, supplier.version)
  assert.deepEqual(ui.reviews[0].payload.changes, { status: 'dnc', restrictionReason: 'Recorded unresolved supplier issue' })
})

test('partial case settlement cannot exceed its recorded balance and creates only one ledger-producing command', () => {
  const ui = formFixture('FinancialEntryForm', { order, editor: { kind: 'case_entry', caseRecord, entryKind: 'settlement' } })
  ui.change('amount', '75.01'); ui.change('reference', 'PROVIDER-REFUND-1'); ui.submit()
  assert.equal(ui.reviews.length, 0)
  assert.match(text(ui.render()), /exceeds the current outstanding/)
  ui.change('amount', '50.25'); ui.submit()
  assert.equal(ui.reviews.length, 1)
  assert.equal(ui.reviews[0].payload.action, 'record_case_entry')
  assert.equal(ui.reviews[0].payload.caseId, caseRecord.id)
  assert.equal(ui.reviews[0].payload.expectedVersion, caseRecord.version)
  assert.equal(ui.reviews[0].payload.amount, '50.25')
  assert.equal(ui.reviews[0].payload.kind, 'settlement')
  assert.equal('category' in ui.reviews[0].payload, false)
})

test('supplier refunds are capped to the remaining recorded charge, and DNC charges stay blocked', () => {
  const ui = formFixture('FinancialEntryForm', { order, editor: { kind: 'po_payment', po, paymentKind: 'refund' } })
  ui.change('reference', 'YARD-REFUND-1'); ui.change('amount', '170.01'); ui.submit()
  assert.equal(ui.reviews.length, 0)
  ui.change('amount', '90.50'); ui.submit()
  assert.equal(ui.reviews[0].payload.action, 'record_po_payment')
  assert.equal(ui.reviews[0].payload.kind, 'refund')
  assert.equal(ui.reviews[0].payload.amount, '90.50')
  assert.equal('costCategory' in ui.reviews[0].payload, false)
  const blocked = formFixture('FinancialEntryForm', { order, editor: { kind: 'po_payment', po: { ...po, supplierStatus: 'dnc' }, paymentKind: 'charge' } })
  blocked.change('reference', 'YARD-CHARGE-1'); blocked.change('amount', '10.00'); blocked.submit()
  assert.equal(blocked.reviews.length, 0)
  assert.match(text(blocked.render()), /DNC supplier or cancelled purchase order/)
})

test('limited support can edit case evidence and follow-up without changing money, approval or ownership', () => {
  const permissions = { ...allPermissions, canAssign: false, canEditCaseAmounts: false, canApproveCases: false, canRecordSettlements: false, allowedCaseTypes: ['support'] }
  const ui = formFixture('CaseForm', { order, caseRecord, context: { ...formContext, permissions, actor: { id: 'support-1', name: 'Test Support', role: 'support_team', allAccess: false } } })
  const controls = ['input', 'select', 'textarea'].flatMap(type => nodes(ui.render(), type))
  assert.equal(controls.some(node => ['expectedAmount', 'promisedOn', 'assignedToId'].includes(node.props.name)), false)
  const status = nodes(ui.render(), 'select').find(node => node.props.name === 'caseStatus')
  assert.equal(nodes(status, 'option').some(node => node.props.value === 'approved'), false)
  ui.change('notes', 'Customer supplied additional recorded evidence'); ui.change('dueOn', '2026-12-01'); ui.submit()
  assert.equal(ui.reviews.length, 1)
  assert.deepEqual(ui.reviews[0].payload.changes, { notes: 'Customer supplied additional recorded evidence', dueOn: '2026-12-01' })
})

test('support cases remain nonfinancial even for admins and finance cannot edit sales-only agreement fields', () => {
  const support = formFixture('CaseForm', { order, caseRecord: null, initialKind: 'support' })
  const fields = ['input', 'select'].flatMap(type => nodes(support.render(), type))
  assert.equal(fields.some(node => node.props.name === 'expectedAmount'), false)
  const status = nodes(support.render(), 'select').find(node => node.props.name === 'caseStatus')
  assert.equal(nodes(status, 'option').some(node => ['approved', 'settled', 'partially_settled'].includes(node.props.value)), false)
  support.change('title', 'Recorded support follow-up'); support.submit()
  assert.equal(support.reviews[0].payload.changes.expectedAmount, '0.00')
  const finance = formFixture('OrderProfileForm', { order, context: { ...formContext, permissions: { ...allPermissions, canAssign: false, canEditPromises: false } } })
  const invoiceFields = ['input', 'select', 'textarea'].flatMap(type => nodes(finance.render(), type)).map(node => node.props.name)
  assert.equal(invoiceFields.includes('saleDate'), false)
  assert.equal(invoiceFields.includes('warrantyTerms'), false)
  assert.equal(invoiceFields.includes('invoiceStatus'), true)
})

test('store credit is described as redemption and reversal requires a preserved correction reason', () => {
  const credit = formFixture('FinancialEntryForm', { order, editor: { kind: 'case_entry', caseRecord: { ...caseRecord, kind: 'store_credit' }, entryKind: 'settlement' } })
  assert.match(text(credit.render()), /store credit redemption/)
  assert.match(text(credit.render()), /available credit \$75.00/)
  const entry = { id: '50000000-0000-4000-8000-000000000001', category: 'cost_price', amount: '100.00', reference: 'ORIGINAL-REF', orderId: order.id }
  const reversal = formFixture('FinancialEntryForm', { order, editor: { kind: 'reverse', entry } })
  reversal.change('reference', 'CORRECTION-REF'); reversal.change('note', 'bad'); reversal.submit()
  assert.equal(reversal.reviews.length, 0)
  reversal.change('note', 'Original amount was entered twice'); reversal.submit()
  assert.equal(reversal.reviews[0].payload.action, 'reverse_entry')
  assert.equal(reversal.reviews[0].payload.entryId, entry.id)
  assert.equal(reversal.reviews[0].payload.expectedVersion, order.version)
  assert.equal('amount' in reversal.reviews[0].payload, false)
})

function indexFixture(handler, initialFilters = filters.DEFAULT_DESK_FILTERS, mode = 'admin') {
  const slots = [], effects = [], requests = [], timers = new Map()
  let cursor = 0, timer = 0, visible = 'visible'
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }] },
    useRef(initial) { const index = cursor++; slots[index] ??= { current: initial }; return slots[index] },
    useCallback(callback, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) slots[index] = { deps, callback }; return slots[index].callback },
    useEffect(callback, deps) { const index = cursor++; if (!same(slots[index]?.deps, deps)) { const old = slots[index]?.cleanup; slots[index] = { deps }; effects.push(() => { old?.(); slots[index].cleanup = callback() }) } },
  }
  const api = async url => {
    requests.push(url)
    const params = new URL(url, 'https://example.test').searchParams
    const value = await handler?.(params, requests.length)
    if (value !== undefined) return value
    return { available: true, view: params.get('view'), items: params.get('view') === 'orders' ? [order] : params.get('view') === 'suppliers' ? [supplier] : params.get('view') === 'purchase_orders' ? [po] : [caseRecord], pagination: { page: Number(params.get('page') || 1), pageSize: 25, total: 26, hasMore: true }, summary: { orders: 2, purchaseOrders: 1, openCases: 1, dncSuppliers: 0 }, actor: formContext.actor, permissions: allPermissions, staff, checkedAt: timestamp, report: null, scope: 'Current permitted records', financialsByOrderId: {} }
  }
  const module = compile('components/order-operations/order-desk.tsx', {
    ...jsxModules, react,
    'lucide-react': Object.fromEntries(['ClipboardList', 'LayoutGrid', 'Plus', 'RefreshCw', 'Search', 'Settings2', 'Users'].map(name => [name, name])),
    '@/components/admin/assistant-panel': { AssistantPanel: 'AssistantPanel' }, '@/lib/order-operations-policy': policy,
    './columns': columns, './filters': filters, './forms': { SupplierForm: 'SupplierForm' },
    './reviewed-operation': { useReviewedOperation: () => ({ prepare() {}, dialog: null, pending: false, receiptView: null }) },
    './shared': { ...shared, DataTable: 'DataTable', Notice: 'Notice', Loading: 'Loading', DetailFields: 'DetailFields', StatusBadge: 'StatusBadge', operationsRequest: api },
  }, { document: { get visibilityState() { return visible }, addEventListener() {}, removeEventListener() {} }, setInterval(callback, delay) { assert.equal(delay, 15000); timers.set(++timer, callback); return timer }, clearInterval(id) { timers.delete(id) } })
  const render = () => { cursor = 0; return module.OrderDesk({ mode, staffRole: mode === 'staff' ? 'finance_team' : undefined, initialFilters }) }
  const flush = async () => { for (const effect of effects.splice(0)) effect(); await new Promise(resolve => setImmediate(resolve)) }
  return {
    render, requests, timers, module,
    async load() { render(); await flush(); render(); await flush() },
    async click(label) { const button = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(button, label); assert.equal(Boolean(button.props.disabled), false); button.props.onClick(); await flush(); render(); await flush() },
    async poll() { for (const callback of [...timers.values()]) callback(); await flush() },
    setVisible(value) { visible = value },
  }
}

test('desk tabs send server filters and each displayed row opens its exact internal order', async () => {
  const initial = { tab: 'orders', q: 'TEST-ORDER', status: '', month: '2026-11', ownerId: 'finance-1', page: 1 }
  const ui = indexFixture(undefined, initial, 'staff'); await ui.load()
  const table = nodes(ui.render(), 'DataTable')[0]
  assert.equal(table.props.rowHref(order), '/staff/operations/order-1')
  assert.ok(table.props.columns.length >= 40)
  const initialQuery = new URL(ui.requests[0], 'https://example.test').searchParams
  assert.equal(initialQuery.get('month'), '2026-11'); assert.equal(initialQuery.get('ownerId'), 'finance-1')
  await ui.click('Customer refunds')
  const caseQuery = new URL(ui.requests.at(-1), 'https://example.test').searchParams
  assert.equal(caseQuery.get('view'), 'cases'); assert.equal(caseQuery.get('caseType'), 'customer_refund'); assert.equal(caseQuery.get('q'), 'TEST-ORDER')
  assert.equal(nodes(ui.render(), 'DataTable')[0].props.rowHref(caseRecord), '/staff/operations/order-1#cases')
  await ui.click('Next')
  assert.equal(new URL(ui.requests.at(-1), 'https://example.test').searchParams.get('page'), '2')
})

test('the 15-second assignment refresh runs only while visible and pauses during a supplier edit', async () => {
  const ui = indexFixture(undefined, { ...filters.DEFAULT_DESK_FILTERS, tab: 'dnc', status: 'dnc' }); await ui.load()
  assert.equal(ui.timers.size, 1)
  const before = ui.requests.length
  ui.setVisible('hidden'); await ui.poll(); assert.equal(ui.requests.length, before)
  ui.setVisible('visible'); await ui.poll(); assert.equal(ui.requests.length, before + 1)
  await ui.click('Add supplier / yard')
  assert.equal(nodes(ui.render(), 'SupplierForm').length, 1)
  assert.equal(ui.timers.size, 0)
})

test('unavailable storage preserves an explicitly stale read-only snapshot, while revoked access clears it', async () => {
  let failure = null
  const ui = indexFixture(async () => { if (failure) throw failure }); await ui.load()
  failure = new shared.OperationsRequestError('Operations storage unavailable', 503)
  await ui.click('Refresh')
  assert.match(text(ui.render()), /last verified snapshot/)
  assert.equal(nodes(ui.render(), 'DataTable')[0].props.rows.length, 1)
  assert.equal(nodes(ui.render(), 'DataTable')[0].props.disabled, true)
  failure = new shared.OperationsRequestError('Your current assignment does not permit this view', 403)
  await ui.click('Refresh')
  assert.equal(nodes(ui.render(), 'DataTable').length, 0)
  assert.doesNotMatch(text(ui.render()), /TEST-ORDER-1/)
})

test('new portal pages check authentication before rendering and preserve exact all-access redirects', async () => {
  const navigation = { redirect(path) { throw new Error(`redirect:${path}`) }, notFound() { throw new Error('notFound') } }
  const adminModules = { ...jsxModules, 'next/navigation': navigation, '@/lib/admin-auth': { getAdminSession: async () => null }, '@/components/order-operations/order-desk': { OrderDesk: 'OrderDesk' }, '@/components/order-operations/order-record': { OrderOperationsRecord: 'OrderRecord' }, '@/components/order-operations/filters': filters }
  for (const path of ['app/admin/order-operations/page.tsx', 'app/admin/order-operations/[orderId]/page.tsx']) {
    const page = compile(path, adminModules)
    await assert.rejects(page.default({ params: Promise.resolve({ orderId: 'order-1' }), searchParams: Promise.resolve({}) }), /redirect:\/admin\/login/)
  }
  const staffModules = { ...adminModules, '@/lib/staff-auth': { getStaffSession: async () => ({ id: 'finance-1', role: 'finance_team', accessLevel: 'all' }), staffHome: () => '/staff/developer' } }
  const recordPage = compile('app/staff/operations/[orderId]/page.tsx', staffModules)
  await assert.rejects(recordPage.default({ params: Promise.resolve({ orderId: 'order-1' }) }), /redirect:\/admin\/order-operations\/order-1/)
  staffModules['@/lib/staff-auth'].getStaffSession = async () => ({ id: 'dev-1', role: 'developer_team', accessLevel: 'limited' })
  const developerPage = compile('app/staff/operations/page.tsx', staffModules)
  await assert.rejects(developerPage.default({ searchParams: Promise.resolve({}) }), /redirect:\/staff\/developer/)
})
