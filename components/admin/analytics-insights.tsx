'use client'

import Link from 'next/link'
import { ArrowUpRight, BrainCircuit, RefreshCw } from 'lucide-react'
import { useAnalyticsReport } from '@/components/admin/analytics-report-state'
import { analyticsCount, analyticsMoney, analyticsTime } from '@/components/admin/analytics-data'

/** Shared by both existing admin landing pages. Every value comes from the
 * authenticated analytics report; no browser-generated forecasts or fixtures. */
export function AnalyticsInsights() {
  const { report, loading, error, refresh } = useAnalyticsReport(90)
  const revenue = report?.revenue.data
  const demand = report?.demand.data
  const topDemand = demand?.groups[0]
  const risk = report?.risk.data
  const upsell = report?.upsell.data
  const missing = !report && loading ? 'Loading…' : 'Unavailable'
  const cards = [
    { href: '/admin/analytics#revenue-outlook', label: '28-day order-value outlook', value: revenue ? revenue.forecast.status === 'estimated' ? analyticsMoney(revenue.forecast.estimate) : 'Insufficient history' : missing, detail: 'Trailing eight-week run-rate scenario · USD', partial: report?.revenue.status === 'partial' },
    { href: '/admin/analytics#demand-forecasts', label: 'Leading recorded demand', value: topDemand ? `${topDemand.make} · ${topDemand.partType}` : demand ? 'No matching requests' : missing, detail: topDemand ? `${analyticsCount(topDemand.windowRequests)} quote requests in this 90-day window` : 'Based on recorded quote requests', partial: report?.demand.status === 'partial' },
    { href: '/admin/analytics#customer-risk', label: 'Customer follow-up signals', value: risk ? analyticsCount(risk.totalMatched) : missing, detail: 'Observed delays and overdue work to review', partial: report?.risk.status === 'partial' },
    { href: '/admin/analytics#upsell-opportunities', label: 'Repeat-buyer opportunities', value: upsell ? analyticsCount(upsell.totalMatched) : missing, detail: 'Actual open requests from prior buyers', partial: report?.upsell.status === 'partial' },
  ]
  return <section aria-labelledby="analytics-insights-heading" className="rounded-2xl border border-primary/25 bg-card p-5 sm:p-6">
    <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div><h2 id="analytics-insights-heading" className="flex items-center gap-2 text-xl font-semibold"><BrainCircuit className="size-5 text-primary" aria-hidden="true" />Business insights</h2><p className="mt-1 text-sm text-muted-foreground">Recorded signals and explained forecasts. {report ? `Checked ${analyticsTime(report.checkedAt)} · Chicago time.` : 'Connecting to the company analytics report.'}</p></div>
      <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={loading} onClick={() => { void refresh() }} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /><span>{loading ? 'Checking…' : 'Refresh'}</span></button><Link href="/admin/analytics" className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">AI Analytics<ArrowUpRight className="size-4" aria-hidden="true" /></Link></div>
    </header>
    {error ? <p role="alert" className="mb-4 rounded-lg border border-destructive/30 p-3 text-sm text-destructive">{error.message}{report ? ' The last verified snapshot is still shown and may be stale.' : ''}</p> : null}
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(card => <Link key={card.href} href={card.href} className="rounded-xl border border-border bg-muted/15 p-4 transition-colors hover:border-primary/40 hover:bg-muted/40"><p className="text-sm text-muted-foreground">{card.label}</p><p className="mt-2 break-words text-xl font-semibold tabular-nums">{card.value}</p><p className="mt-2 text-xs leading-5 text-muted-foreground">{card.detail}</p>{card.partial ? <p className="mt-2 text-xs font-semibold text-amber-800 dark:text-amber-200">Partial source coverage</p> : null}</Link>)}</div>
    <div className="mt-4 flex flex-wrap justify-between gap-x-5 gap-y-2 text-xs text-muted-foreground"><p>{report ? `${report.scope.label}.` : 'Confirmed test records are excluded only when classification is available.'} <Link href="/admin/crm-sync" className="font-semibold text-primary underline">Review record scope</Link></p><p>Refreshes every 60 seconds while visible. Forecasts are not guaranteed sales.</p></div>
  </section>
}
