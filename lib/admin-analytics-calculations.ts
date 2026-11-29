import type { AnalyticsForecast } from '@/lib/admin-analytics-policy'

export const ANALYTICS_TIME_ZONE = 'America/Chicago' as const
export function analyticsDay(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: ANALYTICS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value)
  return `${parts.find(part => part.type === 'year')!.value}-${parts.find(part => part.type === 'month')!.value}-${parts.find(part => part.type === 'day')!.value}`
}
export function shiftAnalyticsDay(day: string, by: number): string {
  const value = new Date(`${day}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() + by)
  return value.toISOString().slice(0, 10)
}
export function analyticsDays(from: string, untilExclusive: string): string[] {
  const days: string[] = []
  for (let day = from; day < untilExclusive; day = shiftAnalyticsDay(day, 1)) {
    if (days.length >= 366) throw new Error('Analytics date range is too large.')
    days.push(day)
  }
  return days
}
export function analyticsCount(value: unknown): number {
  const result = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN
  if (!Number.isSafeInteger(result) || result < 0) throw new Error('Invalid analytics count.')
  return result
}
export function analyticsCents(value: unknown): bigint {
  const text = String(value)
  if (!/^\d{1,38}$/.test(text)) throw new Error('Invalid analytics money evidence.')
  return BigInt(text)
}
export function analyticsMoney(cents: bigint): string {
  if (cents < BigInt(0)) throw new Error('Invalid negative analytics total.')
  return `${cents / BigInt(100)}.${String(cents % BigInt(100)).padStart(2, '0')}`
}
export function roundedDivision(value: bigint, divisor: bigint): bigint {
  if (value < BigInt(0) || divisor <= BigInt(0)) throw new Error('Invalid analytics division.')
  return (value + divisor / BigInt(2)) / divisor
}
type DailyCount = { day: string; count: number }
const roundOne = (value: number) => Math.round(value * 10) / 10
function countRange(points: DailyCount[], from: string, to: string) { return points.filter(point => point.day >= from && point.day < to).reduce((sum, point) => sum + point.count, 0) }
function trainingEnvelope(today: string, recordCount: number, activeDays: number) {
  return { from: shiftAnalyticsDay(today, -56), to: shiftAnalyticsDay(today, -1), days: 56 as const, recordCount, activeDays }
}
function horizon(today: string) { return { from: today, to: shiftAnalyticsDay(today, 27), days: 28 as const } }

/** Transparent count baseline, not an AI-invented demand forecast. Backtesting
 * uses the same trailing eight-week mean in four rolling one-week holdouts. */
export function demandForecast(points: DailyCount[], today: string, firstObservedDay: string | null): AnalyticsForecast<number> {
  const from = shiftAnalyticsDay(today, -56), baseline = points.filter(point => point.day >= from && point.day < today)
  const recordCount = baseline.reduce((sum, point) => sum + point.count, 0), activeDays = baseline.filter(point => point.count > 0).length
  const reasons: string[] = []
  if (!firstObservedDay || firstObservedDay > from) reasons.push('Fewer than 56 calendar days of observed history for this make and part category.')
  if (recordCount < 16) reasons.push('At least 16 recorded requests in the 56-day training window are required.')
  if (activeDays < 8) reasons.push('Requests must occur on at least eight separate days in the training window.')
  const errors: number[] = []
  if (firstObservedDay && firstObservedDay <= shiftAnalyticsDay(today, -84)) {
    for (let i = 4; i > 0; i--) {
      const boundary = shiftAnalyticsDay(today, -7 * i), trainingStart = shiftAnalyticsDay(boundary, -56)
      const training = points.filter(point => point.day >= trainingStart && point.day < boundary)
      const count = training.reduce((sum, point) => sum + point.count, 0)
      if (count < 16 || training.filter(point => point.count > 0).length < 8) break
      errors.push(Math.abs(count / 8 - countRange(points, boundary, shiftAnalyticsDay(boundary, 7))))
    }
  }
  const backtest = errors.length === 4
    ? { status: 'available' as const, folds: 4, mae: roundOne(errors.reduce((sum, value) => sum + value, 0) / 4), note: 'Mean absolute error in requests per week across four rolling one-week holdouts. This is historical error, not a confidence interval or a guarantee. Current classification choices apply retrospectively.' }
    : { status: 'insufficient' as const, folds: 0, mae: null, note: 'Backtesting needs at least 84 days of observed history and sufficient requests in every eight-week training fold.' }
  return { status: reasons.length ? 'insufficient' : 'estimated', method: 'trailing_8_week_mean', horizon: horizon(today), training: trainingEnvelope(today, recordCount, activeDays),
    estimate: reasons.length ? null : roundOne(recordCount / 2), backtest, reasons }
}

export function revenueForecast(points: Array<{ day: string; paidOrders: number; cents: bigint }>, today: string, firstObservedDay: string | null): AnalyticsForecast<string> {
  const from = shiftAnalyticsDay(today, -56), baseline = points.filter(point => point.day >= from && point.day < today)
  const recordCount = baseline.reduce((sum, point) => sum + point.paidOrders, 0), activeDays = baseline.filter(point => point.paidOrders > 0).length
  const reasons: string[] = []
  if (!firstObservedDay || firstObservedDay > from) reasons.push('Fewer than 56 calendar days of observed order history.')
  if (recordCount < 20) reasons.push('At least 20 orders currently marked paid, shipped or delivered are required in the training window.')
  if (activeDays < 8) reasons.push('Qualifying orders must occur on at least eight separate creation days.')
  const total = baseline.reduce((sum, point) => sum + point.cents, BigInt(0))
  return { status: reasons.length ? 'insufficient' : 'estimated', method: 'trailing_8_week_mean', horizon: horizon(today), training: trainingEnvelope(today, recordCount, activeDays),
    estimate: reasons.length ? null : analyticsMoney(roundedDivision(total, BigInt(2))),
    backtest: { status: 'not_supported', folds: 0, mae: null, note: 'Time-correct revenue backtesting is unavailable: these tables do not preserve complete historical payment-status snapshots or reconciled settlement dates. Current paid status must not be treated as known at a past forecast date.' }, reasons }
}
