const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const test = require('node:test')
const ts = require('typescript')
const jsx = (type, props) => ({ type, props: props || {} })
function nodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...nodes(typeof tree.type === 'function' ? tree.type(tree.props) : null, type), ...nodes(tree.props?.children, type)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ').replace(/\s+/g, ' ')
  if (tree == null || typeof tree === 'boolean') return ''
  if (typeof tree !== 'object') return String(tree)
  return typeof tree.type === 'function' ? text(tree.type(tree.props)) : text(tree.props?.children)
}
function compile(path, modules, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(__dirname, '..', path), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(name => { if (!(name in modules)) throw new Error(`Unexpected import ${name}`); return modules[name] }, module, module.exports, ...Object.values(globals))
  return module.exports
}
const proposal = {
  id: '00000000-0000-4000-8000-000000000100', status: 'pending', previousAmount: '10.00', requestedAmount: '20.00', createdAt: '2026-11-28T12:00:00Z', expiresAt: '2099-12-31T12:00:00Z', actorEmail: 'admin@example.test', canApprove: true, result: null, reconcileAfter: null,
  target: { platform: 'google_ads', accountId: '1234567890', targetId: '123', name: 'Parts campaign budget', currency: 'USD', amountMicros: '10000000', timeZone: 'America/New_York', shared: true, affectedCount: 3, state: 'ENABLED', resourceName: 'customers/1234567890/campaignBudgets/123' },
}
function overview(overrides = {}) { return {
  checkedAt: '2026-11-28T12:00:00Z', range: { from: '2026-11-01', to: '2026-11-28' }, page: 1, pageSize: 50, totalEntries: 0,
  entries: [], totals: [{ currency: 'USD', investmentsRecorded: '100.00', manualExpenses: '25.00', syncedAdSpend: '10.00' }], spend: [], proposals: [],
  providers: [{ platform: 'google_ads', accountId: '1234567890', configured: true, credentials: [{ name: 'GOOGLE_ADS_ACCESS_TOKEN', set: true }], dashboardUrl: 'https://ads.google.com/', setupUrl: 'https://app.netlify.com/projects/test/env', autoSync: false, lastSyncAt: null, lastSyncStatus: null, lastSyncMessage: null }], limitations: ['Spend and manual expenses are kept separate.'], ...overrides,
} }
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data })
function fixture(handler, initial = overview(), compact = false) {
  const slots = [], effects = [], requests = [], intervals = []
  let cursor = 0, uuid = 0, report = initial
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { fn, deps }; return slots[i].fn },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { slots[i] = { deps }; effects.push(fn) } },
  }
  const policy = compile('lib/marketing-policy.ts', { zod: require('zod') })
  const fetch = async (url, init = {}) => {
    const request = { url, ...init, payload: init.body ? JSON.parse(init.body) : null }; requests.push(request)
    const custom = handler?.(request, value => { report = value }, report)
    if (custom !== undefined) return custom
    return response(report)
  }
  const module = compile('components/admin/marketing-client.tsx', {
    react, 'next/link': { __esModule: true, default: 'Link' }, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'lucide-react': Object.fromEntries(['ArrowUpRight', 'RefreshCw', 'ShieldCheck', 'Wallet', 'Receipt', 'Megaphone'].map(name => [name, name])), '@/lib/marketing-policy': policy,
  }, {
    fetch, crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` },
    setInterval: (callback, ms) => { intervals.push({ callback, ms }); return intervals.length }, clearInterval() {}, document: { visibilityState: 'visible' },
  })
  const render = () => { cursor = 0; return module.MarketingClient({ compact }) }
  const flush = () => new Promise(resolve => setImmediate(resolve))
  return {
    render, flush, requests, intervals,
    async load() { render(); for (const effect of effects.splice(0)) effect(); await flush() },
    change(name, value) { const node = ['input', 'select'].flatMap(type => nodes(render(), type)).find(node => node.props.name === name); assert.ok(node, `field ${name}`); node.props.onChange({ target: { value } }) },
    async submit(label) { const form = nodes(render(), 'form').find(node => node.props['aria-label'] === label); assert.ok(form, `form ${label}`); form.props.onSubmit({ preventDefault() {} }); await flush() },
    async click(label) { const element = nodes(render(), 'button').find(node => text(node).trim() === label); assert.ok(element, `button ${label}`); element.props.onClick(); await flush() },
    review() { const input = nodes(render(), 'input').find(node => node.props.type === 'checkbox'); assert.ok(input); input.props.onChange({ target: { checked: true } }) },
  }
}

test('dashboard summary shows independent currency totals and automatically refreshes only saved data', async () => {
  const ui = fixture(undefined, overview(), true); await ui.load()
  assert.match(text(ui.render()), /Recorded investment/)
  assert.match(text(ui.render()), /Manual expense entries/)
  assert.match(text(ui.render()), /Synced advertising spend/)
  assert.match(text(ui.render()), /USD 100.00/)
  assert.equal(nodes(ui.render(), 'form').length, 0)
  await ui.intervals.find(interval => interval.ms === 60000).callback(); await ui.flush()
  assert.equal(ui.requests.length, 2); assert.ok(ui.requests.every(request => request.method !== 'POST'))
})

test('an uncertain ledger request retries the identical idempotency key and exact fields', async () => {
  let writes = 0
  const ui = fixture(request => {
    if (request.method !== 'POST') return
    if (++writes === 1) throw new TypeError('response lost')
    return response({ entry: { id: 'entry-one', amount: request.payload.amount, currency: request.payload.currency }, message: 'Recorded.' })
  })
  await ui.load(); ui.change('entryAmount', '100.25'); ui.change('entryDescription', 'Owner investment')
  await ui.submit('Record investment or expense'); await ui.submit('Record investment or expense')
  const posts = ui.requests.filter(request => request.method === 'POST')
  assert.equal(posts.length, 2); assert.equal(posts[0].body, posts[1].body)
  assert.equal(posts[0].payload.action, 'record_entry')
  assert.match(text(ui.render()), /Ledger entry saved/)
})

test('budget approval requires reviewing exact saved impact and sends only the immutable proposal ID', async () => {
  const ui = fixture((request, update) => {
    if (request.method !== 'POST') return
    const completed = { ...proposal, status: 'completed', canApprove: false, result: 'Provider read-back confirmed USD 20.00.' }
    update(overview({ proposals: [completed] })); return response({ proposal: completed })
  }, overview({ proposals: [proposal] }))
  await ui.load()
  assert.match(text(ui.render()), /Affected campaign count: 3/)
  assert.match(text(ui.render()), /USD 10.00/); assert.match(text(ui.render()), /USD 20.00/)
  await ui.click('Approve this exact daily budget')
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0)
  ui.review(); await ui.click('Approve this exact daily budget')
  assert.deepEqual(ui.requests.find(request => request.method === 'POST').payload, { action: 'decide_budget', proposalId: proposal.id, decision: 'approve' })
  assert.match(text(ui.render()), /Requested budget confirmed/)
})

test('uncertain budget execution blocks another approval until an explicit saved-status refresh', async () => {
  const ui = fixture(request => { if (request.method === 'POST') throw new TypeError('approval response lost') }, overview({ proposals: [proposal] }))
  await ui.load(); ui.review(); await ui.click('Approve this exact daily budget'); await ui.click('Approve this exact daily budget')
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 1)
  assert.match(text(ui.render()), /Refresh the saved proposal status/)
  assert.doesNotMatch(text(ui.render()), /Requested budget confirmed/)
})

test('executing budget respects reconciliation cooldown and unknown status only requests a read-only reconciliation', async () => {
  const executing = { ...proposal, status: 'executing', canApprove: false, reconcileAfter: '2099-12-31T12:00:00Z' }
  const first = fixture(undefined, overview({ proposals: [executing] })); await first.load(); await first.click('Reconcile with provider · read only')
  assert.equal(first.requests.filter(request => request.method === 'POST').length, 0)
  assert.match(text(first.render()), /request may still be running/)
  const unknown = { ...proposal, status: 'unknown', canApprove: false, reconcileAfter: '2020-01-01T00:00:00Z' }
  const second = fixture(request => request.method === 'POST' ? response({ proposal: unknown, message: 'Provider value is still unconfirmed.' }) : undefined, overview({ proposals: [unknown] }))
  await second.load(); await second.click('Reconcile with provider · read only')
  assert.deepEqual(second.requests.find(request => request.method === 'POST').payload, { action: 'reconcile_budget', proposalId: proposal.id })
  assert.match(text(second.render()), /Outcome not confirmed/)
})

test('spend synchronization and daily scheduling stay separate from budget writes', async () => {
  const ui = fixture((request, update, report) => {
    if (request.method !== 'POST') return
    if (request.payload.action === 'sync_spend') return response({ platform: 'google_ads', checkedAt: report.checkedAt, daysReturned: 2, message: 'Two provider days synchronized.' })
    update({ ...report, providers: report.providers.map(provider => ({ ...provider, autoSync: true })) })
    return response({ platform: 'google_ads', enabled: true, message: 'Daily spend sync enabled.' })
  })
  await ui.load(); await ui.click('Sync spend for this range'); await ui.click('Enable daily spend sync')
  assert.deepEqual(ui.requests.filter(request => request.method === 'POST').map(request => request.payload), [
    { action: 'sync_spend', platform: 'google_ads', from: '2026-11-01', to: '2026-11-28' },
    { action: 'set_auto_sync', platform: 'google_ads', enabled: true },
  ])
  assert.match(text(ui.render()), /Disable daily spend sync/)
})

test('unavailable marketing storage cannot appear as a real zero spend report', async () => {
  const ui = fixture(() => response({ error: 'Marketing storage unavailable' }, 503)); await ui.load()
  assert.match(text(ui.render()), /No totals could be confirmed/)
  assert.doesNotMatch(text(ui.render()), /No provider spend records are saved/)
})
