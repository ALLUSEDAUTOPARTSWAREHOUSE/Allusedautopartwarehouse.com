const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const test = require('node:test')
const ts = require('typescript')

function load(file, dependencies = {}, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const resolve = name => name in dependencies ? dependencies[name] : name.startsWith('@/lib/') ? load(name.replace('@/', '') + '.ts') : require(name)
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(resolve, module, module.exports, ...Object.values(globals))
  return module.exports
}
const TIME = '2026-11-28T15:00:00.000Z'
const ID = index => `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`
const CONTACT = `email:${'a'.repeat(32)}`
function record() {
  return { recordType: 'quote', recordId: '77', label: 'Quote #77', sourceUrl: '/admin/quotes?recordId=77', name: 'Fixture buyer', email: 'fixture@example.test', phone: null, status: 'new', updatedAt: TIME, contactKey: null, baseContactKey: CONTACT, relatedOrderId: null, matchStatus: 'ambiguous', proposedStatus: 'ambiguous', reasonCodes: ['shared_phone_requires_review'], candidates: [{ contactKey: CONTACT, label: 'Fixture contact', email: 'fixture@example.test', phone: null, sourceCount: 2, orderCount: 1, reason: 'exact_email', sourceUrl: '/admin/crm' }], candidatesTruncated: false, sourceFingerprint: 'b'.repeat(32), version: 2, reviewed: false, classification: 'unreviewed', classificationVersion: 3, classificationReason: '', excludedByParentTest: false }
}
function snapshot(url = '/api/admin/crm/sync') {
  const query = new URL(url, 'https://portal.test').searchParams
  return { available: true, checkedAt: TIME, view: query.get('view') || 'records', scope: query.get('scope') || 'operational', records: [record()], runs: [], events: [], followups: [], pagination: { page: Number(query.get('page') || 1), pageSize: 25, total: 1, hasMore: false }, summary: { sourceRecords: 1, pending: 1, linked: 0, ambiguous: 1, stale: 0, confirmedTest: 0, confirmedProduction: 0, unreviewed: 1, overdueTasks: 0, overdueCases: 0 }, lastRun: null, sourceUrl: '/admin/crm', note: 'Synthetic source evidence for component tests only.', vinAvailable: false, backgroundSync: { enabled: false, maxBatchSize: 100, schedule: 'daily' } }
}
function receipt(input, overrides = {}) {
  return { success: true, requestId: input.requestId, action: input.action, duplicate: false, recordType: input.action === 'sync' ? null : input.recordType, recordId: input.action === 'sync' ? null : input.recordId, version: input.action === 'sync' ? null : input.expectedVersion + 1, run: input.action === 'sync' ? { id: ID(900), requestId: input.requestId, actorName: 'Fixture administrator', processed: 1, linked: 0, ambiguous: 1, standalone: 0, remaining: 0, createdAt: TIME } : null, message: 'Reviewed action recorded; source record unchanged.', sourceUrl: '/admin/crm', ...overrides }
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
function nodes(value) { if (Array.isArray(value)) return value.flatMap(nodes); if (!value || typeof value !== 'object') return []; return [value, ...nodes(value.props?.children)] }
function words(value) { if (Array.isArray(value)) return value.map(words).join(' '); if (value == null || typeof value === 'boolean') return ''; return typeof value === 'object' ? words(value.props?.children) : String(value) }
const normalized = value => words(value).replace(/\s+/g, ' ').trim()
function expand(value) { if (Array.isArray(value)) return value.map(expand); if (!value || typeof value !== 'object') return value; if (typeof value.type === 'function') return expand(value.type(value.props)); return { ...value, props: { ...value.props, children: expand(value.props?.children) } } }
function harness(handler = request => json(request.method === 'POST' ? receipt(request.body) : snapshot(request.url))) {
  const slots = [], effects = [], requests = []
  let cursor = 0, requestId = 0, tree
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, fn }; return slots[i].fn },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { const old = slots[i], next = { deps }; slots[i] = next; effects.push(() => { old?.cleanup?.(); next.cleanup = fn() }) } },
  }
  const jsx = (type, props, key) => ({ type, props, key })
  const component = load('components/admin/crm-sync-client.tsx', { react, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' }, 'next/link': { default: 'a' }, 'lucide-react': new Proxy({}, { get: (_, name) => `icon-${String(name)}` }), '@/components/admin/assistant-panel': { AssistantPanel: 'assistant' }, '@/components/order-operations/shared': load('components/order-operations/shared.tsx', { 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' }, 'next/link': { default: 'a' }, 'lucide-react': new Proxy({}, { get: (_, name) => `icon-${String(name)}` }) }) }, {
    crypto: { randomUUID: () => ID(++requestId) }, fetch: async (url, init = {}) => { const request = { url, ...init, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : undefined }; requests.push(request); return handler(request, requests) },
  })
  function render() { cursor = 0; tree = expand(component.CrmSyncClient()); return tree }
  async function settle() { for (let i = 0; i < 3; i++) { render(); for (const effect of effects.splice(0)) effect(); await new Promise(resolve => setImmediate(resolve)) } return render() }
  const button = name => { const found = nodes(render()).find(node => node.type === 'button' && normalized(node) === name); assert.ok(found, `Missing button: ${name}`); return found }
  const control = name => { const label = nodes(render()).find(node => node.type === 'label' && normalized(node).startsWith(name)); assert.ok(label, `Missing field: ${name}`); return nodes(label).find(node => ['input', 'select', 'textarea'].includes(node.type)) }
  return { requests, render, settle, button, control, text: () => normalized(render()), nodes: () => nodes(render()), async click(name) { const item = button(name); assert.ok(!item.props.disabled, `${name} is disabled`); item.props.onClick?.(); return settle() }, async change(name, value) { control(name).props.onChange({ target: { value } }); return settle() } }
}

test('CRM reads, filters, reviews, and evidence links never mutate records', async () => {
  const ui = harness(); await ui.settle()
  assert.match(ui.text(), /1 Source|Source records 1/)
  assert.match(ui.text(), /Daily background sync: off/)
  await ui.click('Review')
  assert.match(ui.text(), /shared phone requires review/)
  for (const scope of ['test', 'unreviewed', 'all', 'operational']) await ui.change('Data scope', scope)
  for (const tab of ['followups', 'runs', 'events', 'records']) await ui.click(tab === 'followups' ? 'Follow-up & SLA' : tab)
  assert.ok(ui.requests.length > 5)
  await ui.click('Review')
  assert.ok(ui.requests.every(request => request.method === 'GET' && request.cache === 'no-store'))
  assert.ok(ui.nodes().filter(node => node.type === 'a').every(node => node.props.href.startsWith('/admin/')))
  assert.ok(ui.nodes().some(node => node.type === 'a' && node.props.href === '/admin/quotes?recordId=77'))
})

test('unavailable, malformed, or mismatched views never become an empty or zero CRM report', async () => {
  for (const transform of [() => json({ error: 'Classification storage unavailable.' }, 503), url => json({ ...snapshot(url), summary: {} }), url => json({ ...snapshot(url), scope: 'test' }), url => json({ ...snapshot(url), records: [{ ...record(), sourceUrl: '/admin/../../outside' }] })]) {
    const ui = harness(request => transform(request.url)); await ui.settle()
    assert.match(ui.text(), /Unavailable/)
    assert.doesNotMatch(ui.text(), /Source records 0|No records match this verified view/)
    assert.ok(ui.button('Sync next 100').props.disabled)
    assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0)
  }
})

test('classification requires an explicit reason and sends the exact reviewed record version', async () => {
  const ui = harness(); await ui.settle()
  for (const [action, isTest] of [['Mark Test', true], ['Mark Production', false], ['Clear classification', null]]) {
    await ui.click('Review')
    assert.ok(ui.button(action).props.disabled)
    await ui.change('Reason for this decision', 'Verified synthetic fixture against the source record')
    await ui.click(action)
    const sent = ui.requests.filter(request => request.method === 'POST').at(-1).body
    assert.equal(sent.action, 'classify'); assert.equal(sent.isTest, isTest)
    assert.equal(sent.recordType, 'quote'); assert.equal(sent.recordId, '77'); assert.equal(sent.expectedVersion, 3)
    assert.match(sent.reason, /Verified synthetic/)
    assert.match(ui.text(), /source record unchanged/)
  }
})

test('matching stores an explicit association, reason, and current source fingerprint independently of classification', async () => {
  const ui = harness(); await ui.settle(); await ui.click('Review')
  assert.ok(ui.button('Save reviewed association').props.disabled)
  await ui.change('Contact association', CONTACT)
  await ui.change('Exact related order ID', 'order-exact-1')
  await ui.change('Reason for this decision', 'Verified the exact invoice and contact source')
  await ui.click('Save reviewed association')
  const sent = ui.requests.find(request => request.method === 'POST').body
  assert.equal(sent.action, 'resolve'); assert.equal(sent.contactKey, CONTACT); assert.equal(sent.orderId, 'order-exact-1')
  assert.equal(sent.sourceFingerprint, record().sourceFingerprint); assert.equal(sent.expectedVersion, 2)
  assert.equal('isTest' in sent, false)
})

test('uncertain classification retains identical ID and payload, disables new actions, and safely retries once', async () => {
  let attempts = 0
  const ui = harness(request => {
    if (request.method === 'GET') return json(snapshot(request.url))
    if (++attempts === 1) throw new Error('Response lost after save')
    return json(receipt(request.body, { duplicate: true }))
  })
  await ui.settle(); await ui.click('Review'); await ui.change('Reason for this decision', 'Checked fixture evidence')
  const staleSync = ui.button('Sync next 100').props.onClick
  await ui.click('Mark Test')
  assert.ok(ui.button('Mark Production').props.disabled); assert.ok(ui.button('Sync next 100').props.disabled)
  staleSync(); await ui.settle()
  assert.equal(attempts, 1)
  await ui.click('Retry exact request')
  const writes = ui.requests.filter(request => request.method === 'POST')
  assert.equal(writes.length, 2); assert.deepEqual(writes[0].body, writes[1].body)
  assert.doesNotMatch(ui.text(), /Retry exact request/)
})

test('wrong-record, unchanged-version, and underspecified success responses never acknowledge a CRM action', async () => {
  for (const invalid of [input => ({ success: true, requestId: input.requestId, action: input.action }), input => receipt(input, { recordId: 'different-record' }), input => receipt(input, { version: input.expectedVersion })]) {
    const ui = harness(request => json(request.method === 'GET' ? snapshot(request.url) : invalid(request.body)))
    await ui.settle(); await ui.click('Review'); await ui.change('Reason for this decision', 'Checked source evidence'); await ui.click('Mark Test')
    assert.match(ui.text(), /exact action and source/)
    assert.ok(ui.button('Retry exact request'))
    assert.ok(ui.button('Mark Production').props.disabled)
    assert.doesNotMatch(ui.text(), /Reviewed action recorded/)
  }
})

test('explicit sync waits for its own complete batch receipt and does not auto-run on initial reads', async () => {
  const ui = harness(); await ui.settle()
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0)
  await ui.click('Sync next 100')
  const writes = ui.requests.filter(request => request.method === 'POST')
  assert.equal(writes.length, 1); assert.deepEqual(writes[0].body, { action: 'sync', requestId: ID(1), limit: 100 })
  assert.match(ui.text(), /Reviewed action recorded/)
  assert.ok(ui.requests.at(-1).method === 'GET')
})

test('a definite conflict releases the request without showing a false saved confirmation', async () => {
  const ui = harness(request => request.method === 'GET' ? json(snapshot(request.url)) : json({ error: 'Source version changed. Refresh and review.' }, 409))
  await ui.settle(); await ui.click('Review'); await ui.change('Reason for this decision', 'Verified contact evidence'); await ui.click('Mark Test')
  assert.match(ui.text(), /Source version changed/); assert.doesNotMatch(ui.text(), /Retry exact request|Reviewed action recorded/)
  assert.ok(!ui.button('Refresh').props.disabled)
})

test('each CRM matching cell opens the exact source review without changing identity, association or classification', async () => {
  const ui = harness(); await ui.settle()
  for (let index = 0; index < 5; index++) {
    const cell = ui.nodes().filter(node => node.type === 'td')[index]
    const controls = nodes(cell).filter(node => node.type === 'button' || node.type === 'a')
    assert.equal(controls.length, 1, 'Each cell has one accessible control without nested controls')
    controls[0].props.onClick(); await ui.settle()
    assert.match(ui.text(), /Source record ID · read only 77/)
    assert.match(ui.text(), /Source identity, status and saved versions are read only/)
    assert.ok(ui.nodes().some(node => node.type === 'a' && node.props.href === '/admin/quotes?recordId=77'))
    assert.ok(ui.button('Save reviewed association').props.disabled)
    await ui.click('Close')
  }
  assert.ok(ui.requests.every(request => request.method === 'GET'))
  assert.equal(ui.requests.length, 1, 'Read-only cell inspection uses the already verified snapshot')
})

test('follow-up, sync batch and audit columns expose exact immutable evidence with working tab semantics', async () => {
  const batch = { id: ID(500), requestId: ID(501), actorName: 'Recorded operator', processed: 3, linked: 1, ambiguous: 1, standalone: 1, remaining: 2, createdAt: TIME }
  const event = { id: ID(502), requestId: ID(501), action: 'sync_completed', recordType: null, recordId: null, actorName: 'Recorded operator', detail: { processed: 3, evidence: 'Preserved audit' }, createdAt: TIME }
  const followup = { id: ID(503), kind: 'task', label: 'Exact assigned task', status: 'open', ownerId: 'support-1', ownerName: 'Fixture support', dueAt: TIME, overdue: true, sourceUrl: '/admin/orders?recordId=order-1', sourceType: 'order', sourceId: 'order-1', classification: 'production' }
  const ui = harness(request => json({ ...snapshot(request.url), runs: [batch], events: [event], followups: [followup] })); await ui.settle()
  for (const [view, tabName, id] of [['followups', 'Follow-up & SLA', followup.id], ['runs', 'runs', batch.id], ['events', 'events', event.id]]) {
    await ui.click(tabName)
    assert.equal(ui.nodes().find(node => node.props?.role === 'tab' && node.props['aria-selected']).props.id, `sync-tab-${view}`)
    assert.equal(ui.nodes().find(node => node.props?.role === 'tabpanel').props['aria-labelledby'], `sync-tab-${view}`)
    for (let index = 0; index < 5; index++) {
      const cell = ui.nodes().filter(node => node.type === 'td')[index]
      const control = nodes(cell).find(node => node.type === 'button')
      assert.ok(control, `${view} column ${index}`)
      assert.match(control.props['aria-label'], /Read only/)
      control.props.onClick(); await ui.settle()
      assert.ok(ui.text().includes(id))
      assert.match(ui.text(), /Read only. Identifiers, recorded times, batch counts and audit evidence/)
      assert.equal(ui.nodes().some(node => node.type === 'button' && normalized(node) === 'Mark Test'), false)
      await ui.click('Close evidence')
    }
  }
  assert.ok(ui.requests.every(request => request.method === 'GET'))
})
