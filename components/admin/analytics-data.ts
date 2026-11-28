import { ANALYTICS_WINDOWS, isAnalyticsReport, type AnalyticsReport } from '@/lib/admin-analytics-policy'

export type AnalyticsDays = (typeof ANALYTICS_WINDOWS)[number]
export class AnalyticsRequestError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message)
    this.name = 'AnalyticsRequestError'
  }
}

export function analyticsDays(value: unknown): AnalyticsDays {
  return value === 180 || value === '180' ? 180 : value === 365 || value === '365' ? 365 : 90
}

export async function readAnalyticsReport(days: AnalyticsDays, signal?: AbortSignal, fetcher: typeof fetch = fetch): Promise<AnalyticsReport> {
  if (!(ANALYTICS_WINDOWS as readonly number[]).includes(days)) throw new AnalyticsRequestError('Choose a supported analysis window.')
  const response = await fetcher(`/api/admin/analytics?days=${days}`, { credentials: 'include', cache: 'no-store', signal })
  const value: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new AnalyticsRequestError('Administrator access could not be verified. Sign in again to read analytics.', response.status)
    const error = value && typeof value === 'object' && 'error' in value && typeof value.error === 'string' ? value.error.slice(0, 500) : 'Recorded analytics could not be loaded. Try again or review system health.'
    throw new AnalyticsRequestError(error, response.status)
  }
  if (!isAnalyticsReport(value) || value.window.days !== days) throw new AnalyticsRequestError('The analytics response could not be verified for this time window. No new figures are confirmed.')
  return value
}

/** Format the exact source cents without passing a financial value through a float. */
export function analyticsMoney(value: string | null | undefined): string {
  if (value == null || !/^\d+\.\d{2}$/.test(value)) return 'Unavailable'
  const [whole, cents] = value.split('.')
  return `$${BigInt(whole).toLocaleString('en-US')}.${cents}`
}

export function analyticsCount(value: number): string {
  return value.toLocaleString('en-US', { maximumFractionDigits: 1 })
}

export function analyticsDate(value: string): string {
  const day = new Date(`${value}T12:00:00Z`)
  return Number.isNaN(day.getTime()) ? 'Date unavailable' : day.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

export function analyticsTime(value: string): string {
  const stamp = new Date(value)
  return Number.isNaN(stamp.getTime()) ? 'Time unavailable' : stamp.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Chicago' })
}

export function analyticsEvidencePath(value: string): string | null {
  if (!value.startsWith('/admin/') || /[\u0000-\u0020\\]/.test(value)) return null
  try {
    const target = new URL(value, 'https://portal.invalid')
    return target.origin === 'https://portal.invalid' && target.pathname.startsWith('/admin/') ? target.pathname + target.search + target.hash : null
  } catch { return null }
}
