const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { randomUUID } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')
function load(path, dependencies = {}) {
  const module = { exports: {} }
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', output)(name => name in dependencies ? dependencies[name] : require(name), module, module.exports)
  return module.exports
}
const policy = load('lib/marketing-policy.ts')
class MarketingProviderError extends Error { constructor(message, code = 'PROVIDER_UNAVAILABLE') { super(message); this.code = code } }
const backend = load('lib/marketing-finance.ts', { 'server-only': {}, '@/lib/db': { pool: {} }, '@/lib/admin-auth': { getAdminSession: async () => null }, '@/lib/marketing-providers': { marketingProviders: {}, MarketingProviderError }, '@/lib/marketing-policy': policy })
const baseTarget = { platform: 'google_ads', accountId: '1234567890', targetId: '456', name: 'Parts budget', currency: 'USD', amountMicros: '10000000', timeZone: 'America/Chicago', shared: true, affectedCount: 2, state: 'ENABLED', resourceName: 'customers/1234567890/campaignBudgets/456' }
const entry = (extra = {}) => ({ requestId: randomUUID(), kind: 'expense', amount: '12.345678', currency: 'USD', occurredOn: '2026-11-28', platform: 'google_ads', category: 'advertising', description: 'Recorded invoice', reference: 'INV-TEST', ...extra })
const budget = (extra = {}) => ({ requestId: randomUUID(), platform: 'google_ads', targetId: '456', amount: '20.00', currency: 'USD', ...extra })
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done }); return { promise, resolve } }

function fixture() {
  const db = new DatabaseSync(':memory:')
  let clock = Date.parse('2026-11-28T12:00:00Z'), session = { email: ' OWNER@EXAMPLE.TEST ', name: 'Owner' }, authFailure = false, lock = Promise.resolve()
  const stamp = () => new Date(++clock).toISOString()
  db.function('test_now', stamp)
  db.exec(readFileSync('scripts/marketing-finance.sql', 'utf8').replace(/public\./g, '').replace(/jsonb_typeof/g, 'json_type').replace(/DEFAULT NOW\(\)/gi, 'DEFAULT (test_now())'))
  const calls = [], reads = [], writes = [], spendReads = [], auditFailures = new Set()
  const hooks = { readBudget: null, writeBudget: null, readSpend: null }
  const targets = new Map([['google_ads:456', { ...baseTarget }], ['meta_ads:789', { ...baseTarget, platform: 'meta_ads', targetId: '789', resourceName: '789', shared: false, affectedCount: 1, state: 'ACTIVE' }]])
  let configurations = [{ platform: 'google_ads', configured: true, accountId: '1234567890', credentials: [], dashboardUrl: 'https://ads.google.com/', setupUrl: 'https://example.test/settings' }, { platform: 'meta_ads', configured: false, accountId: null, credentials: [], dashboardUrl: 'https://adsmanager.facebook.com/', setupUrl: 'https://example.test/settings' }]
  const providers = {
    configurations: () => structuredClone(configurations),
    async readBudget(platform, id) {
      const current = structuredClone(targets.get(`${platform}:${id}`))
      reads.push({ platform, id })
      return hooks.readBudget ? hooks.readBudget({ platform, id, current, readCount: reads.length }) : current
    },
    async writeBudget(target, amountMicros) {
      writes.push({ target: structuredClone(target), amountMicros })
      const apply = () => targets.set(`${target.platform}:${target.targetId}`, { ...target, amountMicros })
      if (hooks.writeBudget) return hooks.writeBudget({ target, amountMicros, apply })
      apply()
    },
    async readSpend(platform, from, to) {
      spendReads.push({ platform, from, to })
      return hooks.readSpend ? hooks.readSpend({ platform, from, to }) : { platform, accountId: '1234567890', currency: 'USD', timeZone: 'America/Chicago', from, to, checkedAt: stamp(), days: [{ day: to, amountMicros: '1250000' }] }
    },
  }
  function rows(sql, args) {
    const binds = []
    const translated = sql.replace(/public\./g, '').replace(/ FOR UPDATE/g, '')
      .replace(/([A-Za-z_]\w*(?:\.\w+)?)::text/g, 'CAST($1 AS TEXT)')
      .replace(/::(?:int|bigint|text)/g, '').replace(/NOW\(\)/gi, 'test_now()')
      .replace(/\$(\d+)/g, (_, n) => { const value = args[Number(n) - 1]; binds.push(value instanceof Date ? value.toISOString() : typeof value === 'boolean' ? Number(value) : value ?? null); return '?' })
    const result = db.prepare(translated).all(...binds).map(row => {
      const copy = { ...row }
      if (typeof copy.target === 'string') copy.target = JSON.parse(copy.target)
      if ('auto_sync' in copy) copy.auto_sync = Boolean(copy.auto_sync)
      if ('amount_micros' in copy) copy.amount_micros = String(copy.amount_micros)
      if ('requested_micros' in copy) copy.requested_micros = String(copy.requested_micros)
      return copy
    })
    return { rows: result, rowCount: /^\s*SELECT/i.test(translated) ? result.length : result.length || db.prepare('SELECT changes() AS n').get().n }
  }
  async function query(sql, args = [], source = 'pool') {
    calls.push({ sql, args, source })
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
    if (sql.includes('INSERT INTO public.marketing_audit_events') && (auditFailures.has('*') || auditFailures.has(args[3]))) throw Error('private-provider-storage-error')
    try { return rows(sql, args) } catch (error) {
      if (/UNIQUE constraint/.test(error.message)) error.code = '23505'
      if (/no such table/.test(error.message)) error.code = '42P01'
      if (/no such column/.test(error.message)) error.code = '42703'
      throw error
    }
  }
  const database = { query: (sql, args) => query(sql, args), async connect() {
    let unlock
    return { async query(sql, args) {
      if (sql === 'BEGIN') { const previous = lock; lock = new Promise(resolve => { unlock = resolve }); await previous; db.exec(sql); return { rows: [] } }
      if (sql === 'COMMIT' || sql === 'ROLLBACK') { try { db.exec(sql) } finally { unlock?.(); unlock = null }; return { rows: [] } }
      return query(sql, args, 'client')
    }, release() { unlock?.() } }
  } }
  const service = backend.createMarketingFinanceService({ database, providers, session: async () => { if (authFailure) throw Error('private-auth-secret'); return session }, now: () => new Date(clock) })
  return {
    db, service, calls, reads, writes, spendReads, hooks, targets, auditFailures,
    setSession(value) { session = value }, setAuthFailure(value) { authFailure = value }, advance(milliseconds) { clock += milliseconds }, setConfigurations(value) { configurations = value },
    proposal: id => rows('SELECT * FROM marketing_budget_proposals WHERE id=$1', [id]).rows[0],
    ledger: () => rows('SELECT * FROM marketing_ledger ORDER BY id', []).rows,
    events: () => db.prepare('SELECT * FROM marketing_audit_events ORDER BY rowid').all(),
    spend: () => db.prepare('SELECT * FROM marketing_spend_daily ORDER BY day').all(),
    settings: () => db.prepare("SELECT * FROM marketing_sync_settings WHERE platform='google_ads'").get(),
  }
}

test('ledger retries are actor-bound and concurrent idempotency creates one exact internal record with no provider effects', async () => {
  const f = fixture(), input = entry()
  const [first, second] = await Promise.all([f.service.recordEntry(input), f.service.recordEntry(input)])
  assert.equal(first.entry.id, second.entry.id); assert.equal(first.entry.amount, '12.345678'); assert.equal(f.ledger().length, 1); assert.equal(f.events().length, 1)
  assert.equal(f.events()[0].actor_id, 'admin:owner@example.test')
  assert.equal(f.reads.length + f.writes.length + f.spendReads.length, 0)
  await assert.rejects(f.service.recordEntry({ ...input, amount: '13.00' }), error => error.code === 'REQUEST_MISMATCH')
  f.setSession({ email: 'other@example.test', staffId: 'other_staff' })
  await assert.rejects(f.service.recordEntry(input), error => error.code === 'REQUEST_MISMATCH')
  f.db.close()
})

test('ledger audit failure rolls back, retry remains possible and currencies stay separate in overview', async () => {
  const f = fixture(), input = entry()
  f.auditFailures.add('ledger_entry_recorded')
  await assert.rejects(f.service.recordEntry(input), error => error.status === 503 && !error.message.includes('private-provider'))
  assert.equal(f.ledger().length, 0)
  f.auditFailures.clear()
  await f.service.recordEntry(input)
  await f.service.recordEntry(entry({ kind: 'investment', currency: 'EUR', amount: '100.10' }))
  const overview = await f.service.getOverview({ from: '2026-11-28', to: '2026-11-28' })
  assert.deepEqual(overview.totals.map(row => [row.currency, row.investmentsRecorded, row.manualExpenses]), [['EUR', '100.10', '0.00'], ['USD', '0.00', '12.345678']])
  assert.equal(overview.totalEntries, 2); assert.equal(f.writes.length, 0)
  f.db.close()
})

test('budget preparation, denial and expiration never execute provider writes', async () => {
  const f = fixture(), denied = budget(), expired = budget()
  const preview = await f.service.prepareBudget(denied)
  assert.equal(preview.proposal.previousAmount, '10.00'); assert.equal(preview.proposal.requestedAmount, '20.00'); assert.equal(preview.proposal.target.shared, true)
  assert.equal(f.writes.length, 0)
  assert.equal((await f.service.decideBudget(denied.requestId, 'deny')).proposal.status, 'denied')
  await assert.rejects(f.service.decideBudget(denied.requestId, 'approve'), error => error.status === 409)
  await f.service.prepareBudget(expired); f.advance(16 * 60_000)
  assert.equal((await f.service.decideBudget(expired.requestId, 'approve')).proposal.status, 'expired')
  assert.equal(f.writes.length, 0); assert.equal(f.reads.length, 2)
  f.db.close()
})

test('budgets require the current provider currency, supported precision and the same stored preview at approval', async () => {
  const f = fixture()
  await assert.rejects(f.service.prepareBudget(budget({ currency: 'EUR' })), error => error.code === 'CURRENCY_MISMATCH')
  await assert.rejects(f.service.prepareBudget(budget({ platform: 'meta_ads', targetId: '789', amount: '10.123' })), error => error.status === 400)
  const input = budget(); await f.service.prepareBudget(input)
  f.targets.set('google_ads:456', { ...baseTarget, currency: 'EUR' })
  assert.equal((await f.service.decideBudget(input.requestId, 'approve')).proposal.status, 'stale')
  assert.equal(f.writes.length, 0)
  f.db.close()
})

test('budget approvals and reconciliation remain bound to the proposing administrator identity', async () => {
  const f = fixture(), input = budget(); await f.service.prepareBudget(input)
  f.setSession({ email: 'other@example.test', staffId: 'other_staff' })
  await assert.rejects(f.service.decideBudget(input.requestId, 'approve'), error => error.status === 404)
  await assert.rejects(f.service.reconcileBudget(input.requestId), error => error.status === 404)
  await assert.rejects(f.service.prepareBudget(input), error => error.status === 409)
  const overview = await f.service.getOverview({ from: '2026-11-28', to: '2026-11-28' })
  assert.equal(overview.proposals[0].canApprove, false); assert.equal(f.writes.length, 0)
  f.db.close()
})

test('a failed claim audit prevents external writes and successful repeated approval executes once', async () => {
  const f = fixture(), input = budget(); await f.service.prepareBudget(input)
  f.auditFailures.add('budget_executing')
  await assert.rejects(f.service.decideBudget(input.requestId, 'approve'), error => error.status === 503)
  assert.equal(f.proposal(input.requestId).status, 'pending'); assert.equal(f.writes.length, 0)
  f.auditFailures.clear()
  assert.equal((await f.service.decideBudget(input.requestId, 'approve')).proposal.status, 'completed')
  assert.equal((await f.service.decideBudget(input.requestId, 'approve')).proposal.status, 'completed')
  assert.equal(f.writes.length, 1)
  f.db.close()
})

test('the real partial unique index allows only one active write to a provider target', async () => {
  const f = fixture(), first = budget(), second = budget({ amount: '30.00' }), started = deferred(), release = deferred()
  await f.service.prepareBudget(first); await f.service.prepareBudget(second)
  f.hooks.writeBudget = async ({ apply }) => { started.resolve(); await release.promise; apply() }
  const active = f.service.decideBudget(first.requestId, 'approve')
  await started.promise
  await assert.rejects(f.service.decideBudget(second.requestId, 'approve'), error => error.code === 'CONCURRENT_REQUEST')
  await assert.rejects(f.service.decideBudget(first.requestId, 'approve'), error => error.status === 409)
  assert.equal(f.proposal(second.requestId).status, 'pending'); assert.equal(f.writes.length, 1)
  release.resolve(); await active
  assert.equal((await f.service.decideBudget(second.requestId, 'approve')).proposal.status, 'stale')
  assert.equal(f.writes.length, 1)
  f.db.close()
})

test('an uncertain provider write is never retried and reconciliation is read-only', async () => {
  const f = fixture(), input = budget(); await f.service.prepareBudget(input)
  f.hooks.writeBudget = async ({ apply }) => { apply(); throw new MarketingProviderError('The provider response was not confirmed.') }
  const uncertain = await f.service.decideBudget(input.requestId, 'approve')
  assert.equal(uncertain.proposal.status, 'unknown')
  await assert.rejects(f.service.decideBudget(input.requestId, 'approve'), error => error.status === 409)
  const another = budget({ amount: '30.00' }); await f.service.prepareBudget(another)
  await assert.rejects(f.service.decideBudget(another.requestId, 'approve'), error => error.code === 'CONCURRENT_REQUEST')
  const reconciled = await f.service.reconcileBudget(input.requestId)
  assert.equal(reconciled.proposal.status, 'completed'); assert.equal(f.writes.length, 1)
  f.db.close()
})

test('failed completion persistence preserves an unknown result instead of repeating a financial write', async () => {
  const f = fixture(), input = budget(); await f.service.prepareBudget(input)
  f.auditFailures.add('budget_completed')
  const result = await f.service.decideBudget(input.requestId, 'approve')
  assert.equal(result.proposal.status, 'unknown'); assert.equal(f.writes.length, 1)
  f.auditFailures.clear()
  assert.equal((await f.service.reconcileBudget(input.requestId)).proposal.status, 'completed')
  assert.equal(f.writes.length, 1)
  f.db.close()
})

test('reconciliation waits for in-flight execution and a late executor cannot downgrade confirmed completion', async () => {
  const f = fixture(), input = budget(), started = deferred(), release = deferred(); await f.service.prepareBudget(input)
  f.hooks.writeBudget = async ({ apply }) => { apply(); started.resolve(); await release.promise; throw Error('late response failure') }
  const active = f.service.decideBudget(input.requestId, 'approve'); await started.promise
  const beforeReads = f.reads.length
  await assert.rejects(f.service.reconcileBudget(input.requestId), error => error.code === 'BUDGET_IN_PROGRESS')
  assert.equal(f.reads.length, beforeReads)
  f.advance(4 * 60_000)
  assert.equal((await f.service.reconcileBudget(input.requestId)).proposal.status, 'completed')
  release.resolve()
  assert.equal((await active).proposal.status, 'completed'); assert.equal(f.proposal(input.requestId).status, 'completed')
  assert.equal(f.events().filter(event => event.action === 'budget_completed').length, 1)
  assert.equal(f.events().filter(event => event.action === 'budget_unknown').length, 0); assert.equal(f.writes.length, 1)
  f.db.close()
})

test('spend synchronization replaces a complete window idempotently and audit failure restores prior spend and freshness evidence', async () => {
  const f = fixture()
  const first = await f.service.syncSpend('google_ads', '2026-11-27', '2026-11-28')
  assert.equal(first.skipped, false); assert.equal(f.spend().length, 1)
  await f.service.syncSpend('google_ads', '2026-11-27', '2026-11-28')
  assert.equal(f.spend().length, 1)
  const before = f.spend().map(row => ({ ...row })), watermark = f.db.prepare('SELECT * FROM marketing_spend_sync_windows').all()
  f.hooks.readSpend = async ({ platform, from, to }) => ({ platform, accountId: '1234567890', currency: 'USD', timeZone: 'America/Chicago', from, to, checkedAt: '2026-11-28T13:00:00Z', days: [{ day: from, amountMicros: '9990000' }] })
  f.auditFailures.add('provider_spend_synced')
  await assert.rejects(f.service.syncSpend('google_ads', '2026-11-27', '2026-11-28'), error => error.status === 503)
  assert.deepEqual(f.spend().map(row => ({ ...row })), before)
  assert.deepEqual(f.db.prepare('SELECT * FROM marketing_spend_sync_windows').all(), watermark)
  assert.equal(f.settings().last_sync_status, 'failed'); assert.equal(f.writes.length, 0)
  f.db.close()
})

test('a slower older report cannot overwrite newer spend or overwrite successful sync metadata', async () => {
  const f = fixture(), started = deferred(), release = deferred(); let calls = 0
  f.hooks.readSpend = async ({ platform, from, to }) => {
    const first = ++calls === 1
    if (first) { started.resolve(); await release.promise }
    return { platform, accountId: '1234567890', currency: 'USD', timeZone: 'America/Chicago', from, to, checkedAt: first ? '2026-11-28T10:00:00Z' : '2026-11-28T11:00:00Z', days: [{ day: to, amountMicros: first ? '1000000' : '2000000' }] }
  }
  const older = f.service.syncSpend('google_ads', '2026-11-28', '2026-11-28'); await started.promise
  await f.service.syncSpend('google_ads', '2026-11-28', '2026-11-28')
  const settings = { ...f.settings() }; release.resolve()
  assert.equal((await older).skipped, true); assert.equal(f.spend()[0].amount_micros, 2000000)
  assert.deepEqual({ ...f.settings() }, settings); assert.equal(f.events().filter(event => event.action === 'provider_spend_synced').length, 1)
  f.db.close()
})

test('a complete empty report keeps a window watermark so an older report cannot reintroduce rows', async () => {
  const f = fixture()
  f.hooks.readSpend = async ({ platform, from, to }) => ({ platform, accountId: '1234567890', currency: 'USD', timeZone: 'America/Chicago', from, to, checkedAt: '2026-11-28T12:00:00Z', days: [] })
  await f.service.syncSpend('google_ads', '2026-11-27', '2026-11-28')
  assert.equal(f.spend().length, 0)
  f.hooks.readSpend = async ({ platform, from, to }) => ({ platform, accountId: '1234567890', currency: 'USD', timeZone: 'America/Chicago', from, to, checkedAt: '2026-11-28T11:00:00Z', days: [{ day: to, amountMicros: '3000000' }] })
  assert.equal((await f.service.syncSpend('google_ads', '2026-11-28', '2026-11-28')).skipped, true)
  assert.equal(f.spend().length, 0); assert.equal(f.events().length, 1)
  f.db.close()
})

test('provider read failures preserve recorded spend and automatic sync stays disabled until explicitly enabled', async () => {
  const f = fixture()
  assert.deepEqual((await f.service.runAutoSync()).results, [])
  await assert.rejects(f.service.setAutoSync('meta_ads', true), error => error.code === 'NOT_CONFIGURED')
  await f.service.setAutoSync('google_ads', true)
  const run = await f.service.runAutoSync()
  assert.equal(run.results.length, 1); assert.equal(f.writes.length, 0)
  assert.equal(f.events().at(-1).actor_id, 'system:marketing-sync')
  const before = f.spend().map(row => ({ ...row }))
  f.hooks.readSpend = async () => { throw new MarketingProviderError('The provider returned an incomplete report.') }
  await assert.rejects(f.service.syncSpend('google_ads', '2026-11-28', '2026-11-28'), error => error.status === 503)
  assert.deepEqual(f.spend().map(row => ({ ...row })), before)
  f.db.close()
})

test('authentication failures stop all interactive financial work before providers or mutation queries', async () => {
  const f = fixture()
  for (const failed of [false, true]) {
    f.setSession(null); f.setAuthFailure(failed)
    for (const invoke of [() => f.service.recordEntry(entry()), () => f.service.prepareBudget(budget()), () => f.service.decideBudget(randomUUID(), 'approve'), () => f.service.reconcileBudget(randomUUID()), () => f.service.syncSpend('google_ads', '2026-11-28', '2026-11-28'), () => f.service.setAutoSync('google_ads', true), () => f.service.getOverview({ from: '2026-11-28', to: '2026-11-28' })]) await assert.rejects(invoke(), error => [401, 503].includes(error.status) && !error.message.includes('private-auth'))
  }
  assert.equal(f.calls.length + f.reads.length + f.writes.length + f.spendReads.length, 0)
  f.db.close()
})
