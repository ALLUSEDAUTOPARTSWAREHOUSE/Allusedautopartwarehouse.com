import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession } from '@/lib/admin-auth'
import { marketingProviders, MarketingProviderError } from '@/lib/marketing-providers'
import { MARKETING_PLATFORMS, marketingBudgetSchema, marketingEntrySchema, marketingPlatformSchema, marketingRangeSchema, microsToMoney, moneyToMicros, type BudgetProposalStatus, type MarketingBudgetInput, type MarketingBudgetProposal, type MarketingBudgetTarget, type MarketingEntry, type MarketingEntryInput, type MarketingOverview, type MarketingPlatform } from '@/lib/marketing-policy'

type Actor = { email: string; staffId?: string; name?: string }
type Identity = Actor & { id: string }
type Json = Record<string, unknown>
type ProposalRow = { id: string; request_fingerprint: string; actor_id: string; actor_email: string; platform: MarketingPlatform; account_id: string; target_id: string; target: MarketingBudgetTarget; target_fingerprint: string; requested_micros: string; status: BudgetProposalStatus; result: string | null; created_at: Date | string; expires_at: Date | string; updated_at: Date | string }
type LedgerRow = { id: string; fingerprint: string; actor_id: string; actor_name: string; kind: 'investment' | 'expense'; amount_micros: string; currency: MarketingEntry['currency']; occurred_on: string; platform: string; category: string; description: string; reference: string; created_at: Date | string }
type Dependencies = { database: Pick<Pool, 'query' | 'connect'>; session: () => Promise<Actor | null>; providers: typeof marketingProviders; now?: () => Date }
export class MarketingError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_MARKETING_REQUEST') { super(message); this.name = 'MarketingError' }
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const iso = (value: Date | string) => new Date(value).toISOString()
const day = (value: string | Date) => value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10)
const entryView = (row: LedgerRow): MarketingEntry => ({ id: row.id, kind: row.kind, amount: microsToMoney(String(row.amount_micros)), currency: row.currency, occurredOn: day(row.occurred_on), platform: row.platform, category: row.category, description: row.description, reference: row.reference, actorName: row.actor_name, createdAt: iso(row.created_at) })
function storageError(error: unknown): never {
  if (error instanceof MarketingError) throw error
  if (error instanceof MarketingProviderError) throw new MarketingError(error.message, error.code === 'NOT_CONFIGURED' ? 409 : 503, error.code)
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (code === '23505') throw new MarketingError('A request or budget sync already exists for this target. Refresh its status before retrying.', 409, 'CONCURRENT_REQUEST')
  if (code === '42P01' || code === '42703') throw new MarketingError('Marketing storage is not ready. Apply the reviewed marketing-finance migration.', 503, 'STORAGE_UNAVAILABLE')
  throw new MarketingError('The marketing operation was not confirmed. Refresh the saved records before retrying.', 503, 'STORAGE_ERROR')
}
function checked<T>(schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) throw new MarketingError('The request contains invalid or unsupported fields.')
  return result.data
}
function proposalView(row: ProposalRow, actor: Identity, now: Date): MarketingBudgetProposal {
  const status = row.status === 'pending' && new Date(row.expires_at).getTime() <= now.getTime() ? 'expired' : row.status
  return { id: row.id, status, target: row.target, previousAmount: microsToMoney(row.target.amountMicros), requestedAmount: microsToMoney(String(row.requested_micros)), actorEmail: row.actor_email, createdAt: iso(row.created_at), expiresAt: iso(row.expires_at), canApprove: status === 'pending' && row.actor_id === actor.id, result: row.result, reconcileAfter: status === 'executing' ? new Date(new Date(row.updated_at).getTime() + 3 * 60000).toISOString() : status === 'unknown' ? now.toISOString() : null }
}

export function createMarketingFinanceService(deps: Dependencies) {
  const database = deps.database, providers = deps.providers, now = deps.now || (() => new Date())
  async function actor(): Promise<Identity> {
    let session
    try { session = await deps.session() } catch { throw new MarketingError('Administrator access could not be verified.', 503, 'AUTH_UNAVAILABLE') }
    if (!session?.email) throw new MarketingError('Administrator sign-in is required.', 401, 'UNAUTHORIZED')
    const email = session.email.trim().toLowerCase()
    return { ...session, email, id: session.staffId || `admin:${email}` }
  }
  async function audit(client: PoolClient, identity: Identity, action: string, target: string, detail: Json = {}) {
    await client.query('INSERT INTO public.marketing_audit_events(id,actor_id,actor_email,action,target_id,detail) VALUES($1,$2,$3,$4,$5,$6)', [randomUUID(), identity.id, identity.email, action, target, JSON.stringify(detail)])
  }
  async function transaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient | undefined
    try {
      client = await database.connect(); await client.query('BEGIN')
      const result = await operation(client)
      await client.query('COMMIT'); return result
    } catch (error) { await client?.query('ROLLBACK').catch(() => undefined); return storageError(error) } finally { client?.release() }
  }
  async function getOverview(input: { from: string; to: string; page?: number }): Promise<MarketingOverview> {
    const identity = await actor(), range = checked(marketingRangeSchema, { from: input.from, to: input.to }), page = input.page ?? 1
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new MarketingError('Choose a valid ledger page.')
    try {
      const args = [range.from, range.to]
      const [ledger, count, sums, spend, proposals, settings] = await Promise.all([
        database.query<LedgerRow>('SELECT *,occurred_on::text FROM public.marketing_ledger WHERE occurred_on BETWEEN $1 AND $2 ORDER BY occurred_on DESC,created_at DESC,id LIMIT 50 OFFSET $3', [...args, (page - 1) * 50]),
        database.query('SELECT count(*)::int AS count FROM public.marketing_ledger WHERE occurred_on BETWEEN $1 AND $2', args),
        database.query(`SELECT currency,COALESCE(SUM(investment),0)::text AS investments,COALESCE(SUM(expense),0)::text AS expenses,COALESCE(SUM(spend),0)::text AS spend FROM (
          SELECT currency,CASE WHEN kind='investment' THEN amount_micros ELSE 0 END AS investment,CASE WHEN kind='expense' THEN amount_micros ELSE 0 END AS expense,0::bigint AS spend FROM public.marketing_ledger WHERE occurred_on BETWEEN $1 AND $2
          UNION ALL SELECT currency,0,0,amount_micros FROM public.marketing_spend_daily WHERE day BETWEEN $1 AND $2
        ) amounts GROUP BY currency ORDER BY currency`, args),
        database.query('SELECT *,day::text FROM public.marketing_spend_daily WHERE day BETWEEN $1 AND $2 ORDER BY day DESC,platform,account_id LIMIT 500', args),
        database.query<ProposalRow>('SELECT * FROM public.marketing_budget_proposals ORDER BY created_at DESC,id DESC LIMIT 20'),
        database.query('SELECT * FROM public.marketing_sync_settings ORDER BY platform'),
      ])
      return {
        checkedAt: now().toISOString(), range, page, pageSize: 50, totalEntries: Number(count.rows[0]?.count || 0), entries: ledger.rows.map(entryView),
        totals: sums.rows.map(row => ({ currency: row.currency, investmentsRecorded: microsToMoney(row.investments), manualExpenses: microsToMoney(row.expenses), syncedAdSpend: microsToMoney(row.spend) })),
        spend: spend.rows.map(row => ({ platform: row.platform, accountId: row.account_id, day: day(row.day), currency: row.currency, amount: microsToMoney(String(row.amount_micros)), timeZone: row.time_zone, syncedAt: iso(row.synced_at) })),
        proposals: proposals.rows.map(row => proposalView(row, identity, now())),
        providers: providers.configurations().map(config => { const state = settings.rows.find(row => row.platform === config.platform); return { ...config, autoSync: state?.auto_sync === true, lastSyncAt: state?.last_sync_at ? iso(state.last_sync_at) : null, lastSyncStatus: state?.last_sync_status || null, lastSyncMessage: state?.last_sync_message || null } }),
        limitations: ['Investment and expense entries are internal records; saving them does not transfer money or charge a payment card.', 'Manual expenses and synced ad spend are shown separately because invoices may already include the same ad spend. These totals are not profit or bank reconciliation.', 'Currencies remain separate. Provider spend uses each ad account’s reporting time zone and is not invoice settlement or independently attributed sales.', 'The budget list shows the latest 20 proposals; the daily spend table shows up to 500 records. Provider configuration presence is not connectivity.'],
      }
    } catch (error) { storageError(error) }
  }
  async function recordEntry(input: MarketingEntryInput) {
    const identity = await actor(), values = checked(marketingEntrySchema, input), fingerprint = hash(values)
    return transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [values.requestId])
      const existing = await client.query<LedgerRow>('SELECT *,occurred_on::text FROM public.marketing_ledger WHERE id=$1 FOR UPDATE', [values.requestId])
      if (existing.rows[0]) {
        if (existing.rows[0].fingerprint !== fingerprint || existing.rows[0].actor_id !== identity.id) throw new MarketingError('This request ID belongs to a different recorded entry.', 409, 'REQUEST_MISMATCH')
        return { entry: entryView(existing.rows[0]), message: 'This entry was already recorded. No duplicate was created.' }
      }
      const result = await client.query<LedgerRow>(`INSERT INTO public.marketing_ledger(id,fingerprint,actor_id,actor_email,actor_name,kind,amount_micros,currency,occurred_on,platform,category,description,reference)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *,occurred_on::text`, [values.requestId, fingerprint, identity.id, identity.email, identity.name || identity.email, values.kind, moneyToMicros(values.amount), values.currency, values.occurredOn, values.platform, values.category, values.description, values.reference])
      await audit(client, identity, 'ledger_entry_recorded', values.requestId, { kind: values.kind, currency: values.currency, amountMicros: moneyToMicros(values.amount), platform: values.platform })
      return { entry: entryView(result.rows[0]), message: 'The internal entry was recorded. No money was transferred.' }
    })
  }
  async function syncSpendFor(identity: Identity, platform: MarketingPlatform, from: string, to: string) {
    checked(marketingPlatformSchema, platform); checked(marketingRangeSchema, { from, to })
    try {
      const snapshot = await providers.readSpend(platform, from, to)
      const outcome = await transaction(async client => {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`marketing-spend:${platform}:${snapshot.accountId}`])
        const newest = await client.query<{ latest: Date | string | null }>(`SELECT MAX(checked_at) AS latest FROM (
          SELECT MAX(synced_at) AS checked_at FROM public.marketing_spend_daily WHERE platform=$1 AND account_id=$2 AND day BETWEEN $3 AND $4
          UNION ALL SELECT MAX(checked_at) FROM public.marketing_spend_sync_windows WHERE platform=$1 AND account_id=$2 AND from_day<=$4 AND to_day>=$3
        ) recorded_windows`, [platform, snapshot.accountId, from, to])
        if (newest.rows[0]?.latest && new Date(newest.rows[0].latest).getTime() > new Date(snapshot.checkedAt).getTime()) return { skipped: true }
        await client.query('DELETE FROM public.marketing_spend_daily WHERE platform=$1 AND account_id=$2 AND day BETWEEN $3 AND $4', [platform, snapshot.accountId, from, to])
        for (const item of snapshot.days) await client.query('INSERT INTO public.marketing_spend_daily(platform,account_id,day,currency,amount_micros,time_zone,synced_at) VALUES($1,$2,$3,$4,$5,$6,$7)', [platform, snapshot.accountId, item.day, snapshot.currency, item.amountMicros, snapshot.timeZone, snapshot.checkedAt])
        await client.query(`INSERT INTO public.marketing_spend_sync_windows(platform,account_id,from_day,to_day,checked_at) VALUES($1,$2,$3,$4,$5)
          ON CONFLICT(platform,account_id,from_day,to_day) DO UPDATE SET checked_at=EXCLUDED.checked_at`, [platform, snapshot.accountId, from, to, snapshot.checkedAt])
        await client.query("UPDATE public.marketing_sync_settings SET last_sync_at=$1,last_sync_status='completed',last_sync_message=$2,updated_at=NOW() WHERE platform=$3", [snapshot.checkedAt, `Provider spend synchronized for ${from} through ${to}.`, platform])
        await audit(client, identity, 'provider_spend_synced', `${platform}:${snapshot.accountId}`, { from, to, currency: snapshot.currency, daysReturned: snapshot.days.length, checkedAt: snapshot.checkedAt })
        return { skipped: false }
      })
      if (outcome.skipped) return { message: 'A newer provider report is already stored for an overlapping reporting window. This older report was skipped without replacing recorded spend.', platform, checkedAt: snapshot.checkedAt, daysReturned: snapshot.days.length, skipped: true }
      return { message: `Provider spend synchronized for ${from} through ${to}. Existing rows in that window were replaced without duplicates.`, platform, checkedAt: snapshot.checkedAt, daysReturned: snapshot.days.length, skipped: false }
    } catch (error) {
      const message = error instanceof MarketingProviderError ? error.message : 'Spend sync was not confirmed. Previously stored data remains available; refresh before retrying.'
      await database.query("UPDATE public.marketing_sync_settings SET last_sync_status='failed',last_sync_message=$1,updated_at=NOW() WHERE platform=$2", [message, platform]).catch(() => undefined)
      storageError(error)
    }
  }
  async function syncSpend(platform: MarketingPlatform, from: string, to: string) { return syncSpendFor(await actor(), platform, from, to) }
  async function setAutoSync(platform: MarketingPlatform, enabled: boolean) {
    const identity = await actor(); checked(marketingPlatformSchema, platform)
    if (typeof enabled !== 'boolean') throw new MarketingError('Choose whether automatic spend sync is enabled.')
    if (enabled && !providers.configurations().find(item => item.platform === platform)?.configured) throw new MarketingError('Configure this provider before enabling automatic spend synchronization.', 409, 'NOT_CONFIGURED')
    return transaction(async client => {
      const updated = await client.query('UPDATE public.marketing_sync_settings SET auto_sync=$1,updated_at=NOW() WHERE platform=$2 RETURNING platform', [enabled, platform])
      if (!updated.rows[0]) throw new MarketingError('Marketing settings are not ready. Apply the reviewed migration.', 503)
      await audit(client, identity, 'automatic_spend_sync_changed', platform, { enabled })
      return { message: enabled ? 'Automatic spend sync enabled. A configured protected scheduler must invoke the marketing sync endpoint.' : 'Automatic spend sync disabled.', platform, enabled }
    })
  }
  async function prepareBudget(input: MarketingBudgetInput) {
    const identity = await actor(), values = checked(marketingBudgetSchema, input), fingerprint = hash(values), requested = moneyToMicros(values.amount)
    if (values.platform === 'meta_ads' && BigInt(requested) % BigInt(10000) !== BigInt(0)) throw new MarketingError('Meta daily budgets use whole currency minor units (at most two decimal places).')
    try {
      const previous = await database.query<ProposalRow>('SELECT * FROM public.marketing_budget_proposals WHERE id=$1', [values.requestId])
      if (previous.rows[0]) {
        if (previous.rows[0].request_fingerprint !== fingerprint || previous.rows[0].actor_id !== identity.id) throw new MarketingError('This request ID belongs to another budget proposal.', 409)
        return { proposal: proposalView(previous.rows[0], identity, now()) }
      }
      const target = await providers.readBudget(values.platform, values.targetId)
      if (target.currency !== values.currency) throw new MarketingError(`The provider account uses ${target.currency}. Choose that currency before preparing the budget.`, 409, 'CURRENCY_MISMATCH')
      if (target.amountMicros === requested) throw new MarketingError('The provider already reports this budget amount. No change is needed.', 409, 'NO_CHANGE')
      return transaction(async client => {
        const created = now(), result = await client.query<ProposalRow>(`INSERT INTO public.marketing_budget_proposals(id,request_fingerprint,actor_id,actor_email,platform,account_id,target_id,target,target_fingerprint,requested_micros,status,created_at,expires_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11,$12) RETURNING *`, [values.requestId, fingerprint, identity.id, identity.email, values.platform, target.accountId, target.targetId, JSON.stringify(target), hash(target), requested, created, new Date(created.getTime() + 15 * 60000)])
        await audit(client, identity, 'budget_proposal_prepared', values.requestId, { platform: values.platform, accountId: target.accountId, targetId: target.targetId, currency: target.currency, previousMicros: target.amountMicros, requestedMicros: requested, shared: target.shared })
        return { proposal: proposalView(result.rows[0], identity, now()) }
      })
    } catch (error) { storageError(error) }
  }
  async function finishProposal(identity: Identity, id: string, status: BudgetProposalStatus, message: string) {
    return transaction(async client => {
      const selected = await client.query<ProposalRow>('SELECT * FROM public.marketing_budget_proposals WHERE id=$1 AND actor_id=$2 FOR UPDATE', [id, identity.id])
      const current = selected.rows[0]
      if (!current) throw new MarketingError('Budget proposal not found.', 404)
      // A late executor must not undo a result already established by a later
      // reconciliation. An unknown external write can only be confirmed, never
      // relabelled as a known no-write failure by a stale request.
      if (!['executing', 'unknown'].includes(current.status) || (current.status === 'unknown' && !['unknown', 'completed'].includes(status))) {
        return { proposal: proposalView(current, identity, now()), message: current.result || 'The current saved proposal state was retained.' }
      }
      if (!['completed', 'stale', 'failed', 'unknown'].includes(status)) throw new MarketingError('Invalid budget completion transition.', 409)
      const result = await client.query<ProposalRow>('UPDATE public.marketing_budget_proposals SET status=$1,result=$2,updated_at=NOW() WHERE id=$3 AND actor_id=$4 RETURNING *', [status, message, id, identity.id])
      if (!result.rows[0]) throw new MarketingError('Budget proposal not found.', 404)
      await audit(client, identity, `budget_${status}`, id, { status })
      return { proposal: proposalView(result.rows[0], identity, now()), message }
    })
  }
  async function decideBudget(proposalId: string, decision: 'approve' | 'deny') {
    const identity = await actor()
    if (!/^[0-9a-f-]{36}$/i.test(proposalId) || !['approve', 'deny'].includes(decision)) throw new MarketingError('Choose a valid saved budget decision.')
    const claimed = await transaction(async client => {
      const result = await client.query<ProposalRow>('SELECT * FROM public.marketing_budget_proposals WHERE id=$1 AND actor_id=$2 FOR UPDATE', [proposalId, identity.id]), row = result.rows[0]
      if (!row) throw new MarketingError('Budget proposal not found for this administrator.', 404)
      if ((row.status === 'completed' && decision === 'approve') || (row.status === 'denied' && decision === 'deny')) return { row, execute: false }
      if (row.status !== 'pending') throw new MarketingError('This proposal is no longer pending. Check its result before preparing another budget.', 409)
      const expired = new Date(row.expires_at).getTime() <= now().getTime(), status = expired ? 'expired' : decision === 'deny' ? 'denied' : 'executing'
      const message = expired ? 'The preview expired. No provider change was requested.' : decision === 'deny' ? 'Budget change declined. No provider change was requested.' : 'Budget synchronization started. Reconcile its provider state if the outcome is uncertain.'
      const updated = await client.query<ProposalRow>('UPDATE public.marketing_budget_proposals SET status=$1,result=$2,updated_at=NOW() WHERE id=$3 RETURNING *', [status, message, proposalId])
      await audit(client, identity, `budget_${status}`, proposalId, { status })
      return { row: updated.rows[0], execute: status === 'executing' }
    })
    if (!claimed.execute) return { proposal: proposalView(claimed.row, identity, now()) }
    const row = claimed.row
    let attempted = false
    try {
      const current = await providers.readBudget(row.platform, row.target_id)
      if (hash(current) !== row.target_fingerprint) return await finishProposal(identity, proposalId, 'stale', 'The provider budget changed after the preview. No update was sent; prepare a new preview.')
      attempted = true
      await providers.writeBudget(current, String(row.requested_micros))
      const verified = await providers.readBudget(row.platform, row.target_id)
      if (verified.accountId !== row.account_id || verified.currency !== row.target.currency || verified.amountMicros !== String(row.requested_micros)) return await finishProposal(identity, proposalId, 'unknown', 'The requested budget was sent, but the provider read-back did not confirm the amount. Reconcile before another change.')
      return await finishProposal(identity, proposalId, 'completed', 'The provider now reports the requested budget amount. This changed a budget setting; it did not transfer funds or pay an invoice.')
    } catch (error) {
      // An unconfirmed external write must never be silently replayed after a request/DB failure.
      const status = attempted ? 'unknown' : 'failed'
      const message = attempted ? 'The provider change may have been applied. Check the saved proposal and reconcile its provider amount before another change.' : error instanceof MarketingProviderError ? error.message : 'The provider budget could not be checked. No update was sent.'
      return finishProposal(identity, proposalId, status, message)
    }
  }
  async function reconcileBudget(proposalId: string) {
    const identity = await actor()
    if (!/^[0-9a-f-]{36}$/i.test(proposalId)) throw new MarketingError('Choose a valid saved proposal.')
    try {
      const found = await database.query<ProposalRow>('SELECT * FROM public.marketing_budget_proposals WHERE id=$1 AND actor_id=$2', [proposalId, identity.id]), row = found.rows[0]
      if (!row) throw new MarketingError('Budget proposal not found for this administrator.', 404)
      if (!['executing', 'unknown'].includes(row.status)) return { proposal: proposalView(row, identity, now()) }
      if (row.status === 'executing' && now().getTime() - new Date(row.updated_at).getTime() < 3 * 60000) throw new MarketingError('This budget request may still be running. Wait three minutes from the attempt before reconciliation.', 409, 'BUDGET_IN_PROGRESS')
      const current = await providers.readBudget(row.platform, row.target_id)
      if (current.accountId === row.account_id && current.currency === row.target.currency && current.amountMicros === String(row.requested_micros)) return finishProposal(identity, proposalId, 'completed', 'Reconciliation confirmed that the provider currently reports the requested budget amount. No write was sent by this check.')
      return { proposal: proposalView(row, identity, now()), message: 'The requested amount is not confirmed. Review the budget in the provider dashboard; this check did not send another write.' }
    } catch (error) { storageError(error) }
  }
  /** Called only by the separately authenticated cron route; never exposed to the model. */
  async function runAutoSync() {
    const settings = await database.query('SELECT platform FROM public.marketing_sync_settings WHERE auto_sync=TRUE ORDER BY platform')
    const today = now(), to = today.toISOString().slice(0, 10), from = new Date(today.getTime() - 6 * 86400000).toISOString().slice(0, 10)
    const identity = { id: 'system:marketing-sync', email: 'system:marketing-sync', name: 'Marketing spend scheduler' }
    const results = []
    for (const item of settings.rows) {
      if (!MARKETING_PLATFORMS.includes(item.platform)) continue
      try { results.push({ ok: true, ...await syncSpendFor(identity, item.platform, from, to) }) }
      catch { results.push({ platform: item.platform, ok: false, message: 'Provider spend sync was not confirmed. Review the marketing workspace.' }) }
    }
    return { checkedAt: now().toISOString(), from, to, results }
  }
  return { getOverview, recordEntry, syncSpend, setAutoSync, prepareBudget, decideBudget, reconcileBudget, runAutoSync }
}
export const marketingFinance = createMarketingFinanceService({ database: pool, session: getAdminSession, providers: marketingProviders })
