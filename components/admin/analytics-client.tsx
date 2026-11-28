'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { AlertCircle, ArrowUpRight, BarChart3, BrainCircuit, ChartNoAxesCombined, Clock3, RefreshCw, ShieldCheck, TrendingUp, Users } from 'lucide-react'
import { ANALYTICS_WINDOWS, type AnalyticsDailyPoint, type AnalyticsForecast, type AnalyticsReport, type AnalyticsSection, type AnalyticsSectionStatus } from '@/lib/admin-analytics-policy'
import { AssistantPanel } from '@/components/admin/assistant-panel'
import { useAnalyticsReport } from '@/components/admin/analytics-report-state'
import { analyticsCount, analyticsDate, analyticsEvidencePath, analyticsMoney, analyticsTime, type AnalyticsDays } from '@/components/admin/analytics-data'

const STATUS_LABELS: Record<AnalyticsSectionStatus, string> = { available: 'Recorded data', partial: 'Partial evidence', insufficient: 'Insufficient history', unavailable: 'Unavailable' }
const RISK_LABELS = { stale_quote: 'Quote follow-up', awaiting_payment: 'Awaiting payment', overdue_task: 'Overdue CRM task', overdue_case: 'Overdue case' }

function SectionStatus({ status }: { status: AnalyticsSectionStatus }) {
  return <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${status === 'available' ? 'border-primary/25 bg-primary/5 text-primary' : 'border-amber-500/35 bg-amber-500/5 text-amber-800 dark:text-amber-200'}`}>{STATUS_LABELS[status]}</span>
}

function EvidenceLink({ href, children = 'Review evidence' }: { href: string; children?: ReactNode }) {
  const path = analyticsEvidencePath(href)
  return path ? <Link href={path} className="inline-flex items-center gap-1.5 rounded font-semibold text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary">{children}<ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" /></Link> : <details><summary className="cursor-pointer rounded text-muted-foreground focus-visible:outline-2 focus-visible:outline-primary">Evidence link unavailable</summary><p className="mt-2 text-xs text-muted-foreground">The returned path could not be verified as an internal source. Review the recorded evidence here; no external destination is opened.</p></details>
}

function ReadOnlyEvidence({ label, children, report, explanation, href, linkLabel = 'Open source evidence', detail }: {
  label: string; children: ReactNode; report: AnalyticsReport; explanation: string; href?: string; linkLabel?: string; detail?: ReactNode
}) {
  return <details className="text-sm" data-analytics-evidence={label}>
    <summary aria-label={`Review ${label}`} className="cursor-pointer rounded px-1 py-1 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">{children}</summary>
    <div className="mt-2 min-w-48 max-w-lg space-y-2 rounded-lg border border-border bg-muted/20 p-3 text-xs leading-5">
      <p className="font-semibold">Read-only analytics evidence</p><p>{explanation}</p>
      {detail}
      <p className="text-muted-foreground">Snapshot checked {analyticsTime(report.checkedAt)} · {report.timeZone}. Analysis: {analyticsDate(report.window.from)}–{analyticsDate(report.window.to)}. {report.scope.label}.</p>
      <p className="text-muted-foreground">Counts, amounts, timestamps and forecasts cannot be edited here. Supported record changes belong in the source workspace; refresh analytics to read a new snapshot.</p>
      {href ? <EvidenceLink href={href}>{linkLabel}</EvidenceLink> : null}
    </div>
  </details>
}

function SourceNotes({ section }: { section: AnalyticsSection<unknown> }) {
  if (!section.notes.length && !section.sources.length) return null
  return <details className="mt-4 rounded-lg border border-border bg-muted/30 p-3 text-sm">
    <summary className="cursor-pointer font-semibold">Source notes and coverage</summary>
    {section.notes.length ? <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted-foreground">{section.notes.map((note, index) => <li key={index}>{note}</li>)}</ul> : null}
    {section.sources.length ? <p className="mt-3 break-words text-xs text-muted-foreground">Sources: {section.sources.join(' · ')}</p> : null}
  </details>
}

function SectionHeading({ id, title, description, status }: { id: string; title: string; description: string; status: AnalyticsSectionStatus }) {
  return <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
    <div className="max-w-3xl"><h2 id={id} className="text-xl font-semibold">{title}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{description}</p></div>
    <SectionStatus status={status} />
  </header>
}

function ForecastEvidence({ forecast, money = false }: { forecast: AnalyticsForecast<string | number>; money?: boolean }) {
  const mae = forecast.backtest.mae
  return <details className="mt-3 text-sm">
    <summary className="cursor-pointer font-semibold text-primary">Method, history and validation</summary>
    <div className="mt-3 space-y-2 text-muted-foreground">
      <p>Trailing eight-week mean, scaled to the next 28 days. This is a run-rate scenario, not a guaranteed outcome or an AI confidence score.</p>
      <p>History: {analyticsDate(forecast.training.from)}–{analyticsDate(forecast.training.to)} · {analyticsCount(forecast.training.recordCount)} records across {analyticsCount(forecast.training.activeDays)} active days in a {forecast.training.days}-day window.</p>
      <p>Outlook: {analyticsDate(forecast.horizon.from)}–{analyticsDate(forecast.horizon.to)}.</p>
      {forecast.reasons.length ? <ul className="list-disc space-y-1 pl-5">{forecast.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul> : null}
      {forecast.backtest.status === 'available' && mae !== null ? <p>Recorded rolling validation: mean absolute error {money ? analyticsMoney(String(mae)) : `${analyticsCount(Number(mae))} requests`} across {forecast.backtest.folds} checks.</p> : null}
      <p>{forecast.backtest.note}</p>
    </div>
  </details>
}

function PopulationScope({ report }: { report: AnalyticsReport }) {
  const scope = report.scope
  return <section className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm" aria-label="Analytics record population">
    <div className="flex items-start gap-3"><ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" /><div><p className="font-semibold">{scope.label}</p><p className="mt-1 text-muted-foreground">Figures use the recorded status of records created in the analysis window. The current partial business day is excluded. Unreviewed records may still contain test activity.</p></div></div>
    {!scope.classificationAvailable ? <p role="status" className="text-amber-800 dark:text-amber-200">Record classification is unavailable. Dependent analytics cannot be confirmed.</p> : null}
    <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted-foreground">{(['orders', 'quotes'] as const).map(kind => {
      const population = scope[kind]
      return <p key={kind}><strong className="capitalize text-foreground">{kind}:</strong> {population ? `${analyticsCount(population.included)} included · ${analyticsCount(population.explicitProduction)} confirmed production · ${analyticsCount(population.unreviewed)} unreviewed · ${analyticsCount(population.excludedTest)} confirmed tests excluded` : 'population unavailable'}</p>
    })}</div>
    <Link href="/admin/crm-sync" className="inline-block font-semibold text-primary underline">Review matching and record classification</Link>
  </section>
}

function DailyEvidence({ points, report }: { points: AnalyticsDailyPoint[]; report: AnalyticsReport }) {
  const visible = points.slice(-28)
  const max = Math.max(1, ...visible.map(point => Number(point.paidOrderValue)))
  return <div className="mt-6 space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2"><h3 className="font-semibold">Recorded daily paid order value</h3><p className="text-xs text-muted-foreground">Most recent {visible.length} completed days · USD</p></div>
    {visible.length ? <>
      <div className="flex h-44 items-end gap-1 rounded-xl border border-border bg-muted/20 px-3 pt-5" aria-hidden="true">
        {visible.map(point => <div key={point.day} className="flex h-full min-w-0 flex-1 items-end" title={`${analyticsDate(point.day)}: ${analyticsMoney(point.paidOrderValue)} · ${point.paidOrders} paid-status orders`}><div className="w-full rounded-t bg-primary/75" style={{ height: `${Math.min(100, Number(point.paidOrderValue) / max * 100)}%` }} /></div>)}
      </div>
      <div className="flex justify-between text-xs text-muted-foreground" aria-hidden="true"><span>{analyticsDate(visible[0].day)}</span><span>{analyticsDate(visible[visible.length - 1].day)}</span></div>
    </> : <p className="rounded-lg bg-muted/40 p-4 text-sm text-muted-foreground">No recorded daily points are available for this window.</p>}
    <details className="text-sm"><summary className="cursor-pointer font-semibold text-primary">View all {points.length} daily rows</summary>
      <div role="region" aria-label="Daily analytics table" tabIndex={0} className="mt-3 max-h-80 overflow-auto rounded-lg border border-border">
        <table className="w-full min-w-[560px] text-left text-sm"><caption className="sr-only">Daily recorded order values and requests, in Chicago business days. Open any cell to review its source basis.</caption><thead className="sticky top-0"><tr>{['Business day', 'Orders', 'Paid-status orders', 'Paid order value · USD', 'Quote requests'].map(label => <th key={label} scope="col" className="px-3 py-2 font-semibold">{label}</th>)}</tr></thead><tbody>{points.map(point => <tr key={point.day} className="border-t border-border">{[
          { label: 'Business day', value: analyticsDate(point.day), href: '/admin/orders', explanation: 'A completed Chicago business day, grouped by source record creation time. This date is read-only.' },
          { label: 'Orders', value: analyticsCount(point.orders), href: '/admin/orders', explanation: 'Recorded orders created on this business day, including all counted statuses in the report population.' },
          { label: 'Paid-status orders', value: analyticsCount(point.paidOrders), href: '/admin/orders', explanation: 'Orders created on this business day whose current status is paid, shipped or delivered. This is not a count of bank settlements on this date.' },
          { label: 'Paid order value', value: analyticsMoney(point.paidOrderValue), href: '/admin/orders', explanation: 'The exact recorded USD order amount for the eligible paid-status orders, grouped by order creation day. This amount is not profit or reconciled cash.' },
          { label: 'Quote requests', value: point.quotes === null ? 'Unavailable' : analyticsCount(point.quotes), href: '/admin/quotes', explanation: point.quotes === null ? 'The quote source could not be read for this report. No zero count is inferred.' : 'Recorded quote enquiries created on this business day. Requests do not establish purchases, stock or compatible parts.' },
        ].map((item, index) => { const Tag = index === 0 ? 'th' : 'td'; return <Tag key={item.label} scope={index === 0 ? 'row' : undefined} className="px-3 py-2 font-normal tabular-nums"><ReadOnlyEvidence label={`${item.label.toLowerCase()} on ${point.day}`} report={report} explanation={`${item.explanation} Source indexes open without a day filter; use ${point.day} when reviewing their records.`} href={item.href} linkLabel={item.href === '/admin/quotes' ? 'Open source quote index' : 'Open source order index'}>{item.value}</ReadOnlyEvidence></Tag> })}</tr>)}</tbody></table>
      </div>
    </details>
  </div>
}

function BusinessSummary({ report }: { report: AnalyticsReport }) {
  const data = report.summary.data
  return <section id="business-summary" aria-labelledby="business-summary-heading" className="scroll-mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
    <SectionHeading id="business-summary-heading" title="Business summary" description="A recorded brief of the selected period. Model interpretation is available below when you ask the assistant." status={report.summary.status} />
    {data ? <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Recorded paid order value', value: analyticsMoney(data.paidOrderValue), detail: `${analyticsCount(data.paidOrders)} paid / shipped / delivered orders · USD`, href: '/admin/orders' },
          { label: 'Orders created', value: analyticsCount(data.orders), detail: `${analyticsCount(data.awaitingPaymentOrders)} currently awaiting payment`, href: '/admin/orders' },
          { label: 'Quote requests', value: analyticsCount(data.quotes), detail: `${analyticsCount(data.openQuotes)} currently open`, href: '/admin/quotes' },
          { label: 'Recorded quote outcomes', value: `${analyticsCount(data.quoteWins)} won / ${analyticsCount(data.quoteLosses)} lost`, detail: 'Current recorded outcomes; no assumed conversion probability', href: '/admin/quotes' },
        ].map(item => <div key={item.label} className="rounded-xl border border-border bg-muted/20 p-4"><ReadOnlyEvidence label={item.label.toLowerCase()} report={report} explanation={`Recorded aggregate for this analysis population. ${item.detail}. The source index is a broader workspace, not an automatically filtered copy of this report.`} href={item.href}><span className="block text-sm text-muted-foreground">{item.label}</span><span className="mt-2 block break-words text-2xl font-semibold tabular-nums">{item.value}</span><span className="mt-2 block text-xs leading-5 text-muted-foreground">{item.detail}</span></ReadOnlyEvidence></div>)}
      </div>
      <p className="mt-4 text-sm leading-6 text-muted-foreground">Average recorded paid-order value: {data.averagePaidOrderValue === null ? 'unavailable without eligible paid orders' : analyticsMoney(data.averagePaidOrderValue)}. Paid order value follows the current order status and creation date; it is not bank settlement, profit, or reconciled revenue.</p>
    </> : <p role="status" className="text-sm text-muted-foreground">The order and quote evidence needed for a combined business summary could not be read. Independent sections below may still be available.</p>}
    <SourceNotes section={report.summary} />
  </section>
}

function RevenueOutlook({ report }: { report: AnalyticsReport }) {
  const data = report.revenue.data
  return <section id="revenue-outlook" aria-labelledby="revenue-outlook-heading" className="scroll-mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
    <SectionHeading id="revenue-outlook-heading" title="Revenue outlook" description="Historical paid-status order value and a transparent 28-day run-rate scenario. No future order, cash receipt, or profit is guaranteed." status={report.revenue.status} />
    {data ? <>
      <div className="grid gap-5 lg:grid-cols-[.65fr_1.35fr]">
        <div className="rounded-xl border border-primary/25 bg-primary/5 p-5"><p className="flex items-center gap-2 text-sm font-semibold text-primary"><TrendingUp className="size-4" aria-hidden="true" />28-day run-rate estimate</p><p className="mt-3 break-words text-3xl font-semibold tabular-nums">{data.forecast.status === 'estimated' ? analyticsMoney(data.forecast.estimate) : 'Insufficient history'}</p><p className="mt-2 text-sm text-muted-foreground">{analyticsDate(data.forecast.horizon.from)}–{analyticsDate(data.forecast.horizon.to)} · USD</p><p className="mt-3 text-xs leading-5 text-muted-foreground">Basis: trailing 56 completed business days. Historical order statuses can change, so this is a current-record scenario.</p></div>
        <div className="text-sm"><p className="leading-6 text-muted-foreground">{data.basis}</p><p className="mt-3 text-muted-foreground">Included current statuses: {data.populationStatuses.join(', ')}.</p><ForecastEvidence forecast={data.forecast} money /></div>
      </div>
      <DailyEvidence points={data.daily} report={report} />
    </> : <p role="status" className="text-sm text-muted-foreground">Recorded order value is unavailable. No revenue estimate is shown.</p>}
    <SourceNotes section={report.revenue} />
  </section>
}

function DemandForecasts({ report }: { report: AnalyticsReport }) {
  const data = report.demand.data
  return <section id="demand-forecasts" aria-labelledby="demand-forecasts-heading" className="scroll-mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
    <SectionHeading id="demand-forecasts-heading" title="Demand forecasts" description="Observed quote requests grouped by make and part type. A request is an enquiry, not a purchase, inventory reservation, or confirmed fitment." status={report.demand.status} />
    {data ? <>
      <p className="mb-3 text-sm text-muted-foreground">Showing {data.groups.length} of {analyticsCount(data.totalGroups)} recorded groups; up to {data.limit} are returned. Recent change compares the last 28 complete days with the preceding 28 days.</p>
      {data.groups.length ? <div role="region" aria-label="Demand forecast table" tabIndex={0} className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[900px] text-left text-sm"><thead><tr>{['Make / part', 'Requests in window', 'Last 28 days', 'Previous 28 days', 'Observed change', 'Next 28 days · baseline', 'Source'].map(label => <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>)}</tr></thead><tbody>{data.groups.map(group => <tr key={group.key} className="border-t border-border align-top">{[
        { label: 'Make and part group', value: <><span className="block font-semibold">{group.make}</span><span className="text-muted-foreground">{group.partType}</span></>, explanation: 'Grouping uses the recorded make and part-type fields. It does not establish stock, fitment or a specific offered unit.' },
        { label: 'Requests in window', value: analyticsCount(group.windowRequests), explanation: 'The full count of recorded requests for this group in the selected analysis population. This is not a count of units sold.' },
        { label: 'Last 28 days', value: analyticsCount(group.last28Requests), explanation: 'Recorded requests for this group in the most recent 28 completed business days of the report.' },
        { label: 'Previous 28 days', value: analyticsCount(group.previous28Requests), explanation: 'Recorded requests for this group in the preceding 28 completed business days, used as the comparison baseline.' },
        { label: 'Observed change', value: group.changePercent === null ? 'No prior baseline' : `${group.changePercent > 0 ? '+' : ''}${analyticsCount(group.changePercent)}%`, explanation: group.changePercent === null ? 'A prior comparison baseline is unavailable. No percentage is inferred.' : `Observed change compares ${analyticsCount(group.last28Requests)} recent requests with ${analyticsCount(group.previous28Requests)} earlier requests. It is a historical comparison, not a future growth prediction.` },
      ].map((item, index) => { const Tag = index === 0 ? 'th' : 'td'; return <Tag key={item.label} scope={index === 0 ? 'row' : undefined} className="px-4 py-3 font-normal tabular-nums"><ReadOnlyEvidence label={`${item.label.toLowerCase()} for ${group.make} ${group.partType}`} report={report} explanation={`${item.explanation} The source link opens recorded evidence supplied by this report; one linked record does not represent the entire counted population.`} href={group.sourceUrl}>{item.value}</ReadOnlyEvidence></Tag> })}<td className="min-w-72 px-4 py-3"><ReadOnlyEvidence label={`28-day demand baseline for ${group.make} ${group.partType}`} report={report} explanation="This is a statistical baseline derived from the recorded training window. It is not an inventory target, guaranteed sale or model confidence score." href={group.sourceUrl} detail={<ForecastEvidence forecast={group.forecast} />}><span className="font-semibold">{group.forecast.status === 'estimated' && group.forecast.estimate !== null ? `${analyticsCount(group.forecast.estimate)} requests` : 'Insufficient history'}</span></ReadOnlyEvidence></td><td className="min-w-36 px-4 py-3"><EvidenceLink href={group.sourceUrl}>Review requests</EvidenceLink></td></tr>)}</tbody></table></div> : <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">No eligible quote groups were found in the recorded population for this window.</p>}
    </> : <p role="status" className="text-sm text-muted-foreground">Quote evidence is unavailable. Demand and change figures cannot be confirmed.</p>}
    <SourceNotes section={report.demand} />
  </section>
}

function CustomerRisk({ report }: { report: AnalyticsReport }) {
  const data = report.risk.data
  return <section id="customer-risk" aria-labelledby="customer-risk-heading" className="scroll-mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
    <SectionHeading id="customer-risk-heading" title="Customer-risk signals" description="Recorded follow-up delays, awaiting-payment orders, and overdue work. These operational signals are not customer churn probabilities or confirmed revenue losses." status={report.risk.status} />
    {data ? <>
      <p className="mb-3 text-sm text-muted-foreground">{analyticsCount(data.totalMatched)} signals matched the rules. Showing {data.items.length}; the source limit is {data.limit}. Priorities describe work to review.</p>
      {data.items.length ? <div className="grid gap-3 xl:grid-cols-2">{data.items.map(item => <article key={item.id} className="space-y-3 rounded-xl border border-border bg-muted/15 p-4"><header className="flex flex-wrap items-center justify-between gap-2"><p className="flex items-center gap-2 text-sm font-semibold"><AlertCircle className="size-4 shrink-0 text-primary" aria-hidden="true" />{RISK_LABELS[item.kind]}</p><span className="rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold">{item.priority === 'high' ? 'High' : 'Medium'} review priority</span></header><p className="break-words text-sm font-semibold">{item.reference} <span className="font-normal text-muted-foreground">· {item.status.replaceAll('_', ' ')}</span></p><p className="text-sm leading-6">{item.reason}</p><p className="text-xs leading-5 text-muted-foreground">Age: {analyticsCount(item.ageDays)} days · observed {analyticsTime(item.observedAt)} Chicago time{item.dueAt ? ` · due ${analyticsTime(item.dueAt)}` : ''}.</p><div className="rounded-lg bg-card p-3 text-sm"><p className="font-semibold">Suggested next step</p><p className="mt-1 text-muted-foreground">{item.suggestedAction}</p></div><div className="text-sm"><EvidenceLink href={item.sourceUrl} /></div>{item.recordType === 'task' ? <p className="break-all text-xs text-muted-foreground">Task reference: {item.id}. A source link may open the related record or the CRM workspace.</p> : null}</article>)}</div> : <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">No signals matched the available rules and recorded population. This does not establish that every customer issue has been captured.</p>}
    </> : <p role="status" className="text-sm text-muted-foreground">The records needed to evaluate customer follow-up signals are unavailable.</p>}
    <SourceNotes section={report.risk} />
  </section>
}

function UpsellOpportunities({ report }: { report: AnalyticsReport }) {
  const data = report.upsell.data
  return <section id="upsell-opportunities" aria-labelledby="upsell-opportunities-heading" className="scroll-mt-6 rounded-2xl border border-border bg-card p-5 sm:p-6">
    <SectionHeading id="upsell-opportunities-heading" title="Upsell opportunities" description="Actual open enquiries associated with repeat buyers by an exact normalized email match. These are follow-up candidates, not assumed compatible add-ons or guaranteed sales." status={report.upsell.status} />
    {data ? <>
      <p className="mb-3 text-sm text-muted-foreground">Showing {data.items.length} of {analyticsCount(data.totalMatched)} matched requests, up to {data.limit}. Confirm current fitment, availability and the customer’s need before proposing a part.</p>
      {data.items.length ? <div role="region" aria-label="Repeat-buyer opportunities table" tabIndex={0} className="overflow-x-auto rounded-xl border border-border"><table className="w-full min-w-[850px] text-left text-sm"><thead><tr>{['Open request', 'Recorded part', 'Prior paid orders', 'Last paid-order date', 'Evidence and next step', 'Source'].map(label => <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>)}</tr></thead><tbody>{data.items.map(item => <tr key={item.id} className="border-t border-border align-top">{[
        { label: 'Open request', value: item.reference, explanation: 'This reference identifies the actual open request returned by the report. Open that request for its supported workflow.' },
        { label: 'Recorded part', value: item.part, explanation: 'This is the part description recorded on the request. It does not confirm fitment, stock or a suitable additional product.' },
        { label: 'Prior paid orders', value: analyticsCount(item.priorPaidOrders), explanation: 'The count comes from earlier eligible paid-status orders matched by exact normalized email in the analysis window. It is not a purchase probability or customer consent.' },
        { label: 'Last paid-order date', value: <>{analyticsTime(item.lastPaidOrderAt)}<span className="block text-xs text-muted-foreground">Chicago time</span></>, explanation: 'This is the recorded creation timestamp of the latest matched eligible earlier order. It is read-only and is not a settlement or delivery date.' },
        { label: 'Evidence and next step', value: <><span className="block">{item.reason}</span><span className="mt-2 block text-muted-foreground">{item.suggestedAction}</span></>, explanation: 'This is a review suggestion based on the recorded match. Opening it does not send a message, reserve stock or create an order.' },
      ].map((field, index) => { const Tag = index === 0 ? 'th' : 'td'; return <Tag key={field.label} scope={index === 0 ? 'row' : undefined} className="min-w-32 px-4 py-3 font-normal"><ReadOnlyEvidence label={`${field.label.toLowerCase()} for ${item.reference}`} report={report} explanation={field.explanation} href={item.sourceUrl} linkLabel="Open this exact request">{field.value}</ReadOnlyEvidence></Tag> })}<td className="min-w-36 px-4 py-3"><EvidenceLink href={item.sourceUrl}>Open request</EvidenceLink></td></tr>)}</tbody></table></div> : <p className="rounded-lg border border-dashed border-border p-5 text-sm text-muted-foreground">No repeat-buyer open requests matched the available evidence in this window.</p>}
    </> : <p role="status" className="text-sm text-muted-foreground">Order and enquiry evidence could not be matched. No upsell candidate count is confirmed.</p>}
    <SourceNotes section={report.upsell} />
  </section>
}

export function AnalyticsClient({ days = 90 }: { days?: AnalyticsDays }) {
  const { report, loading, error, refresh } = useAnalyticsReport(days)
  const denied = error?.status === 401 || error?.status === 403
  return <div className="mx-auto w-full max-w-[1600px] space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="max-w-3xl"><p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary"><BrainCircuit className="size-4" aria-hidden="true" />Intelligence</p><h1 className="text-3xl font-bold">Analytics</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Demand, customer follow-up, revenue outlook and repeat-buyer opportunities from recorded company data. Review the evidence, then ask the assistant to explain the business implications.</p></div>
      <button type="button" disabled={loading} onClick={() => { void refresh() }} className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold hover:bg-muted disabled:opacity-50"><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />{loading ? 'Checking records…' : 'Refresh insights'}</button>
    </header>

    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
      <nav aria-label="Analytics history window" className="flex flex-wrap gap-2">{ANALYTICS_WINDOWS.map(window => <Link key={window} href={`/admin/analytics?days=${window}`} scroll={false} aria-current={days === window ? 'page' : undefined} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${days === window ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border hover:bg-muted'}`}>{window} completed days</Link>)}</nav>
      <p className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="size-3.5 shrink-0" aria-hidden="true" />{report ? `Checked ${analyticsTime(report.checkedAt)} · Chicago time` : loading ? 'Reading source records' : 'No verified snapshot'}</p>
    </div>
    {report ? <p className="text-sm text-muted-foreground">{analyticsDate(report.window.from)}–{analyticsDate(report.window.to)} · {report.timeZone} · {report.currency}. Refreshes every 60 seconds while this page is visible.</p> : null}
    <nav aria-label="Intelligence workspaces" className="flex flex-wrap gap-2 text-sm"><Link href="/admin/crm" className="rounded-lg border border-border bg-card px-3 py-2 font-medium hover:bg-muted">CRM</Link><Link href="/admin/crm-sync" className="rounded-lg border border-border bg-card px-3 py-2 font-medium hover:bg-muted">CRM sync &amp; matching</Link><Link href="/admin/content-studio" className="rounded-lg border border-border bg-card px-3 py-2 font-medium hover:bg-muted">Content studio</Link></nav>

    {error ? <div role="alert" className="space-y-2 rounded-xl border border-destructive/30 bg-card p-4 text-sm"><p className="font-semibold text-destructive">{error.message}</p>{report ? <p className="text-muted-foreground">The last verified snapshot remains below and may be stale. Its checked time is unchanged.</p> : null}<Link href={denied ? '/admin/login' : '/admin/settings'} className="font-semibold text-primary underline">{denied ? 'Sign in to the admin portal' : 'Review system health'}</Link></div> : null}
    {!report && loading ? <p role="status" className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Loading recorded analytics. Forecasts and counts appear only after a verified response.</p> : null}
    {!report && !loading && !error ? <p role="status" className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">No analytics snapshot is available. Refresh to check the source.</p> : null}

    {report ? <>
      <PopulationScope report={report} />
      {report.quality.length ? <details open={report.status === 'unavailable'} className="rounded-xl border border-amber-500/30 bg-card p-4 text-sm"><summary className="cursor-pointer font-semibold">{report.status === 'unavailable' ? 'Analytics unavailable' : 'Data coverage needs review'} · {report.quality.length} source notice{report.quality.length === 1 ? '' : 's'}</summary><ul className="mt-3 list-disc space-y-2 pl-5 text-muted-foreground">{report.quality.map((item, index) => <li key={`${item.code}-${index}`}><strong className="text-foreground">{item.section}:</strong> {item.message}</li>)}</ul></details> : null}
      <nav aria-label="Analytics sections" className="flex flex-wrap gap-2 text-sm">{[
        { id: 'business-summary', label: 'Business summary', icon: BarChart3 }, { id: 'revenue-outlook', label: 'Revenue outlook', icon: TrendingUp },
        { id: 'demand-forecasts', label: 'Demand forecasts', icon: ChartNoAxesCombined }, { id: 'customer-risk', label: 'Customer risk', icon: AlertCircle },
        { id: 'upsell-opportunities', label: 'Upsell opportunities', icon: Users },
      ].map(({ id, label, icon: Icon }) => <a key={id} href={`#${id}`} className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-2 font-medium hover:bg-muted"><Icon className="size-4" aria-hidden="true" />{label}</a>)}</nav>
      <BusinessSummary report={report} />
      <RevenueOutlook report={report} />
      <DemandForecasts report={report} />
      <CustomerRisk report={report} />
      <UpsellOpportunities report={report} />
    </> : null}

    {!denied ? <section className="space-y-3" aria-labelledby="analytics-assistant-heading"><div><h2 id="analytics-assistant-heading" className="text-xl font-semibold">Ask AUAPW about these insights</h2><p className="mt-1 text-sm text-muted-foreground">The assistant reads the current analytics report when asked. Its interpretation is separate from recorded figures and does not change records, send messages, or make a purchase.</p></div><AssistantPanel layout="full" initialWorkspace="reports" contextPrompt={`Read the current Analytics report for the last ${days} completed Chicago business days. Give me a business summary with the recorded facts, population scope, demand and revenue baseline assumptions, observed customer-risk signals and repeat-buyer follow-ups. Cite the source record links and distinguish evidence, estimates, unavailable data and your suggestions. Do not change records or send messages.`} /></section> : null}
  </div>
}
