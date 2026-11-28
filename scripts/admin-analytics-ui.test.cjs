const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const test = require('node:test')
const ts = require('typescript')
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

function load(file, dependencies = {}, globals = {}) {
  const module = { exports: {} }
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: file, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText
  const resolve = name => name in dependencies ? dependencies[name] : name === '@/lib/admin-analytics-policy' ? policy : name === '@/components/admin/analytics-data' ? helpers : require(name)
  new Function('require', 'module', 'exports', ...Object.keys(globals), code)(resolve, module, module.exports, ...Object.values(globals))
  return module.exports
}
const policy = load('lib/admin-analytics-policy.ts')
const helpers = load('components/admin/analytics-data.ts')
const Link = ({ children, href, scroll, prefetch, ...props }) => React.createElement('a', { href, ...props }, children)
const TIME = '2026-11-28T15:00:00.000Z'
const section = data => ({ status: 'available', data, notes: [], sources: ['Recorded test fixture only'] })
const unavailable = () => ({ status: 'unavailable', data: null, notes: ['Source unavailable.'], sources: [] })
function forecast(estimate, overrides = {}) {
  return {
    status: 'estimated', method: 'trailing_8_week_mean', horizon: { from: '2026-11-28', to: '2026-12-25', days: 28 },
    training: { from: '2026-10-03', to: '2026-11-27', days: 56, recordCount: 56, activeDays: 56 },
    estimate, backtest: { status: 'not_supported', folds: 0, mae: null, note: 'Historical status changes are not stored; no validated accuracy claim is available.' }, reasons: [], ...overrides,
  }
}
function report() {
  const daily = Array.from({ length: 90 }, (_, index) => ({ day: new Date(Date.UTC(2026, 7, 30 + index)).toISOString().slice(0, 10), orders: 1, paidOrders: 1, paidOrderValue: '100.00', quotes: 2 }))
  return {
    checkedAt: TIME, timeZone: 'America/Chicago', currency: 'USD', sourceUrl: '/admin/analytics', status: 'available',
    window: { from: '2026-08-30', to: '2026-11-27', days: 90, completedDaysOnly: true },
    scope: { mode: 'operational', label: 'Excludes confirmed test; includes unreviewed', classificationAvailable: true, orders: { included: 90, explicitProduction: 80, unreviewed: 10, excludedTest: 1 }, quotes: { included: 180, explicitProduction: 160, unreviewed: 20, excludedTest: 2 } },
    summary: section({ orders: 90, paidOrders: 90, paidOrderValue: '9000.00', quotes: 180, quoteWins: 30, quoteLosses: 30, openQuotes: 120, awaitingPaymentOrders: 0, averagePaidOrderValue: '100.00' }),
    revenue: section({ daily, forecast: forecast('2800.00'), populationStatuses: ['paid', 'shipped', 'delivered'], basis: 'Current recorded order statuses by creation date, not settled cash.' }),
    demand: section({ measure: 'quote_requests', groups: [{ key: 'ford-engine', make: 'Ford', partType: 'Engine', windowRequests: 180, last28Requests: 56, previous28Requests: 56, changePercent: 0, forecast: forecast(56), sourceUrl: '/admin/quotes?q=Ford' }], totalGroups: 1, limit: 10 }),
    risk: section({ method: 'operational_followup_rules_v1', churnProbability: null, items: [{ id: 'quote-77', kind: 'stale_quote', priority: 'medium', reference: 'Quote #77', recordType: 'quote', sourceUrl: '/admin/quotes?recordId=77', status: 'new', observedAt: TIME, reason: 'The recorded quote has not progressed beyond new.', ageDays: 3, dueAt: null, suggestedAction: 'Review the assigned lead and prepare a factual follow-up.' }], totalMatched: 1, limit: 20 }),
    upsell: section({ method: 'observed_customer_requests_v1', items: [{ id: 'quote-78', kind: 'repeat_customer_open_request', reference: 'Quote #78', sourceUrl: '/admin/quotes?recordId=78', part: 'Recorded transmission enquiry', priorPaidOrders: 2, lastPaidOrderAt: TIME, reason: 'An open request matches a prior buyer by exact normalized email.', suggestedAction: 'Verify fitment and stock before preparing a quote.' }], totalMatched: 1, limit: 20 }),
    quality: [],
  }
}

function analyticsMarkup(data, options = {}) {
  const state = { report: data, loading: false, error: null, refresh: async () => {}, ...options }
  const dependencies = {
    'next/link': { default: Link }, '@/components/admin/analytics-report-state': { useAnalyticsReport: () => state },
    '@/components/admin/assistant-panel': { AssistantPanel: props => React.createElement('div', { 'data-assistant-scope': props.initialWorkspace, 'data-context': props.contextPrompt }, 'Assistant available on explicit request') },
  }
  const file = options.strip ? 'components/admin/analytics-insights.tsx' : 'components/admin/analytics-client.tsx'
  const component = load(file, dependencies)
  return renderToStaticMarkup(options.strip ? component.AnalyticsInsights() : component.AnalyticsClient({ days: options.days || 90 }))
}

test('analytics fetch accepts only a checked report for the exact requested window and keeps authentication/no-store', async () => {
  const requests = []
  const received = await helpers.readAnalyticsReport(90, undefined, async (url, init) => { requests.push({ url, ...init }); return new Response(JSON.stringify(report())) })
  assert.equal(received.window.days, 90)
  assert.equal(requests[0].url, '/api/admin/analytics?days=90')
  assert.equal(requests[0].credentials, 'include'); assert.equal(requests[0].cache, 'no-store')
  await assert.rejects(helpers.readAnalyticsReport(180, undefined, async () => new Response(JSON.stringify(report()))), /could not be verified for this time window/)
  await assert.rejects(helpers.readAnalyticsReport(42, undefined, async () => assert.fail('Unsupported request sent')), /supported analysis window/)
  for (const status of [401, 403]) await assert.rejects(helpers.readAnalyticsReport(90, undefined, async () => new Response('{}', { status })), error => error.status === status && /Administrator access/.test(error.message))
  await assert.rejects(helpers.readAnalyticsReport(90, undefined, async () => new Response('{broken')), /could not be verified/)
})

test('exact source cents and internal evidence paths remain accurate and safe', () => {
  assert.equal(helpers.analyticsMoney('9007199254740993123.45'), '$9,007,199,254,740,993,123.45')
  assert.equal(helpers.analyticsMoney('0.00'), '$0.00')
  assert.equal(helpers.analyticsMoney(null), 'Unavailable')
  assert.equal(helpers.analyticsMoney('NaN'), 'Unavailable')
  assert.equal(helpers.analyticsEvidencePath('/admin/orders?recordId=source-1#history'), '/admin/orders?recordId=source-1#history')
  for (const url of ['javascript:alert(1)', '//outside.example/admin', '/admin/\\outside.example', '/admin/../../outside', '/admin/orders\n']) assert.equal(helpers.analyticsEvidencePath(url), null)
  assert.equal(helpers.analyticsDays('365'), 365)
  assert.equal(helpers.analyticsDays(['180', '365']), 90)
})

test('full analytics displays all five evidence areas, methods, exact record links, and operational population', () => {
  assert.equal(policy.isAnalyticsReport(report()), true)
  const html = analyticsMarkup(report())
  for (const title of ['Business summary', 'Revenue outlook', 'Demand forecasts', 'Customer-risk signals', 'Upsell opportunities']) assert.match(html, new RegExp(title))
  assert.match(html, /\$9,000\.00/); assert.match(html, /\$2,800\.00/)
  assert.match(html, /Trailing eight-week mean/)
  assert.match(html, /Excludes confirmed test; includes unreviewed/)
  assert.match(html, /80 confirmed production · 10 unreviewed · 1 confirmed tests excluded/)
  assert.match(html, /not customer churn probabilities/)
  assert.match(html, /href="\/admin\/quotes\?recordId=77"/)
  assert.match(html, /href="\/admin\/quotes\?recordId=78"/)
  assert.match(html, /data-assistant-scope="reports"/)
  assert.match(html, /last 90 completed Chicago business days/)
  assert.doesNotMatch(html, /target="_blank"|<iframe/)
})

test('insufficient history retains observed facts but never displays an invented forecast or confidence', () => {
  const sample = report()
  sample.revenue.status = 'insufficient'
  sample.revenue.data.forecast = forecast(null, { status: 'insufficient', reasons: ['The observed history does not meet the eligibility threshold.'] })
  sample.demand.data.groups[0].forecast = forecast(null, { status: 'insufficient', reasons: ['Too few request observations.'] })
  const html = analyticsMarkup(sample)
  assert.match(html, /Insufficient history/)
  assert.match(html, /eligibility threshold/)
  assert.match(html, /\$9,000\.00/)
  assert.doesNotMatch(html, /\$2,800\.00|95% confidence|will generate/)
})

test('missing classifications or source sections stay unavailable instead of falling back to zero metrics', () => {
  const sample = report()
  sample.status = 'unavailable'
  sample.scope = { ...sample.scope, classificationAvailable: false, orders: null, quotes: null }
  for (const key of ['summary', 'revenue', 'demand', 'risk', 'upsell']) sample[key] = unavailable()
  sample.quality = [{ code: 'CLASSIFICATION_UNAVAILABLE', section: 'Population', message: 'Record classification cannot be read.' }]
  for (const strip of [false, true]) {
    const html = analyticsMarkup(sample, { strip })
    assert.match(html, /Unavailable|unavailable/)
    assert.doesNotMatch(html, /\$0\.00|>0<|No matching requests|No signals matched/)
  }
  assert.match(analyticsMarkup(sample), /Record classification is unavailable/)
})

test('genuine recorded empty results remain distinguishable from unavailable sources', () => {
  const sample = report()
  sample.summary.data = { orders: 0, paidOrders: 0, paidOrderValue: '0.00', quotes: 0, quoteWins: 0, quoteLosses: 0, openQuotes: 0, awaitingPaymentOrders: 0, averagePaidOrderValue: null }
  sample.demand.data.groups = []; sample.demand.data.totalGroups = 0
  sample.risk.data.items = []; sample.risk.data.totalMatched = 0
  sample.upsell.data.items = []; sample.upsell.data.totalMatched = 0
  const html = analyticsMarkup(sample)
  assert.match(html, /\$0\.00/)
  assert.match(html, /No signals matched the available rules/)
  assert.match(html, /No repeat-buyer open requests matched/)
  assert.match(html, /No eligible quote groups were found/)
})

test('partial and stale evidence is labeled without replacing source timestamps or converting missing quote counts to zero', () => {
  const sample = report()
  sample.status = 'partial'; sample.risk.status = 'partial'; sample.revenue.data.daily[0].quotes = null
  const html = analyticsMarkup(sample, { error: new helpers.AnalyticsRequestError('Refresh interrupted.') })
  assert.match(html, /Partial evidence/)
  assert.match(html, /last verified snapshot remains below and may be stale/)
  assert.match(html, /Nov 28, 2026/)
  assert.match(html, /aria-label="Review quote requests on 2026-08-30"[^>]*>Unavailable<\/summary>/)
  assert.match(html, /quote source could not be read for this report\. No zero count is inferred/)
  assert.match(analyticsMarkup(sample, { strip: true, error: new helpers.AnalyticsRequestError('Refresh interrupted.') }), /Partial source coverage/)
})

test('source text is escaped and unsafe evidence paths do not become clickable', () => {
  const sample = report()
  sample.risk.data.items[0].reason = '<script>window.invalid = true</script>'
  sample.risk.data.items[0].sourceUrl = '/admin/\\outside.example'
  const html = analyticsMarkup(sample)
  assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /<script>|href="\/admin\/\\/)
  assert.match(html, /Evidence link unavailable/)
})

function expandedTree(node) {
  if (Array.isArray(node)) return node.map(expandedTree)
  if (!node || typeof node !== 'object') return node
  if (typeof node.type === 'function') return expandedTree(node.type(node.props))
  return { ...node, props: { ...node.props, children: expandedTree(node.props?.children) } }
}
function treeNodes(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => treeNodes(node, type))
  if (!tree || typeof tree !== 'object') return []
  return [...(tree.type === type ? [tree] : []), ...treeNodes(tree.props?.children, type)]
}
function treeText(tree) {
  if (Array.isArray(tree)) return tree.map(treeText).join(' ')
  if (tree == null || typeof tree === 'boolean') return ''
  return typeof tree === 'object' ? treeText(tree.props?.children) : String(tree)
}
function evidenceTree(data) {
  const module = load('components/admin/analytics-client.tsx', {
    'next/link': { default: Link },
    '@/components/admin/analytics-report-state': { useAnalyticsReport: () => ({ report: data, loading: false, error: null, refresh: async () => assert.fail('Opening evidence must not start any request') }) },
    '@/components/admin/assistant-panel': { AssistantPanel: () => null },
  })
  return expandedTree(module.AnalyticsClient({ days: data.window.days }))
}

test('every daily, demand and opportunity table value opens native keyboard evidence or an actual internal source', () => {
  const tree = evidenceTree(report()), bodies = treeNodes(tree, 'tbody')
  assert.equal(bodies.length, 3)
  const counts = [450, 7, 6]
  for (let index = 0; index < bodies.length; index++) {
    const cells = [...treeNodes(bodies[index], 'th'), ...treeNodes(bodies[index], 'td')]
    assert.equal(cells.length, counts[index])
    for (const cell of cells) {
      const evidence = treeNodes(cell, 'details').find(node => node.props['data-analytics-evidence'])
      if (evidence) {
        const trigger = treeNodes(evidence, 'summary')[0]
        assert.match(trigger.props['aria-label'], /^Review /); assert.match(trigger.props.className, /focus-visible/)
        assert.match(treeText(evidence), /Read-only analytics evidence/)
        assert.match(treeText(evidence), /cannot be edited here/)
        assert.match(treeText(evidence), /America\/Chicago/)
        assert.equal(trigger.props.onClick, undefined, 'Native disclosure does not run a mutation or refresh')
      } else assert.ok(treeNodes(cell, 'a').some(link => helpers.analyticsEvidencePath(link.props.href)), treeText(cell))
    }
  }
  assert.equal(treeNodes(tree, 'input').length + treeNodes(tree, 'textarea').length + treeNodes(tree, 'select').length, 0)
  assert.equal(treeNodes(tree, 'a').some(link => link.props.target === '_blank'), false)
})

test('daily drilldowns retain exact recorded money, unavailable quote counts and honest broader source index links', () => {
  const sample = report(); sample.revenue.data.daily = [{ day: '2026-11-27', orders: 2, paidOrders: 1, paidOrderValue: '9007199254740993123.45', quotes: null }]
  const tree = evidenceTree(sample), body = treeNodes(tree, 'tbody')[0], proof = treeNodes(body, 'details').filter(node => node.props['data-analytics-evidence'])
  assert.equal(proof.length, 5)
  assert.match(treeText(proof[3]), /\$9,007,199,254,740,993,123\.45/)
  assert.match(treeText(proof[3]), /not profit or reconciled cash/)
  assert.match(treeText(proof[4]), /Unavailable/); assert.match(treeText(proof[4]), /No zero count is inferred/)
  assert.ok(proof.every(node => /without a day filter/.test(treeText(node))))
  assert.ok(treeNodes(body, 'a').every(link => ['/admin/orders', '/admin/quotes'].includes(link.props.href)))
  assert.match(treeText(body), /2026-11-27/)
})

test('group forecasts and repeat-buyer evidence retain exact source links and never become editable predictions', () => {
  const sample = report(); sample.demand.data.groups[0].changePercent = null
  const tree = evidenceTree(sample), bodies = treeNodes(tree, 'tbody')
  const forecastCell = treeNodes(bodies[1], 'td').find(cell => treeNodes(cell, 'details').some(node => String(node.props['data-analytics-evidence']).startsWith('28-day demand baseline')))
  assert.ok(forecastCell); assert.match(treeText(forecastCell), /56.*requests/)
  assert.match(treeText(forecastCell), /statistical baseline/); assert.match(treeText(forecastCell), /not an inventory target, guaranteed sale or model confidence score/)
  assert.match(treeText(forecastCell), /Historical status changes are not stored/)
  assert.ok(treeNodes(forecastCell, 'a').every(link => link.props.href === sample.demand.data.groups[0].sourceUrl))
  assert.match(treeText(bodies[1]), /No prior baseline/); assert.match(treeText(bodies[1]), /No percentage is inferred/)
  assert.ok(treeNodes(bodies[2], 'a').every(link => link.props.href === '/admin/quotes?recordId=78'))
  assert.match(treeText(bodies[2]), /not a settlement or delivery date/)
  assert.match(treeText(bodies[2]), /does not send a message, reserve stock or create an order/)
})

function hookHarness(handler) {
  const slots = [], effects = [], intervals = new Map(), listeners = new Map(), reads = []
  let cursor = 0, timerId = 0
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => value === b[index])
  const react = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next }] },
    useRef(initial) { const i = cursor++; slots[i] ??= { current: initial }; return slots[i] },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { deps, fn }; return slots[i].fn },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) { const previous = slots[i]; const entry = { deps, cleanup: undefined }; slots[i] = entry; effects.push(() => { previous?.cleanup?.(); entry.cleanup = fn() }) } },
  }
  const document = { visibilityState: 'visible', addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) }
  const mod = load('components/admin/analytics-report-state.ts', { react, '@/components/admin/analytics-data': { ...helpers, readAnalyticsReport: async (days, signal) => { reads.push({ days, signal }); return handler(days, signal, reads.length) } } }, {
    document, setInterval: (fn, delay) => { intervals.set(++timerId, { fn, delay }); return timerId }, clearInterval: id => intervals.delete(id),
  })
  const render = (days = 90) => { cursor = 0; return mod.useAnalyticsReport(days) }
  const flush = async () => { for (const effect of effects.splice(0)) effect(); await new Promise(resolve => setImmediate(resolve)) }
  return { render, flush, reads, intervals, listeners, document, cleanup() { for (const slot of slots) slot?.cleanup?.() } }
}

test('visible-tab refresh is read-only and does not poll hidden tabs or overlap an active request', async () => {
  const ui = hookHarness(async () => report())
  ui.render(); await ui.flush()
  assert.equal(ui.reads.length, 1)
  const timer = [...ui.intervals.values()][0]
  assert.equal(timer.delay, 60000)
  ui.document.visibilityState = 'hidden'; timer.fn(); await ui.flush()
  assert.equal(ui.reads.length, 1)
  ui.document.visibilityState = 'visible'; ui.listeners.get('visibilitychange')(); await ui.flush()
  assert.equal(ui.reads.length, 2)
  ui.cleanup()
  assert.equal(ui.intervals.size, 0); assert.equal(ui.listeners.size, 0)
})

test('refresh errors retain a clearly stale snapshot, while revoked access removes cached private analytics', async () => {
  let failure
  const ui = hookHarness(async () => { if (failure) throw failure; return report() })
  ui.render(); await ui.flush()
  assert.equal(ui.render().report.checkedAt, TIME)
  failure = new helpers.AnalyticsRequestError('Database unavailable', 503)
  await ui.render().refresh()
  assert.equal(ui.render().report.checkedAt, TIME)
  assert.equal(ui.render().error.status, 503)
  failure = new helpers.AnalyticsRequestError('Access revoked', 403)
  await ui.render().refresh()
  assert.equal(ui.render().report, null)
  assert.equal(ui.render().error.status, 403)
  ui.cleanup()
})

test('a window change aborts the older request and ignores its late response', async () => {
  let completeOld
  const ui = hookHarness(async days => days === 90 ? new Promise(resolve => { completeOld = resolve }) : { ...report(), window: { ...report().window, days } })
  ui.render(90); await ui.flush()
  ui.render(180); await ui.flush()
  assert.equal(ui.reads[0].signal.aborted, true)
  assert.equal(ui.render(180).report.window.days, 180)
  completeOld(report()); await ui.flush()
  assert.equal(ui.render(180).report.window.days, 180)
  ui.cleanup()
})

test('Intelligence navigation is grouped once and new mobile entries do not shift existing palette indices', () => {
  const sidebar = load('components/admin/admin-sidebar.tsx', { '@/components/admin/portal-logo': load('components/admin/portal-logo.tsx'), 'next/link': { default: Link }, 'next/navigation': { usePathname: () => '/admin/analytics' } })
  const html = renderToStaticMarkup(sidebar.AdminSidebar({ email: 'owner@example.test' }))
  assert.equal((html.match(/>Intelligence<\/h2>/g) || []).length, 1)
  for (const href of ['/admin/analytics', '/admin/crm', '/admin/crm-sync', '/admin/content-studio', '/admin/ai-chat', '/admin/operations-center']) assert.equal((html.match(new RegExp(`href="${href}"`, 'g')) || []).length, 1)
  assert.match(html, /href="\/admin\/analytics" aria-current="page"/)
  const nav = load('components/admin/admin-nav.tsx', { 'next/link': { default: Link }, 'next/navigation': { usePathname: () => '/admin/analytics' } })
  const previous = ['/admin/dashboard', '/admin/orders', '/admin/quotes', '/admin/customers', '/admin/chats', '/admin/operations-center', '/admin/ai-chat', '/admin/merchant', '/admin/products', '/admin/payments', '/admin/team', '/admin/settings', '/admin/activity', '/admin/crm', '/admin/communications', '/admin/fulfillment', '/admin/work-routing', '/admin/marketing', '/admin/knowledge', '/admin/order-operations']
  assert.deepEqual(nav.ADMIN_NAV.slice(0, 20).map(item => item.href), previous)
  assert.deepEqual(nav.ADMIN_NAV.slice(20).map(item => item.href), ['/admin/analytics', '/admin/content-studio', '/admin/crm-sync'])
})

function kpiMarkup(data) {
  let state = 0
  const mod = load('components/admin/admin-dashboard-client.tsx', {
    react: { ...React, useState: () => [state++ === 0 ? data : state === 2 ? null : false, () => {}], useCallback: fn => fn, useEffect: () => {} },
    'next/link': { default: Link }, 'next/navigation': { useRouter: () => ({ push() {} }) }, '@/components/admin/status-badge': { StatusBadge: ({ status }) => React.createElement('span', {}, status) },
  })
  return renderToStaticMarkup(mod.AdminDashboardClient())
}
function kpis(errors = []) {
  const totals = { orders: 1, paidOrders: 1, revenue: 100, quotes: 2 }
  return {
    generatedAt: TIME, timeZone: 'America/Chicago', today: totals, yesterday: totals, last7: totals, last30: { ...totals, averageOrderValue: 100, quoteWinRate: .5 },
    lifetime: { orders: 1, revenue: 100, quotes: 2 }, awaitingPayment: { orders: 0, amount: 0 },
    actions: { newQuotes: 2, openQuotes: 2, staleNewQuotes: 0, pendingOrders: 0, stalePendingOrders: 0, reservedOrders: 0, unpaidConfirmedOrders: 0 },
    daily: [{ day: '2026-11-27', ...totals }], topMakes: [{ make: 'Ford', count: 2 }],
    recentOrders: [{ id: 'order-id-1', orderNumber: 'ORDER-1', customerName: 'Synthetic buyer', status: 'paid', amount: 100, createdAt: TIME }],
    recentQuotes: [{ id: 77, name: 'Synthetic buyer', vehicle: 'Ford', partType: 'Engine', status: 'new', createdAt: TIME }],
    errors, feed: { lastGoogleFetch: null, snapshotDay: null, eligible: null, total: null, alerts: [] },
  }
}

test('legacy dashboard source failures render Unavailable and do not masquerade as empty successful records', () => {
  const sample = kpis([{ section: 'Orders', message: 'Records unavailable' }, { section: 'Quote requests', message: 'Records unavailable' }, { section: '14-day chart', message: 'Records unavailable' }])
  sample.today.revenue = 0; sample.last30.averageOrderValue = 0; sample.lifetime.revenue = 0
  sample.recentOrders = []; sample.recentQuotes = []; sample.topMakes = []; sample.daily = []
  const html = kpiMarkup(sample)
  assert.match(html, /Affected sections show Unavailable/)
  assert.match(html, /Daily chart unavailable/)
  assert.match(html, /A successful empty result is not confirmed/)
  assert.doesNotMatch(html, /\$0\.00|No orders yet|No quote requests yet/)
})

test('successful dashboard records link to their exact IDs while independent source data remains visible', () => {
  const html = kpiMarkup(kpis())
  assert.match(html, /href="\/admin\/orders\?recordId=order-id-1"/)
  assert.match(html, /href="\/admin\/quotes\?recordId=77"/)
  assert.match(html, /\$100\.00/)
  const partial = kpiMarkup(kpis([{ section: 'Quote requests', message: 'Records unavailable' }]))
  assert.match(partial, /\$100\.00/)
  assert.match(partial, /Quote request data is unavailable/)
})
