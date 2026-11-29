'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, RefreshCw, ShieldCheck, Wallet, Receipt, Megaphone } from 'lucide-react'
import { marketingActionSchema, marketingRangeSchema, marketingCurrencySchema, type MarketingBudgetProposal, type MarketingCurrency, type MarketingOverview, type MarketingPlatform } from '@/lib/marketing-policy'

const PLATFORM_LABELS: Record<MarketingPlatform, string> = { google_ads: 'Google Ads', meta_ads: 'Meta Ads' }
const PROPOSAL_LABELS: Record<MarketingBudgetProposal['status'], string> = {
  pending: 'Awaiting your approval', executing: 'Provider update in progress', completed: 'Requested budget confirmed',
  denied: 'Denied', expired: 'Preview expired', stale: 'Provider budget changed; preview stale', failed: 'Update failed', unknown: 'Outcome not confirmed',
}
const button = 'inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50'
const primary = `${button} border-primary bg-primary text-primary-foreground hover:bg-primary/90`
const field = 'mt-1 block w-full rounded-lg border border-input bg-background px-3 py-2 text-sm disabled:opacity-50'
const cell = 'border-b border-border p-3 align-top'
const when = (value: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Not recorded'
const amountText = (amount: string, currency: string) => `${currency} ${amount}`
type Range = { from: string; to: string; page?: number }
type EntryForm = { kind: 'investment' | 'expense'; amount: string; currency: MarketingCurrency; occurredOn: string; platform: 'general' | 'google_ads' | 'meta_ads' | 'justcall' | 'resend'; category: 'advertising' | 'inventory' | 'shipping' | 'software' | 'payroll' | 'other'; description: string; reference: string }
type BudgetForm = { platform: MarketingPlatform; targetId: string; amount: string; currency: MarketingCurrency }
const defaultEntry: EntryForm = { kind: 'investment', amount: '', currency: 'USD', occurredOn: '', platform: 'general', category: 'other', description: '', reference: '' }

class MarketingRequestError extends Error {
  constructor(message: string, readonly uncertain = false) { super(message) }
}
async function request(url: string, init?: RequestInit) {
  // Provider authentication, mutation and read-back can run serially on the server.
  // Allow the API's full 120-second execution window before treating it as unknown.
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 130000)
  const relayAbort = () => controller.abort()
  init?.signal?.addEventListener('abort', relayAbort, { once: true })
  if (init?.signal?.aborted) controller.abort()
  try {
    const response = await fetch(url, { cache: 'no-store', credentials: 'include', ...init, signal: controller.signal })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new MarketingRequestError(typeof data?.error === 'string' ? data.error : `The request failed (HTTP ${response.status}).`, response.status >= 500)
    if (!data || typeof data !== 'object') throw new MarketingRequestError('The server response was not confirmed. Refresh its saved status before retrying.', true)
    return data
  } catch (error) {
    if (error instanceof MarketingRequestError) throw error
    throw new MarketingRequestError('Confirmation was not received. The server may have completed the action. Check the saved status before another action.', true)
  } finally {
    clearTimeout(timeout)
    init?.signal?.removeEventListener('abort', relayAbort)
  }
}
function validOverview(value: unknown): value is MarketingOverview {
  if (!value || typeof value !== 'object') return false
  const row = value as MarketingOverview
  return typeof row.checkedAt === 'string' && Boolean(row.range && typeof row.range.from === 'string' && typeof row.range.to === 'string')
    && Number.isInteger(row.page) && Number.isInteger(row.pageSize) && Number.isInteger(row.totalEntries)
    && Array.isArray(row.entries) && Array.isArray(row.totals) && Array.isArray(row.spend)
    && Array.isArray(row.proposals) && Array.isArray(row.providers) && Array.isArray(row.limitations)
}
function validProposal(value: unknown): value is MarketingBudgetProposal {
  if (!value || typeof value !== 'object') return false
  const proposal = value as MarketingBudgetProposal
  return typeof proposal.id === 'string' && Object.hasOwn(PROPOSAL_LABELS, proposal.status)
    && typeof proposal.previousAmount === 'string' && typeof proposal.requestedAmount === 'string'
    && typeof proposal.expiresAt === 'string' && typeof proposal.canApprove === 'boolean'
    && Boolean(proposal.target && Object.hasOwn(PLATFORM_LABELS, proposal.target.platform) && typeof proposal.target.accountId === 'string'
      && typeof proposal.target.targetId === 'string' && typeof proposal.target.currency === 'string')
}
function safeProviderUrl(value: string | null | undefined) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
      && ['ads.google.com', 'adsmanager.facebook.com', 'business.facebook.com', 'www.facebook.com', 'facebook.com', 'developers.facebook.com', 'developers.google.com', 'app.netlify.com', 'vercel.com'].includes(url.hostname)
      ? url.href : null
  } catch { return null }
}
function ProviderLink({ href, children }: { href?: string; children: React.ReactNode }) {
  const safe = safeProviderUrl(href)
  return safe ? <a href={safe} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary underline">{children}<ArrowUpRight className="size-3" aria-hidden="true" /></a> : null
}
function Totals({ data }: { data: MarketingOverview }) {
  return data.totals.length ? <div className="space-y-3">{data.totals.map(total => <div key={total.currency} className="grid gap-3 sm:grid-cols-3">{[
    { label: 'Recorded investment', amount: total.investmentsRecorded, icon: Wallet },
    { label: 'Manual expense entries', amount: total.manualExpenses, icon: Receipt },
    { label: 'Synced advertising spend', amount: total.syncedAdSpend, icon: Megaphone },
  ].map(({ label, amount, icon: Icon }) => <div key={label} className="rounded-xl border border-border bg-card p-4"><p className="flex items-center gap-2 text-xs text-muted-foreground"><Icon className="size-4" aria-hidden="true" />{label}</p><p className="mt-2 break-all font-mono text-xl font-semibold">{amountText(amount, total.currency)}</p></div>)}</div>)}</div> : <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">No recorded investment, manual expense, or synced spend totals were returned for this date range.</p>
}

export function MarketingClient({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<MarketingOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [clock, setClock] = useState<number | null>(null)
  const [filters, setFilters] = useState({ from: '', to: '' })
  const [entry, setEntry] = useState<EntryForm>({ ...defaultEntry })
  const [budget, setBudget] = useState<BudgetForm>({ platform: 'google_ads', targetId: '', amount: '', currency: 'USD' })
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({})
  const [uncertainProposals, setUncertainProposals] = useState<Record<string, boolean>>({})
  const readSequence = useRef(0)
  const currentRange = useRef<Range | undefined>(undefined)
  const operationInFlight = useRef(false)
  const attempts = useRef<Partial<Record<'record_entry' | 'prepare_budget', { fingerprint: string; payload: Record<string, unknown> }>>>({})

  const loadOverview = useCallback(async (range?: Range, signal?: AbortSignal, confirmSavedStatus = false) => {
    const sequence = ++readSequence.current
    setLoading(true); setError('')
    try {
      const params = range ? `?${new URLSearchParams({ from: range.from, to: range.to, page: String(range.page ?? 1) })}` : ''
      const result = await request(`/api/admin/marketing${params}`, { signal })
      if (!validOverview(result) || !result.proposals.every(validProposal)) throw new Error('The marketing report could not be verified. No totals or budget outcomes are being inferred.')
      if (sequence === readSequence.current && !signal?.aborted) {
        setData(result); currentRange.current = { ...result.range, page: result.page }
        setFilters(current => current.from && current.to ? current : result.range)
        setEntry(current => current.occurredOn ? current : { ...current, occurredOn: result.range.to })
        if (confirmSavedStatus) { setUncertainProposals({}); setReviewed({}) }
      }
    } catch (failure) {
      if (sequence === readSequence.current && !signal?.aborted) setError(failure instanceof Error ? failure.message : 'Marketing records are unavailable.')
    } finally {
      if (sequence === readSequence.current && !signal?.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    setClock(Date.now())
    const clockInterval = setInterval(() => setClock(Date.now()), 15000)
    const controller = new AbortController()
    void loadOverview(undefined, controller.signal)
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && !operationInFlight.current) void loadOverview(currentRange.current)
    }, 60000)
    return () => { controller.abort(); clearInterval(interval); clearInterval(clockInterval) }
  }, [loadOverview])

  function rememberedPayload(action: 'record_entry' | 'prepare_budget', values: Record<string, unknown>) {
    const fingerprint = JSON.stringify(values)
    const previous = attempts.current[action]
    if (previous?.fingerprint === fingerprint) return previous.payload
    const payload = { action, requestId: crypto.randomUUID(), ...values }
    attempts.current[action] = { fingerprint, payload }
    return payload
  }
  function adoptProposal(proposal: MarketingBudgetProposal) {
    setData(current => current ? { ...current, proposals: [proposal, ...current.proposals.filter(row => row.id !== proposal.id)].slice(0, 20) } : current)
  }
  async function perform(payload: Record<string, unknown>) {
    if (operationInFlight.current) return
    const parsed = marketingActionSchema.safeParse(payload)
    if (!parsed.success) { setActionError(parsed.error.issues[0]?.message ?? 'Review the required fields.'); return }
    operationInFlight.current = true; setBusy(String(payload.action)); setActionError(''); setNotice('')
    try {
      const result = await request('/api/admin/marketing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parsed.data) })
      if (payload.action === 'record_entry') {
        if (!result.entry || typeof result.entry.id !== 'string' || typeof result.entry.amount !== 'string') throw new MarketingRequestError('The ledger entry was not confirmed. Retrying unchanged fields reuses its original request ID.', true)
        delete attempts.current.record_entry
        setEntry(current => ({ ...current, amount: '', description: '', reference: '' }))
        setNotice(`Ledger entry saved: ${amountText(result.entry.amount, result.entry.currency)}. ${result.message ?? ''}`)
      } else if (payload.action === 'prepare_budget' || payload.action === 'decide_budget' || payload.action === 'reconcile_budget') {
        if (!validProposal(result.proposal)
          || (payload.proposalId && result.proposal.id !== payload.proposalId)
          || (payload.action === 'prepare_budget' && (result.proposal.target.platform !== payload.platform || result.proposal.target.targetId !== payload.targetId))) {
          throw new MarketingRequestError('The saved budget result could not be verified. Refresh the saved proposal before any further decision.', true)
        }
        const confirmedProposal: MarketingBudgetProposal = result.proposal
        if (payload.action === 'prepare_budget') delete attempts.current.prepare_budget
        adoptProposal(confirmedProposal)
        setReviewed(current => ({ ...current, [confirmedProposal.id]: false }))
        setUncertainProposals(current => ({ ...current, [confirmedProposal.id]: false }))
        setNotice(`${PROPOSAL_LABELS[confirmedProposal.status]}. ${result.message ?? confirmedProposal.result ?? 'Review the saved proposal below.'}`)
      } else if (payload.action === 'set_auto_sync') {
        if (result.platform !== payload.platform || result.enabled !== payload.enabled || typeof result.message !== 'string') throw new MarketingRequestError('Automatic sync setting was not confirmed. Refresh its saved state.', true)
        setNotice(result.message)
      } else {
        if (result.platform !== payload.platform || typeof result.checkedAt !== 'string' || !Number.isInteger(result.daysReturned) || typeof result.message !== 'string') throw new MarketingRequestError('Provider spend sync was not confirmed. Refresh its saved result.', true)
        setNotice(result.message)
      }
      await loadOverview(currentRange.current)
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : 'The marketing action was not confirmed.')
      if (payload.action === 'decide_budget' || payload.action === 'reconcile_budget') {
        setUncertainProposals(current => ({ ...current, [String(payload.proposalId)]: true }))
        setReviewed(current => ({ ...current, [String(payload.proposalId)]: false }))
      }
    } finally { operationInFlight.current = false; setBusy(null) }
  }
  function decide(proposal: MarketingBudgetProposal, decision: 'approve' | 'deny') {
    if (uncertainProposals[proposal.id] || !proposal.canApprove || proposal.status !== 'pending') return
    if (clock === null || Date.parse(proposal.expiresAt) <= clock) { setActionError('This preview has expired. Refresh the report and prepare a new budget preview.'); return }
    if (decision === 'approve' && !reviewed[proposal.id]) { setActionError('Review and confirm the exact saved budget details first.'); return }
    void perform({ action: 'decide_budget', proposalId: proposal.id, decision })
  }
  function reconcile(proposal: MarketingBudgetProposal) {
    if (clock === null || (proposal.reconcileAfter && Date.parse(proposal.reconcileAfter) > clock)) {
      setActionError(`This request may still be running. Read-only reconciliation is available after ${when(proposal.reconcileAfter)}.`)
      return
    }
    void perform({ action: 'reconcile_budget', proposalId: proposal.id })
  }
  function selectRange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const parsed = marketingRangeSchema.safeParse(filters)
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? 'Choose a valid range of up to 31 days.'); return }
    void loadOverview({ ...parsed.data, page: 1 })
  }

  if (compact) return (
    <section aria-labelledby="marketing-summary-heading" className="space-y-3 rounded-xl border border-border bg-muted/10 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="marketing-summary-heading" className="text-xl font-semibold">Investment, expenses & advertising</h2><Link href="/admin/marketing" className="text-sm font-medium text-primary underline">Open budgets & ledger →</Link></div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {loading && !data ? <p role="status" className="text-sm text-muted-foreground">Reading recorded marketing totals…</p> : null}
      {data ? <><Totals data={data} /><p className="text-xs leading-5 text-muted-foreground">{data.range.from} through {data.range.to} · checked {when(data.checkedAt)}. Manual expenses and synced ad spend remain separate to support reconciliation. This report refreshes every minute while visible.</p><div className="flex flex-wrap gap-4 text-xs text-muted-foreground">{data.providers.map(provider => <p key={provider.platform}>{PLATFORM_LABELS[provider.platform]}: last sync {when(provider.lastSyncAt)} · {provider.lastSyncStatus ?? 'Not checked'} · daily background sync {provider.autoSync ? 'enabled' : 'disabled'}</p>)}</div></> : null}
    </section>
  )

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold">Marketing budgets & expenses</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Record investment and expenses, synchronize actual advertising spend, and review changes to existing Google Ads or Meta budgets. Payments remain in the provider's billing system.</p></div><button type="button" className={button} disabled={loading || Boolean(busy)} onClick={() => void loadOverview(currentRange.current, undefined, true)}><RefreshCw className="size-4" aria-hidden="true" />Refresh saved status</button></header>
      <form aria-label="Marketing report date range" className="flex flex-wrap items-end gap-3" onSubmit={selectRange}><label className="text-xs font-medium">From<input className={field} type="date" value={filters.from} required onChange={event => setFilters(current => ({ ...current, from: event.target.value }))} /></label><label className="text-xs font-medium">Through<input className={field} type="date" value={filters.to} required onChange={event => setFilters(current => ({ ...current, to: event.target.value }))} /></label><button type="submit" className={button} disabled={loading || Boolean(busy)}>Apply date range</button><p className="text-xs text-muted-foreground">Maximum 31 days. Provider spend rows retain each advertising account's time zone.</p></form>
      {error ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{error}{data ? ' Visible figures are from the last verified report.' : ' No totals could be confirmed.'}</p> : null}
      {actionError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{actionError}</p> : null}
      {notice ? <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm">{notice}</p> : null}
      {busy ? <p role="status" className="text-sm text-muted-foreground">Waiting for confirmation… Provider budget checks can take up to two minutes. This action cannot be submitted again while it is running.</p> : loading ? <p role="status" className="text-sm text-muted-foreground">Reading saved marketing records…</p> : null}
      {data ? <>
        <Totals data={data} />
        <p className="text-xs leading-5 text-muted-foreground">Report period {data.range.from} through {data.range.to} · checked {when(data.checkedAt)}. Recorded investment, manual expenses, and provider ad spend are separate measures. Reconcile overlapping advertising invoices before combining them; these figures do not calculate profit or transfer funds. The saved report refreshes every minute while this tab is visible.</p>
        {data.limitations.length ? <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-muted-foreground">{data.limitations.map((limitation, index) => <li key={index}>{limitation}</li>)}</ul> : null}
        <section aria-labelledby="marketing-connections"><h2 id="marketing-connections" className="mb-3 text-lg font-semibold">Platform connections & spend sync</h2><div className="grid gap-4 lg:grid-cols-2">{data.providers.map(provider => <article key={provider.platform} className="rounded-xl border border-border bg-card p-5"><h3 className="font-semibold">{PLATFORM_LABELS[provider.platform]}</h3><p className="mt-1 text-xs text-muted-foreground">{provider.configured ? 'Configuration present; provider access is verified only by a successful operation.' : 'Configuration incomplete.'}</p><p className="mt-3 break-all text-sm">Configured account: <span className="font-mono">{provider.accountId ?? 'Not configured'}</span></p><ul className="mt-3 space-y-1 text-xs text-muted-foreground">{provider.credentials.map(item => <li key={item.name}><code>{item.name}</code> · {item.set ? 'Present' : 'Missing'}</li>)}</ul><div className="mt-3 space-y-1 rounded-lg bg-muted/30 p-3 text-xs"><p>Last sync: {when(provider.lastSyncAt)}</p><p>Status: {provider.lastSyncStatus ?? 'Not checked'}</p>{provider.lastSyncMessage ? <p>{provider.lastSyncMessage}</p> : null}<p>Daily background spend sync: <strong>{provider.autoSync ? 'Enabled' : 'Disabled'}</strong></p></div><div className="mt-4 flex flex-wrap gap-2"><button type="button" className={button} disabled={Boolean(busy) || !provider.configured || Boolean(error)} onClick={() => void perform({ action: 'sync_spend', platform: provider.platform, from: data.range.from, to: data.range.to })}>Sync spend for this range</button><button type="button" className={button} disabled={Boolean(busy) || (!provider.autoSync && !provider.configured) || Boolean(error)} onClick={() => void perform({ action: 'set_auto_sync', platform: provider.platform, enabled: !provider.autoSync })}>{provider.autoSync ? 'Disable' : 'Enable'} daily spend sync</button></div><p className="mt-3 text-xs leading-5 text-muted-foreground">Daily sync reads advertising spend when enabled and deployed. Budget changes always require a separate saved preview and approval.</p><div className="mt-4 flex flex-wrap gap-4"><ProviderLink href={provider.dashboardUrl}>Provider dashboard & billing</ProviderLink><ProviderLink href={provider.setupUrl}>Protected configuration</ProviderLink></div></article>)}</div></section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="record-ledger-heading"><h2 id="record-ledger-heading" className="font-semibold">Record investment or expense</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Record a real transaction or allocation with its date and reference. This creates an accounting note in this ledger; payments are handled separately.</p><form aria-label="Record investment or expense" className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); void perform(rememberedPayload('record_entry', entry)) }}><fieldset disabled={Boolean(busy) || Boolean(error)} className="space-y-3"><legend className="sr-only">Ledger entry</legend><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Entry type<select name="entryKind" className={field} value={entry.kind} onChange={event => setEntry(current => ({ ...current, kind: event.target.value as EntryForm['kind'] }))}><option value="investment">Investment</option><option value="expense">Expense</option></select></label><label className="text-sm">Transaction date<input name="occurredOn" type="date" className={field} value={entry.occurredOn} required onChange={event => setEntry(current => ({ ...current, occurredOn: event.target.value }))} /></label><label className="text-sm">Amount<input name="entryAmount" inputMode="decimal" className={field} pattern="[0-9]+([.][0-9]{1,6})?" value={entry.amount} placeholder="0.00" required onChange={event => setEntry(current => ({ ...current, amount: event.target.value }))} /></label><label className="text-sm">Currency<select name="entryCurrency" className={field} value={entry.currency} onChange={event => setEntry(current => ({ ...current, currency: event.target.value as MarketingCurrency }))}>{marketingCurrencySchema.options.map(currency => <option key={currency} value={currency}>{currency}</option>)}</select></label><label className="text-sm">Platform<select name="entryPlatform" className={field} value={entry.platform} onChange={event => setEntry(current => ({ ...current, platform: event.target.value as EntryForm['platform'] }))}>{['general', 'google_ads', 'meta_ads', 'justcall', 'resend'].map(platform => <option key={platform} value={platform}>{platform.replaceAll('_', ' ')}</option>)}</select></label><label className="text-sm">Category<select name="category" className={field} value={entry.category} onChange={event => setEntry(current => ({ ...current, category: event.target.value as EntryForm['category'] }))}>{['advertising', 'inventory', 'shipping', 'software', 'payroll', 'other'].map(category => <option key={category} value={category}>{category}</option>)}</select></label></div><label className="block text-sm">Description<input name="entryDescription" className={field} maxLength={240} value={entry.description} required onChange={event => setEntry(current => ({ ...current, description: event.target.value }))} /></label><label className="block text-sm">Payment / invoice reference <span className="text-muted-foreground">(optional)</span><input name="entryReference" className={field} maxLength={120} value={entry.reference} onChange={event => setEntry(current => ({ ...current, reference: event.target.value }))} /></label></fieldset><button type="submit" className={primary} disabled={Boolean(busy) || Boolean(error)}>Record ledger entry</button><p className="text-xs text-muted-foreground">After an uncertain response, retrying unchanged fields checks the same request instead of creating a duplicate entry.</p></form></section>
          <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="prepare-budget-heading"><h2 id="prepare-budget-heading" className="font-semibold">Prepare a platform budget change</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Read the current daily budget for an existing target in the configured account. The saved preview shows its current amount, requested amount and shared impact before approval.</p><form aria-label="Prepare platform budget change" className="mt-4 space-y-3" onSubmit={event => { event.preventDefault(); void perform(rememberedPayload('prepare_budget', budget)) }}><fieldset disabled={Boolean(busy) || Boolean(error)} className="space-y-3"><legend className="sr-only">Budget preview request</legend><label className="block text-sm">Advertising platform<select name="budgetPlatform" className={field} value={budget.platform} onChange={event => setBudget(current => ({ ...current, platform: event.target.value as MarketingPlatform, targetId: '' }))}>{Object.entries(PLATFORM_LABELS).map(([platform, label]) => <option key={platform} value={platform}>{label}</option>)}</select></label><label className="block text-sm">{budget.platform === 'google_ads' ? 'Existing Google campaign budget ID' : 'Existing Meta ad set ID'}<input name="budgetTarget" className={field} inputMode="numeric" pattern="[1-9][0-9]{0,29}" maxLength={30} value={budget.targetId} required onChange={event => setBudget(current => ({ ...current, targetId: event.target.value }))} /></label><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Requested daily budget<input name="budgetAmount" className={field} inputMode="decimal" pattern="[0-9]+([.][0-9]{1,6})?" value={budget.amount} required onChange={event => setBudget(current => ({ ...current, amount: event.target.value }))} /></label><label className="text-sm">Account currency<select name="budgetCurrency" className={field} value={budget.currency} onChange={event => setBudget(current => ({ ...current, currency: event.target.value as MarketingCurrency }))}>{marketingCurrencySchema.options.map(currency => <option key={currency} value={currency}>{currency}</option>)}</select></label></div><p className="text-xs text-muted-foreground">The server verifies the configured account, target, and currency. Enter no card details, API keys, or account passwords.</p></fieldset><button type="submit" className={button} disabled={Boolean(busy) || Boolean(error)}><ShieldCheck className="size-4" aria-hidden="true" />Read current budget & prepare review</button></form></section>
        </div>

        <section aria-labelledby="saved-budget-previews"><h2 id="saved-budget-previews" className="text-lg font-semibold">Saved budget previews & outcomes</h2><p className="mt-1 text-xs text-muted-foreground">Latest 20 proposals. Only the creator can approve their pending preview. An unconfirmed outcome requires a status check, not another budget write.</p>{data.proposals.length ? <div className="mt-4 grid gap-4 lg:grid-cols-2">{data.proposals.map(proposal => <article key={proposal.id} className="space-y-3 rounded-xl border border-border bg-card p-5"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{proposal.target.name}</h3><p className="mt-1 text-xs text-muted-foreground">{PLATFORM_LABELS[proposal.target.platform]}</p></div><span className={`rounded px-2 py-1 text-xs ${proposal.status === 'completed' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-muted'}`}>{PROPOSAL_LABELS[proposal.status]}</span></div><dl className="grid gap-3 text-sm sm:grid-cols-2">{[['Account', proposal.target.accountId], ['Target ID', proposal.target.targetId], ['Current daily budget at preview', amountText(proposal.previousAmount, proposal.target.currency)], ['Requested daily budget', amountText(proposal.requestedAmount, proposal.target.currency)], ['Account time zone', proposal.target.timeZone], ['Target state', proposal.target.state]].map(([label, value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 break-all font-medium">{value}</dd></div>)}</dl><p className="rounded-lg bg-muted/30 p-3 text-xs leading-5">{proposal.target.shared ? `Shared budget. Affected campaign count: ${proposal.target.affectedCount === null ? 'not confirmed by provider' : proposal.target.affectedCount}. Approval changes this shared budget for every campaign that uses it.` : 'The provider reported this target as not using a shared budget.'}</p><p className="text-xs text-muted-foreground">Prepared by {proposal.actorEmail} · {when(proposal.createdAt)}<br />Preview expires {when(proposal.expiresAt)}</p>{proposal.result ? <p role={['failed', 'unknown', 'stale'].includes(proposal.status) ? 'alert' : 'status'} className="whitespace-pre-wrap break-words text-sm">{proposal.result}</p> : null}{uncertainProposals[proposal.id] ? <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs"><p>Confirmation was not received. Refresh the saved proposal status before another decision.</p><button type="button" className={`${button} mt-2`} disabled={Boolean(busy)} onClick={() => void loadOverview(currentRange.current, undefined, true)}>Refresh saved status</button></div> : null}
          {proposal.status === 'pending' && proposal.canApprove ? <><label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" disabled={Boolean(busy) || uncertainProposals[proposal.id]} checked={Boolean(reviewed[proposal.id])} onChange={event => setReviewed(current => ({ ...current, [proposal.id]: event.target.checked }))} /><span>I reviewed this account, target, daily amount, currency, and shared-budget impact.</span></label><div className="flex flex-wrap gap-2"><button type="button" className={primary} disabled={Boolean(busy) || !reviewed[proposal.id] || uncertainProposals[proposal.id]} onClick={() => decide(proposal, 'approve')}>Approve this exact daily budget</button><button type="button" className={button} disabled={Boolean(busy) || uncertainProposals[proposal.id]} onClick={() => decide(proposal, 'deny')}>Deny preview</button></div></> : null}
          {proposal.status === 'unknown' || proposal.status === 'executing' ? <div className="space-y-2"><p className="text-xs text-muted-foreground">{proposal.reconcileAfter ? `Read-only reconciliation is available after ${when(proposal.reconcileAfter)}.` : 'Check the current provider amount to resolve this outcome.'} Reconciliation sends no budget update.</p><button type="button" className={button} disabled={Boolean(busy)} onClick={() => reconcile(proposal)}>Reconcile with provider · read only</button></div> : null}<p className="break-all font-mono text-[10px] text-muted-foreground">Proposal {proposal.id}</p></article>)}</div> : <p className="mt-3 rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">No saved budget proposals were returned.</p>}</section>

        <section aria-labelledby="ledger-index"><h2 id="ledger-index" className="mb-3 text-lg font-semibold">Investment & expense ledger</h2>{data.entries.length ? <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[1100px] text-left text-xs"><caption className="sr-only">Recorded investment and manual expenses for the selected dates</caption><thead className="bg-muted/40"><tr>{['Transaction date', 'Kind', 'Amount', 'Platform', 'Category', 'Description', 'Reference', 'Recorded by', 'Recorded at'].map(label => <th key={label} scope="col" className={`${cell} font-semibold`}>{label}</th>)}</tr></thead><tbody>{data.entries.map(row => <tr key={row.id}><td className={cell}>{row.occurredOn}</td><td className={cell}>{row.kind}</td><td className={`${cell} whitespace-nowrap font-mono`}>{amountText(row.amount, row.currency)}</td><td className={cell}>{row.platform.replaceAll('_', ' ')}</td><td className={cell}>{row.category}</td><td className={`${cell} max-w-xs break-words`}>{row.description}</td><td className={`${cell} break-all`}>{row.reference || '—'}</td><td className={cell}>{row.actorName}</td><td className={`${cell} whitespace-nowrap`}>{when(row.createdAt)}</td></tr>)}</tbody></table></div> : <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">No manual ledger entries were returned for this range.</p>}<div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground"><p>{data.totalEntries} matching entries · Page {data.page} · {data.pageSize} per page</p><div className="flex gap-2"><button type="button" className={button} disabled={loading || Boolean(busy) || data.page <= 1} onClick={() => void loadOverview({ ...data.range, page: data.page - 1 })}>Previous</button><button type="button" className={button} disabled={loading || Boolean(busy) || data.page * data.pageSize >= data.totalEntries} onClick={() => void loadOverview({ ...data.range, page: data.page + 1 })}>Next</button></div></div></section>
        <section aria-labelledby="synced-spend-index"><h2 id="synced-spend-index" className="mb-3 text-lg font-semibold">Synced platform spend</h2>{data.spend.length ? <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[850px] text-left text-xs"><caption className="sr-only">Daily advertising spend returned by the configured provider accounts</caption><thead className="bg-muted/40"><tr>{['Platform', 'Account', 'Provider date', 'Spend', 'Account time zone', 'Last synchronized'].map(label => <th key={label} scope="col" className={`${cell} font-semibold`}>{label}</th>)}</tr></thead><tbody>{data.spend.map(row => <tr key={`${row.platform}:${row.accountId}:${row.day}:${row.currency}`}><td className={cell}>{PLATFORM_LABELS[row.platform]}</td><td className={`${cell} font-mono`}>{row.accountId}</td><td className={cell}>{row.day}</td><td className={`${cell} whitespace-nowrap font-mono`}>{amountText(row.amount, row.currency)}</td><td className={cell}>{row.timeZone}</td><td className={`${cell} whitespace-nowrap`}>{when(row.syncedAt)}</td></tr>)}</tbody></table></div> : <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">No provider spend records are saved for this range. Use Sync spend to request actual provider data.</p>}</section>
        <nav aria-label="Related marketing workspaces" className="flex flex-wrap gap-4 text-sm"><Link href="/admin/merchant" className="text-primary underline">Google Merchant feed</Link><Link href="/admin/marketing/reviews" className="text-primary underline">Reviews</Link><Link href="/admin/marketing/social" className="text-primary underline">Social accounts</Link><Link href="/admin/communications" className="text-primary underline">Phone & email</Link></nav>
      </> : null}
    </div>
  )
}
