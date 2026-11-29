const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { createHash, randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

function load(file, dependencies = {}) {
  const module = { exports: {} }
  const output = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', output)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/admin-analytics-policy.ts')
const math = load('lib/admin-analytics-calculations.ts')
const portal = load('lib/portal-employee.ts', { 'server-only': {}, '@/lib/admin-auth': {}, '@/lib/staff-auth': {} })
const analytics = load('lib/admin-analytics.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/portal-employee': portal, '@/lib/admin-analytics-policy': policy, '@/lib/admin-analytics-calculations': math })
const NOW = '2026-11-28T18:00:00.000Z'
const TODAY = '2026-11-28'
const owner = () => ({ id: 'admin:owner@example.test', email: 'owner@example.test', name: 'Owner', role: 'admin', source: 'owner', administrator: true, sessionVersion: 0 })
const at = day => `${day}T18:00:00.000Z`
const before = days => math.shiftAnalyticsDay(TODAY, -days)
function businessStart(day) {
  const base = new Date(`${day}T06:00:00.000Z`)
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: '2-digit', hourCycle: 'h23' }).format(base))
  return new Date(base.getTime() - hour * 3600000).toISOString()
}

function fixture() {
  const db = new DatabaseSync(':memory:')
  let actor = owner(), authCalls = 0, onSecondAuth, fail = null, queryIndex = 0, released = false
  const calls = []
  db.function('business_day', value => math.analyticsDay(new Date(value)))
  db.function('business_start', businessStart)
  db.function('elapsed_days', (now, then) => Math.floor((new Date(now) - new Date(then)) / 86400000))
  db.function('days_before', (now, days) => new Date(new Date(now).getTime() - days * 86400000).toISOString())
  db.function('md5', value => createHash('md5').update(value).digest('hex'))
  db.function('chr', value => String.fromCharCode(value))
  db.function('concat_ws', { varargs: true }, (separator, ...values) => values.filter(value => value !== null).join(separator))
  db.exec(`CREATE TABLE orders(id TEXT PRIMARY KEY,ordernumber TEXT,status TEXT,totalamount NUMERIC,customer_email TEXT,createdat TEXT,updatedat TEXT);
    CREATE TABLE leads(id INTEGER PRIMARY KEY,part_type TEXT,make TEXT,model TEXT,year TEXT,email TEXT,status TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE crm_record_classifications(record_type TEXT,record_id TEXT,is_test INTEGER,PRIMARY KEY(record_type,record_id));
    CREATE TABLE crm_contacts(id TEXT PRIMARY KEY,contact_key TEXT);
    CREATE TABLE crm_tasks(id TEXT PRIMARY KEY,contact_key TEXT,status TEXT,due_at TEXT,source_type TEXT,source_id TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE order_ops_cases(id TEXT PRIMARY KEY,order_id TEXT,kind TEXT,status TEXT,due_on TEXT,created_at TEXT,updated_at TEXT);
    CREATE TABLE admin_security_settings(id INTEGER PRIMARY KEY,session_version INTEGER); INSERT INTO admin_security_settings VALUES(1,0);
    CREATE TABLE staff_members(id TEXT PRIMARY KEY,name TEXT,email TEXT,role TEXT,status TEXT,access_level TEXT);
    CREATE TABLE staff_credentials(staff_id TEXT PRIMARY KEY,session_version INTEGER);
    INSERT INTO staff_members VALUES('staff_admin','Staff Admin','staff@example.test','finance_team','active','all');
    INSERT INTO staff_credentials VALUES('staff_admin',4);`)
  async function query(sql, args = []) {
    calls.push({ sql, args })
    if (/^BEGIN ISOLATION LEVEL/.test(sql)) { db.exec('BEGIN'); return { rows: [] } }
    if (/^SET LOCAL statement_timeout/.test(sql)) return { rows: [] }
    if (/^(COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/.test(sql)) { db.exec(sql); return { rows: [] } }
    if (fail && sql.includes(`analytics:${fail}`)) throw Error('private database secret details')
    assert.match(sql, /^\s*(?:\/\*.*?\*\/\s*)?(?:SELECT|WITH)/s, 'Analytics must only run SELECT/CTE queries')
    queryIndex++
    const values = []
    let translated = sql.replace(/public\./g, '')
      .replace(/coalesce\(to_jsonb\(s\)->>'access_level','limited'\)/g, "coalesce(s.access_level,'limited')")
      .replace(/to_char\((\w+\.\w+) AT TIME ZONE \$3,'YYYY-MM-DD'\)/g, 'business_day($1)')
      .replace(/(\w+\.\w+) >= \(\$1::date AT TIME ZONE \$3\) AND \1 < \(\$2::date AT TIME ZONE \$3\)/g, (_, field) => `business_day(${field})>=$1 AND business_day(${field})<$2`)
      .replace(/\(c\.due_on AT TIME ZONE \$3\)/g, 'business_start(c.due_on)')
      .replace(/floor\(extract\(epoch FROM \(\$4::timestamptz-([\s\S]*?)\)\)\/86400\)::text/g, 'elapsed_days($4,$1)')
      .replace(/\$4::timestamptz-interval '7 days'/g, 'days_before($4,7)')
      .replace(/::(?:timestamptz|numeric|bigint|text|date|int)/g, '')
      .replace(/jsonb_agg\(/g, 'json_group_array(').replace(/jsonb_build_object\(/g, 'json_object(')
    translated = translated.replace(/\$(\d+)/g, (_, n) => { values.push(args[Number(n) - 1] ?? null); return '?' })
    try {
      const rows = db.prepare(translated).all(...values).map(row => ({ ...row, ...(row.daily ? { daily: JSON.parse(row.daily) } : {}) }))
      return { rows, rowCount: rows.length }
    } catch (error) { error.message = `${error.message}\n${translated}`; throw error }
  }
  const database = { connect: async () => ({ query, release() { released = true } }) }
  const authorize = async () => { authCalls++; if (authCalls > 1 && onSecondAuth) await onSecondAuth(); if (!actor) throw new portal.PortalAccessError(); return { ...actor } }
  const service = analytics.createAdminAnalyticsService({ database, authorize, now: () => new Date(NOW) })
  const routes = load('app/api/admin/analytics/route.ts', { '@/lib/admin-analytics': { ...analytics, ...service }, '@/lib/portal-employee': { requirePortalEmployee: async () => { if (!actor) throw new portal.PortalAccessError(); if (!actor.administrator) throw new portal.PortalAccessError('Forbidden', 403, 'FORBIDDEN'); return actor } } })
  function classify(type, id, value) { db.prepare('INSERT OR REPLACE INTO crm_record_classifications VALUES(?,?,?)').run(type, String(id), value === null ? null : Number(value)) }
  function order({ id = randomUUID(), day = before(10), status = 'paid', amount = 100, email = 'buyer@example.test', classification, updatedDay = day } = {}) {
    db.prepare('INSERT INTO orders VALUES(?,?,?,?,?,?,?)').run(id, `AUA-${id}`, status, amount, email, at(day), at(updatedDay))
    if (classification !== undefined) classify('order', id, classification)
    return id
  }
  function quote({ id = null, day = before(10), status = 'new', part = 'Engine', make = 'Ford', email = 'buyer@example.test', classification, updatedDay = day } = {}) {
    const result = db.prepare('INSERT INTO leads VALUES(?,?,?,?,?,?,?,?,?)').run(id, part, make, 'F-150', '2018', email, status, at(day), at(updatedDay))
    const saved = id ?? Number(result.lastInsertRowid)
    if (classification !== undefined) classify('quote', saved, classification)
    return saved
  }
  function history() {
    for (let day = 1; day <= 90; day++) { order({ day: before(day), amount: 10.01, classification: day % 2 ? false : undefined }); quote({ day: before(day), status: 'won', classification: day % 2 ? false : undefined }) }
  }
  return { db, calls, service, routes, classify, order, quote, history, queryIndex: () => queryIndex, released: () => released,
    setActor(value) { actor = value }, setFail(value) { fail = value }, setSecondAuth(value) { onSecondAuth = value }, authCalls: () => authCalls,
  }
}

test('analytics policy bounds observation windows and rejects arbitrary SQL/actor/scope inputs', () => {
  for (const days of [90, 180, 365, '90', '180', '365']) assert.equal(policy.analyticsQuerySchema.safeParse({ days }).success, true)
  assert.equal(policy.analyticsQuerySchema.parse({}).days, 90)
  for (const input of [{ days: 30 }, { days: 1000000 }, { days: '90;DELETE' }, { days: 90, sql: 'select *' }, { scope: 'production' }, { actor: 'owner' }]) assert.equal(policy.analyticsQuerySchema.safeParse(input).success, false)
})

test('calendar windows follow America/Chicago midnight and preserve complete days across DST', () => {
  assert.equal(math.analyticsDay(new Date('2026-11-28T02:00:00Z')), '2026-11-27')
  assert.equal(math.analyticsDay(new Date('2026-07-01T04:00:00Z')), '2026-06-30')
  assert.equal(math.shiftAnalyticsDay('2026-03-09', -1), '2026-03-08')
  assert.equal(math.analyticsDays('2026-03-07', '2026-03-10').length, 3)
  assert.equal(math.analyticsDays('2026-10-31', '2026-11-03').length, 3)
})

test('count baselines use an eight-week mean and a genuine four-fold rolling weekly holdout', () => {
  const points = math.analyticsDays(before(90), TODAY).map(day => ({ day, count: 4 }))
  const forecast = math.demandForecast(points, TODAY, before(90))
  assert.equal(forecast.status, 'estimated'); assert.equal(forecast.estimate, 112); assert.equal(forecast.training.recordCount, 224)
  assert.deepEqual(forecast.horizon, { from: TODAY, to: math.shiftAnalyticsDay(TODAY, 27), days: 28 })
  assert.equal(forecast.backtest.folds, 4); assert.equal(forecast.backtest.mae, 0)
  const burst = math.demandForecast([{ day: before(1), count: 1000 }], TODAY, before(1))
  assert.equal(burst.estimate, null); assert.equal(burst.status, 'insufficient'); assert.equal(burst.backtest.mae, null)
})

test('money calculations retain exact cents beyond JS safe integer and never claim revenue backtesting', () => {
  const cents = BigInt('900719925474099301'), expected = '9007199254740993.01'
  assert.equal(math.analyticsMoney(cents), expected)
  const rows = math.analyticsDays(before(56), TODAY).map(day => ({ day, paidOrders: 1, cents }))
  const forecast = math.revenueForecast(rows, TODAY, before(90))
  assert.equal(forecast.estimate, math.analyticsMoney(cents * BigInt(28)))
  assert.equal(forecast.backtest.status, 'not_supported'); assert.equal(forecast.backtest.mae, null)
  assert.throws(() => math.analyticsCents('NaN')); assert.throws(() => math.analyticsCount(-1))
})

test('demand holdout error responds to changed request rates without learning from its future validation week', () => {
  const points = math.analyticsDays(before(84), TODAY).map(day => ({ day, count: day < before(28) ? 1 : 2 }))
  const forecast = math.demandForecast(points, TODAY, before(84))
  assert.equal(forecast.estimate, 42)
  // Four weekly errors are7,6.125,5.25,4.375: each forecast uses only
  // the eight preceding weeks, not the current holdout or later observations.
  assert.equal(forecast.backtest.folds, 4); assert.equal(forecast.backtest.mae, 5.7)
})

test('real aggregate SQL excludes explicit test records, includes unreviewed, reports exact value and closes today out', async () => {
  const f = fixture(); f.history()
  f.order({ amount: 999999, classification: true }); f.quote({ classification: true })
  f.order({ day: TODAY, amount: 50000 }); f.quote({ day: TODAY })
  const report = await f.service.getAnalyticsReport({ days: 90 })
  assert.equal(policy.isAnalyticsReport(report), true, JSON.stringify(report.quality))
  assert.equal(report.summary.data?.orders, 90, JSON.stringify(report.quality)); assert.equal(report.summary.data.paidOrderValue, '900.90')
  assert.deepEqual(report.scope.orders, { included: 90, explicitProduction: 45, unreviewed: 45, excludedTest: 1 })
  assert.equal(report.scope.quotes.included, 90); assert.equal(report.scope.quotes.excludedTest, 1)
  assert.equal(report.revenue.data.daily.length, 90); assert.equal(report.revenue.data.forecast.estimate, '280.28')
  assert.equal(report.demand.data.groups[0].forecast.estimate, 28); assert.equal(report.demand.data.groups[0].forecast.backtest.mae, 0)
  assert.equal(report.window.to, before(1)); assert.ok(report.quality.some(item => item.code === 'UNREVIEWED_INCLUDED'))
  assert.ok(f.calls.some(call => call.sql === 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')); assert.ok(f.calls.some(call => call.sql === "SET LOCAL statement_timeout='3000ms'")); assert.equal(f.released(), true)
  f.db.close()
})

test('missing classification schema makes every dependent section unavailable instead of counting test rows as production', async () => {
  const f = fixture(); f.history(); f.db.exec('DROP TABLE crm_record_classifications')
  const report = await f.service.getAnalyticsReport({})
  assert.equal(report.status, 'unavailable'); assert.equal(report.scope.classificationAvailable, false); assert.equal(report.scope.orders, null)
  for (const name of ['summary', 'revenue', 'demand', 'risk', 'upsell']) assert.equal(report[name].data, null)
  assert.ok(report.quality.some(item => item.code === 'CLASSIFICATION_REQUIRED')); assert.equal(f.calls.some(call => call.sql.includes('analytics:orders')), false)
  assert.doesNotMatch(JSON.stringify(report), /private database|no such table/); f.db.close()
})

test('empty recorded history yields real zero totals and insufficient forecasts, never a positive fabricated estimate', async () => {
  const f = fixture(), report = await f.service.getAnalyticsReport({})
  assert.equal(report.summary.data.orders, 0); assert.equal(report.summary.data.paidOrderValue, '0.00'); assert.equal(report.summary.data.averagePaidOrderValue, null)
  assert.equal(report.revenue.status, 'insufficient'); assert.equal(report.revenue.data.forecast.estimate, null)
  assert.equal(report.demand.status, 'insufficient'); assert.deepEqual(report.demand.data.groups, [])
  assert.equal(report.risk.data.totalMatched, 0); assert.equal(report.risk.data.churnProbability, null)
  assert.equal(policy.isAnalyticsReport(report), true); f.db.close()
})

test('missing CRM/case source and failed order query are isolated without fake zeros or leaked database errors', async () => {
  const f = fixture(); f.history(); f.db.exec('DROP TABLE crm_tasks'); f.setFail('orders')
  const report = await f.service.getAnalyticsReport({})
  assert.equal(report.summary.data, null); assert.equal(report.revenue.data, null); assert.equal(report.scope.orders, null)
  assert.equal(report.demand.data.groups[0].windowRequests, 90); assert.equal(report.risk.status, 'partial'); assert.equal(report.status, 'partial')
  assert.ok(report.quality.some(item => item.section === 'risk_tasks')); assert.doesNotMatch(JSON.stringify(report), /private database|no such table/)
  assert.ok(f.calls.some(call => call.sql.startsWith('ROLLBACK TO SAVEPOINT'))); assert.ok(f.calls.some(call => call.sql === 'COMMIT'))
  f.db.close()
})

test('invalid paid-order amounts invalidate financial totals instead of omitting value and keeping a misleading forecast', async () => {
  const f = fixture(); f.history(); f.order({ amount: null }); f.order({ amount: -100 })
  const report = await f.service.getAnalyticsReport({})
  assert.equal(report.scope.orders.included, 92); assert.equal(report.summary.data, null); assert.equal(report.revenue.data, null)
  assert.ok(report.quality.some(item => item.code === 'INVALID_MONEY' && item.message.startsWith('2 '))); assert.ok(report.demand.data)
  f.db.close()
})

test('risk rules read real stale/due evidence and exclude confirmed-test parent cases and linked/manual tasks', async () => {
  const f = fixture(), quoteId = f.quote({ day: before(20) }), orderId = f.order({ day: before(15), status: 'confirmed' }), testOrder = f.order({ day: before(15), classification: true })
  f.quote({ day: before(30), classification: true })
  const task = randomUUID(), testTask = randomUUID(), manual = randomUUID(), manualTask = randomUUID()
  f.db.prepare('INSERT INTO crm_tasks VALUES(?,?,?,?,?,?,?,?)').run(task, 'email:unused', 'open', at(before(3)), 'quote', String(quoteId), at(before(10)), at(before(4)))
  f.db.prepare('INSERT INTO crm_tasks VALUES(?,?,?,?,?,?,?,?)').run(testTask, 'email:test', 'open', at(before(4)), 'order', testOrder, at(before(10)), at(before(5)))
  f.db.prepare('INSERT INTO crm_contacts VALUES(?,?)').run(manual, 'manual-key'); f.classify('contact', manual, true)
  f.db.prepare('INSERT INTO crm_tasks VALUES(?,?,?,?,?,?,?,?)').run(manualTask, 'manual-key', 'open', at(before(5)), null, null, at(before(10)), at(before(5)))
  const openCase = randomUUID(), parentTestCase = randomUUID(), ownTestCase = randomUUID()
  for (const [id, parent] of [[openCase, orderId], [parentTestCase, testOrder], [ownTestCase, orderId]]) f.db.prepare('INSERT INTO order_ops_cases VALUES(?,?,?,?,?,?,?)').run(id, parent, 'customer_refund', 'open', before(2), at(before(10)), at(before(3)))
  f.classify('case', parentTestCase, false); f.classify('case', ownTestCase, true)
  const report = await f.service.getAnalyticsReport({}), risks = report.risk.data.items
  assert.equal(report.risk.status, 'available', JSON.stringify(report.quality)); assert.equal(report.risk.data.totalMatched, 4)
  assert.ok(risks.some(item => item.id === `quote:${quoteId}` && item.sourceUrl === `/admin/quotes?recordId=${quoteId}`))
  assert.ok(risks.some(item => item.id === `task:${task}` && item.sourceUrl === `/admin/quotes?recordId=${quoteId}`))
  assert.ok(risks.some(item => item.id === `case:${openCase}` && item.sourceUrl === `/admin/order-operations/${orderId}#cases`))
  assert.equal(risks.some(item => [testTask, manualTask, parentTestCase, ownTestCase].some(id => item.id.endsWith(id))), false)
  assert.equal(report.risk.data.churnProbability, null); f.db.close()
})

test('upsell candidates require actual open request and two earlier paid orders, exact normalized email, no test or later purchase', async () => {
  const f = fixture()
  f.order({ day: before(40), email: ' SAME@EXAMPLE.TEST ' }); f.order({ day: before(30), email: 'same@example.test' })
  const included = f.quote({ day: before(10), email: 'same@example.test' })
  f.quote({ day: before(9), email: 'same@example.test', status: 'lost' }); f.quote({ day: before(9), email: 'same@example.test', classification: true })
  f.order({ day: before(40), email: 'other@example.test', classification: true }); f.order({ day: before(30), email: 'other@example.test' }); f.quote({ day: before(10), email: 'other@example.test' })
  f.order({ day: before(2), email: 'future@example.test' }); f.order({ day: before(1), email: 'future@example.test' }); f.quote({ day: before(10), email: 'future@example.test' })
  const report = await f.service.getAnalyticsReport({})
  assert.equal(report.upsell.data.totalMatched, 1, JSON.stringify(report.quality)); assert.equal(report.upsell.data.items[0].id, String(included)); assert.equal(report.upsell.data.items[0].priorPaidOrders, 2)
  assert.equal(report.upsell.data.items[0].sourceUrl, `/admin/quotes?recordId=${included}`)
  assert.doesNotMatch(JSON.stringify(report), /same@example|other@example|future@example|private-hash|customer_email/)
  f.db.close()
})

test('demand list is bounded while total-group counts and selected group history stay complete', async () => {
  const f = fixture()
  for (let group = 0; group < 15; group++) for (let item = 0; item <= group; item++) f.quote({ make: `Make ${String(group).padStart(2, '0')}`, part: 'Transmission', day: before(item + 1) })
  const report = await f.service.getAnalyticsReport({})
  assert.equal(report.demand.data.totalGroups, 15); assert.equal(report.demand.data.groups.length, 10); assert.equal(report.demand.data.groups[0].windowRequests, 15)
  assert.equal(report.demand.data.groups[0].forecast.estimate, null); assert.equal(report.demand.data.groups[0].changePercent, null)
  f.db.close()
})

test('unauthorized/limited/stale staff and revoked owner cannot read company analytics, including failures', async () => {
  for (const mode of ['anonymous', 'limited', 'owner_revoked', 'staff_revoked']) {
    const f = fixture(); f.history()
    if (mode === 'anonymous') f.setActor(null)
    if (mode === 'limited') f.setActor({ ...owner(), administrator: false })
    if (mode === 'owner_revoked') f.db.prepare('UPDATE admin_security_settings SET session_version=1').run()
    if (mode === 'staff_revoked') { f.setActor({ id: 'staff_admin', email: 'staff@example.test', name: 'Staff Admin', role: 'finance_team', source: 'staff', administrator: true, sessionVersion: 4 }); f.db.prepare("UPDATE staff_members SET access_level='limited' WHERE id='staff_admin'").run() }
    await assert.rejects(f.service.getAnalyticsReport({}), error => error.status === 401 || error.status === 403)
    assert.equal(f.calls.some(call => call.sql.includes('analytics:orders')), false); f.db.close()
  }
})

test('risk examples stay bounded while SQL reports the full matching signal count', async () => {
  const f = fixture()
  for (let i = 0; i < 35; i++) f.quote({ day: before(10 + i), email: `example${i}@example.test` })
  const report = await f.service.getAnalyticsReport({})
  assert.equal(report.risk.data.totalMatched, 35); assert.equal(report.risk.data.items.length, 20)
  assert.equal(report.risk.data.items[0].ageDays, 44); assert.equal(report.risk.data.items[0].priority, 'high')
  f.db.close()
})

test('revocation during a long report is checked after releasing the snapshot and before returning data', async () => {
  const f = fixture(); f.history(); f.setSecondAuth(() => { assert.equal(f.released(), true); f.setActor(null) })
  await assert.rejects(f.service.getAnalyticsReport({}), error => error.status === 401)
  assert.ok(f.calls.some(call => call.sql.includes('analytics:orders'))); f.db.close()
})

test('GET endpoint is authenticated, no-store, strict about repeated/unsupported filters and never runs a mutation', async () => {
  const f = fixture()
  let response = await f.routes.GET(new Request('https://portal.example.test/api/admin/analytics?days=90'))
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'private, no-store'); assert.equal(policy.isAnalyticsReport(await response.json()), true)
  for (const query of ['days=30', 'days=90&days=365', 'days=90&actor=owner', 'sql=DELETE']) assert.equal((await f.routes.GET(new Request(`https://portal.example.test/api/admin/analytics?${query}`))).status, 400)
  f.setActor(null); response = await f.routes.GET(new Request('https://portal.example.test/api/admin/analytics?days=90')); assert.equal(response.status, 401)
  assert.equal(f.routes.POST, undefined); f.db.close()
})

test('analytics tool preserves full aggregates but bounds examples and does not disguise authorization failures', async () => {
  const f = fixture(); f.history(); const full = await f.service.getAnalyticsReport({})
  full.risk.data.items = Array.from({ length: 20 }, (_, i) => ({ id: `test-${i}` })); full.risk.data.totalMatched = 100
  full.upsell.data.items = Array.from({ length: 20 }, (_, i) => ({ id: `test-${i}` })); full.upsell.data.totalMatched = 50
  let denied = false, calls = []
  const helpers = load('lib/admin-analytics-tools.ts', { 'server-only': {}, ai: { tool: value => value }, '@/lib/admin-analytics-policy': policy, '@/lib/admin-analytics': { getAnalyticsReport: async input => { calls.push(input); if (denied) throw new analytics.AnalyticsError('Denied', 403); return full } } })
  const tool = helpers.createAnalyticsAssistantTools().getAnalyticsReport, output = await tool.execute({ days: 90 })
  assert.equal(output.revenue.data.daily.length, 14); assert.equal(output.risk.data.items.length, 10); assert.equal(output.risk.data.totalMatched, 100); assert.equal(output.upsell.data.items.length, 10)
  assert.equal(output.summary.data.paidOrderValue, '900.90'); assert.equal(output.assistantSampleLimits.fullDailyDays, 90); assert.deepEqual(calls, [{ days: 90 }])
  denied = true; await assert.rejects(tool.execute({ days: 90 }), error => error.status === 403)
  f.db.close()
})
