'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { ExternalLink, Loader2, Mail, Phone, RefreshCw } from 'lucide-react'
import type {
  CallIndexItem, CommunicationsConfiguration, CommunicationsIndex, CommunicationsSection,
  EmailDomainItem, EmailIndexItem,
} from '@/lib/communications-policy'

const SECTIONS: { key: CommunicationsSection; label: string; action: string; description: string }[] = [
  { key: 'calls', label: 'Phone calls', action: 'Load / check calls', description: 'Recent JustCall call metadata, limited to the provider-supported recent history.' },
  { key: 'sent', label: 'Sent email', action: 'Load sent email', description: 'Email records exposed by the configured Resend account. This is not a Gmail or IMAP mailbox.' },
  { key: 'received', label: 'Received email', action: 'Load received email', description: 'Available only after Resend receiving is configured and enabled for this application.' },
  { key: 'domains', label: 'Sender domains', action: 'Check sender domains', description: 'Domain verification and sending/receiving capability reported by Resend.' },
]
const STATUS_LABELS: Record<CommunicationsIndex['status'], string> = {
  ready: 'Checked successfully', not_configured: 'Not configured', not_enabled: 'Not enabled',
  forbidden: 'Provider access denied', rate_limited: 'Provider rate limit', unavailable: 'Check unavailable',
}
type Snapshot = { data: CommunicationsIndex; history: (string | undefined)[] }
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50'
const cellClass = 'border-b border-border p-3 align-top last:border-0'

function shown(value: unknown) { return value === null || value === undefined || value === '' ? '—' : String(value) }
function when(value: string | null | undefined) {
  if (!value) return 'Not provided'
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Invalid provider timestamp'
}
function safeSetupLink(value: string | undefined) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
      && ['vercel.com', 'app.netlify.com', 'justcall.io', 'app.justcall.io', 'developer.justcall.io', 'resend.com', 'www.resend.com'].includes(url.hostname)
      ? url.href : null
  } catch { return null }
}
function ProviderLink({ href, children }: { href?: string; children: React.ReactNode }) {
  const safe = safeSetupLink(href)
  return safe ? <a href={safe} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-primary underline">{children}<ExternalLink className="size-3" aria-hidden="true" /></a> : null
}
function validConfiguration(value: unknown): value is CommunicationsConfiguration {
  if (!value || typeof value !== 'object') return false
  const data = value as CommunicationsConfiguration
  return Boolean(data.justcall && data.email && typeof data.checkedAt === 'string'
    && typeof data.justcall.configured === 'boolean' && typeof data.email.configured === 'boolean'
    && typeof data.email.receivingEnabled === 'boolean' && data.email.provider === 'Resend'
    && Array.isArray(data.justcall.credentials) && Array.isArray(data.email.credentials)
    && [...data.justcall.credentials, ...data.email.credentials].every(row => typeof row?.name === 'string' && typeof row?.set === 'boolean'))
}
function validIndex(value: unknown, section: CommunicationsSection): value is CommunicationsIndex {
  if (!value || typeof value !== 'object') return false
  const data = value as CommunicationsIndex
  return data.section === section && Object.hasOwn(STATUS_LABELS, data.status)
    && typeof data.checkedAt === 'string' && typeof data.message === 'string'
    && typeof data.pageSize === 'number' && Array.isArray(data.limitations) && data.limitations.every(item => typeof item === 'string')
    && (data.nextCursor === null || typeof data.nextCursor === 'string')
    && (data.hasMore === null || typeof data.hasMore === 'boolean')
    && (data.status === 'ready' ? Array.isArray(data.items) && data.items.every(row => row && typeof row.id === 'string') : data.items === null)
}
async function request(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: 'no-store', credentials: 'include', ...init })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : `The request failed (HTTP ${response.status}).`)
  return data
}

function IndexTable({ section, data }: { section: CommunicationsSection; data: CommunicationsIndex }) {
  const headers = section === 'calls'
    ? ['Date / time', 'Contact', 'Agent', 'Phone line', 'Direction', 'Outcome', 'Disposition', 'Duration', 'Call ID']
    : section === 'domains'
      ? ['Domain', 'Status', 'Sending', 'Receiving', 'Matches configured sender', 'Domain ID']
      : ['Created', 'From', 'To', 'Subject', 'Last event', 'Email ID']
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-[1050px] text-left text-xs">
        <caption className="sr-only">{SECTIONS.find(item => item.key === section)?.label} returned by the provider for this page</caption>
        <thead className="bg-muted/40"><tr>{headers.map(label => <th key={label} scope="col" className="border-b border-border p-3 font-semibold">{label}</th>)}</tr></thead>
        <tbody>
          {data.items?.map(item => section === 'calls' ? (() => {
            const row = item as CallIndexItem
            return <tr key={row.id}>
              <td className={`${cellClass} whitespace-nowrap`}>{when(row.dateTimeUtc)}</td>
              <td className={cellClass}><span className="block font-medium">{shown(row.contactName)}</span><span className="block whitespace-nowrap text-muted-foreground">{shown(row.contactNumber)}</span></td>
              <td className={cellClass}><span className="block">{shown(row.agentName)}</span><span className="block text-muted-foreground">{shown(row.agentId)}</span></td>
              <td className={`${cellClass} whitespace-nowrap`}>{shown(row.lineNumber)}</td>
              <td className={cellClass}>{shown(row.direction)}</td><td className={cellClass}>{shown(row.outcome)}</td><td className={cellClass}>{shown(row.disposition)}</td>
              <td className={`${cellClass} whitespace-nowrap`}>{row.durationSeconds == null ? 'Not provided' : `${row.durationSeconds} sec`}</td>
              <td className={`${cellClass} break-all font-mono`}>{row.id}</td>
            </tr>
          })() : section === 'domains' ? (() => {
            const row = item as EmailDomainItem
            return <tr key={row.id}><th scope="row" className={`${cellClass} font-medium`}>{shown(row.name)}</th><td className={cellClass}>{shown(row.status)}</td><td className={cellClass}>{shown(row.sending)}</td><td className={cellClass}>{shown(row.receiving)}</td><td className={cellClass}>{row.matchesSender ? 'Yes' : 'No'}</td><td className={`${cellClass} break-all font-mono`}>{row.id}</td></tr>
          })() : (() => {
            const row = item as EmailIndexItem
            return <tr key={row.id}><td className={`${cellClass} whitespace-nowrap`}>{when(row.createdAt)}</td><td className={`${cellClass} max-w-xs break-all`}>{shown(row.from)}</td><td className={`${cellClass} max-w-xs break-all`}>{Array.isArray(row.to) && row.to.length ? row.to.join(', ') : 'Not provided'}</td><td className={`${cellClass} min-w-64 whitespace-pre-wrap break-words`}>{shown(row.subject)}</td><td className={cellClass}>{shown(row.lastEvent)}</td><td className={`${cellClass} break-all font-mono`}>{row.id}</td></tr>
          })())}
        </tbody>
      </table>
    </div>
  )
}

export function CommunicationsClient() {
  const [configuration, setConfiguration] = useState<CommunicationsConfiguration | null>(null)
  const [configurationError, setConfigurationError] = useState('')
  const [configLoading, setConfigLoading] = useState(true)
  const [activeSection, setActiveSection] = useState<CommunicationsSection>('calls')
  const [snapshots, setSnapshots] = useState<Partial<Record<CommunicationsSection, Snapshot>>>({})
  const [errors, setErrors] = useState<Partial<Record<CommunicationsSection, string>>>({})
  const [busy, setBusy] = useState<CommunicationsSection | null>(null)
  const operationInFlight = useRef(false)

  const loadConfiguration = useCallback(async (signal?: AbortSignal) => {
    setConfigLoading(true)
    setConfigurationError('')
    try {
      const data = await request('/api/admin/communications', { signal })
      if (!validConfiguration(data)) throw new Error('Configuration metadata could not be verified.')
      if (!signal?.aborted) setConfiguration(data)
    } catch (error) {
      if (!signal?.aborted) setConfigurationError(error instanceof Error ? error.message : 'Configuration could not be loaded.')
    } finally {
      if (!signal?.aborted) setConfigLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void loadConfiguration(controller.signal)
    return () => controller.abort()
  }, [loadConfiguration])

  async function readSection(section: CommunicationsSection, history: (string | undefined)[] = [undefined]) {
    if (operationInFlight.current) return
    operationInFlight.current = true
    setActiveSection(section)
    setBusy(section)
    setErrors(current => ({ ...current, [section]: undefined }))
    try {
      const cursor = history[history.length - 1]
      const data = await request('/api/admin/communications', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section, ...(cursor ? { cursor } : {}) }),
      })
      if (!validIndex(data, section)) throw new Error('The provider result could not be verified. No records are being presented as a successful check.')
      setSnapshots(current => ({ ...current, [section]: { data, history } }))
    } catch (error) {
      setSnapshots(current => ({ ...current, [section]: undefined }))
      setErrors(current => ({ ...current, [section]: error instanceof Error ? error.message : 'The check failed. Try again when the provider is available.' }))
    } finally {
      operationInFlight.current = false
      setBusy(null)
    }
  }

  const current = snapshots[activeSection]
  const section = SECTIONS.find(item => item.key === activeSection)!
  const checked = current?.data
  const canNext = checked?.status === 'ready' && Boolean(checked.nextCursor) && checked.hasMore !== false && !current?.history.includes(checked.nextCursor ?? undefined)
  const controlsDisabled = Boolean(busy) || configLoading || !configuration || Boolean(configurationError)

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="text-2xl font-bold">Phone & email</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Check JustCall and Resend configuration, then load their recent records. These controls read provider metadata; they do not place calls, send emails, or start automatic outreach.</p></div>
        <button type="button" className={buttonClass} disabled={configLoading || Boolean(busy)} onClick={() => void loadConfiguration()}><RefreshCw className="size-4" aria-hidden="true" />Refresh configuration</button>
      </header>
      {configLoading ? <p role="status" className="text-sm text-muted-foreground">Checking configuration presence…</p> : null}
      {configurationError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{configurationError} Connection checks are unavailable until configuration metadata can be loaded.</p> : null}
      {configuration ? (
        <>
          <p className="text-xs text-muted-foreground">Configuration presence checked {when(configuration.checkedAt)}. A configured key has not been tested until a provider operation succeeds.</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="phone-provider">
              <div className="flex items-center gap-3"><span className="rounded-lg bg-primary/10 p-2 text-primary"><Phone className="size-5" aria-hidden="true" /></span><div><h2 id="phone-provider" className="font-semibold">JustCall phone line</h2><p className="mt-1 text-xs text-muted-foreground">{configuration.justcall.configured ? 'Credentials present · connection untested until checked' : 'Configuration incomplete'}</p></div></div>
              <ul className="my-4 space-y-2 text-xs">{configuration.justcall.credentials.map(row => <li key={row.name} className="flex flex-wrap justify-between gap-2"><code>{row.name}</code><span>{row.set ? 'Present' : 'Missing'}</span></li>)}</ul>
              <p className="text-xs leading-5 text-muted-foreground">Load a recent call index to verify read access. Only provider-reported agent, contact, outcome, line, time and duration fields are shown.</p>
              <div className="mt-4 flex flex-wrap gap-4"><ProviderLink href={configuration.justcall.dashboardUrl}>JustCall dashboard</ProviderLink><ProviderLink href={configuration.justcall.credentialsUrl}>API credentials</ProviderLink><ProviderLink href={configuration.justcall.docsUrl}>Provider setup guide</ProviderLink></div>
              <button type="button" className={`${buttonClass} mt-4`} disabled={controlsDisabled} onClick={() => void readSection('calls')}>Load / check calls</button>
            </section>
            <section className="rounded-xl border border-border bg-card p-5" aria-labelledby="email-provider">
              <div className="flex items-center gap-3"><span className="rounded-lg bg-primary/10 p-2 text-primary"><Mail className="size-5" aria-hidden="true" /></span><div><h2 id="email-provider" className="font-semibold">Resend email</h2><p className="mt-1 text-xs text-muted-foreground">{configuration.email.configured ? 'Credentials present · provider access untested until checked' : 'Configuration incomplete'}</p></div></div>
              <ul className="my-4 space-y-2 text-xs">{configuration.email.credentials.map(row => <li key={row.name} className="flex flex-wrap justify-between gap-2"><code>{row.name}</code><span>{row.set ? 'Present' : 'Missing'}</span></li>)}</ul>
              <dl className="space-y-2 text-xs"><div><dt className="font-medium">Configured sender</dt><dd className="mt-1 break-all text-muted-foreground">{configuration.email.sender ?? 'Not configured'} · {configuration.email.senderMode === 'custom' ? 'Custom sender; domain verification untested' : configuration.email.senderMode === 'test' ? 'Test sender' : 'Invalid sender configuration'}</dd></div><div><dt className="font-medium">Receiving</dt><dd className="mt-1 text-muted-foreground">{configuration.email.receivingEnabled ? 'Enabled in application configuration; provider receiving setup still requires checking.' : 'Not enabled. Requires Resend receiving configuration and RESEND_RECEIVING_ENABLED=true.'}</dd></div></dl>
              <div className="mt-4 flex flex-wrap gap-4"><ProviderLink href={configuration.email.dashboardUrl}>Resend dashboard</ProviderLink><ProviderLink href={configuration.email.domainsUrl}>Sending / receiving domains</ProviderLink><ProviderLink href={configuration.email.docsUrl}>Provider setup guide</ProviderLink></div>
              <button type="button" className={`${buttonClass} mt-4`} disabled={controlsDisabled} onClick={() => void readSection('domains')}>Check sender domains</button>
            </section>
          </div>
          <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-muted/20 p-4"><p className="max-w-3xl text-xs leading-5 text-muted-foreground">API keys and secrets stay in protected hosting settings. This page accepts no credentials. Provider read checks run one at a time. Notification sending continues through the existing application workflows; Gmail, IMAP, automatic outreach, and call webhooks are not connected here.</p><ProviderLink href={configuration.setupUrl}>Open protected environment settings</ProviderLink></div>
        </>
      ) : null}

      <section aria-labelledby="communications-index-heading" className="space-y-4">
        <div><h2 id="communications-index-heading" className="text-lg font-semibold">Recent provider indexes</h2><p className="mt-1 text-xs text-muted-foreground">Up to 20 records per page. Local times are shown for provider timestamps. This is a recent provider sample, not a complete historical CRM import.</p></div>
        <div role="group" aria-label="Communication index" className="flex flex-wrap gap-2">{SECTIONS.map(item => <button type="button" key={item.key} className={`${buttonClass} ${activeSection === item.key ? 'border-primary bg-primary/10 text-primary' : ''}`} aria-pressed={activeSection === item.key} onClick={() => setActiveSection(item.key)}>{item.label}</button>)}</div>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">{section.label}</h3><p className="mt-1 text-xs text-muted-foreground">{section.description}</p></div><button type="button" className={buttonClass} disabled={controlsDisabled} onClick={() => void readSection(activeSection)}>{busy === activeSection ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}{busy === activeSection ? 'Checking…' : section.action}</button></div>
        {busy ? <p role="status" className="text-sm text-muted-foreground">Reading {SECTIONS.find(item => item.key === busy)?.label.toLowerCase()} from the provider…</p> : null}
        {errors[activeSection] ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">{errors[activeSection]}</p> : null}
        {!checked && !errors[activeSection] ? <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">Not checked yet. Choose “{section.action}” to request current provider data.</p> : null}
        {checked ? (
          <>
            <div role={checked.status === 'ready' ? 'status' : 'alert'} className={`rounded-lg border p-4 text-sm ${checked.status === 'ready' ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-amber-500/30 bg-amber-500/5'}`}><p className="font-medium">{STATUS_LABELS[checked.status]}</p><p className="mt-1">{checked.message}</p><p className="mt-2 text-xs text-muted-foreground">Checked {when(checked.checkedAt)}</p></div>
            {checked.limitations.length ? <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-muted-foreground">{checked.limitations.map((limitation, index) => <li key={index}>{limitation}</li>)}</ul> : null}
            {checked.status === 'ready' && checked.items ? checked.items.length ? <IndexTable section={activeSection} data={checked} /> : <p className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">The provider returned no records for this page.</p> : null}
            {checked.status === 'ready' ? <div className="flex flex-wrap items-center justify-between gap-3 text-xs"><p className="text-muted-foreground">Page {current?.history.length} · {checked.items?.length ?? 0} returned records · maximum {checked.pageSize} per request</p><div className="flex flex-wrap items-center gap-3"><button type="button" className={buttonClass} disabled={Boolean(busy) || !current || current.history.length < 2} onClick={() => current && void readSection(activeSection, current.history.slice(0, -1))}>Previous page</button><button type="button" className={buttonClass} disabled={Boolean(busy) || !canNext} onClick={() => current && checked.nextCursor && void readSection(activeSection, [...current.history, checked.nextCursor])}>Next page</button><ProviderLink href={checked.sourceUrl}>View provider dashboard</ProviderLink></div></div> : null}
          </>
        ) : null}
      </section>
      <p className="text-sm"><Link href="/admin/crm" className="text-primary underline">Open customer CRM</Link><span className="mx-3 text-muted-foreground">·</span><Link href="/admin/development" className="text-primary underline">API & integration setup</Link></p>
    </div>
  )
}
