import { z } from 'zod'

/** Client-safe analytics contract. Values are observed facts or labelled
 * statistical baselines; this module contains no model/provider/session code. */
export const ANALYTICS_WINDOWS = [90, 180, 365] as const
export const analyticsQuerySchema = z.object({ days: z.coerce.number().refine((value): value is 90 | 180 | 365 => ANALYTICS_WINDOWS.includes(value as 90 | 180 | 365)).default(90) }).strict()
export type AnalyticsQuery = z.input<typeof analyticsQuerySchema>
export type AnalyticsSectionStatus = 'available' | 'partial' | 'insufficient' | 'unavailable'
export interface AnalyticsSection<T> { status: AnalyticsSectionStatus; data: T | null; notes: string[]; sources: string[] }
export interface AnalyticsPopulation { included: number; explicitProduction: number; unreviewed: number; excludedTest: number }
export interface AnalyticsForecast<T> {
  status: 'estimated' | 'insufficient'; method: 'trailing_8_week_mean';
  horizon: { from: string; to: string; days: 28 };
  training: { from: string; to: string; days: 56; recordCount: number; activeDays: number };
  estimate: T | null;
  backtest: { status: 'available' | 'insufficient' | 'not_supported'; folds: number; mae: T | null; note: string };
  reasons: string[];
}
export interface AnalyticsSummary {
  orders: number; paidOrders: number; paidOrderValue: string; quotes: number; quoteWins: number; quoteLosses: number;
  openQuotes: number; awaitingPaymentOrders: number; averagePaidOrderValue: string | null;
}
export interface AnalyticsDailyPoint { day: string; orders: number; paidOrders: number; paidOrderValue: string; quotes: number | null }
export interface AnalyticsRevenue { daily: AnalyticsDailyPoint[]; forecast: AnalyticsForecast<string>; populationStatuses: string[]; basis: string }
export interface AnalyticsDemandGroup {
  key: string; make: string; partType: string; windowRequests: number; last28Requests: number; previous28Requests: number;
  changePercent: number | null; forecast: AnalyticsForecast<number>; sourceUrl: string;
}
export interface AnalyticsDemand { measure: 'quote_requests'; groups: AnalyticsDemandGroup[]; totalGroups: number; limit: 10 }
export interface AnalyticsRiskItem {
  id: string; kind: 'stale_quote' | 'awaiting_payment' | 'overdue_task' | 'overdue_case'; priority: 'high' | 'medium';
  reference: string; recordType: 'quote' | 'order' | 'task' | 'case'; sourceUrl: string; status: string;
  observedAt: string; reason: string; ageDays: number; dueAt: string | null; suggestedAction: string;
}
export interface AnalyticsRisk { method: 'operational_followup_rules_v1'; churnProbability: null; items: AnalyticsRiskItem[]; totalMatched: number; limit: 20 }
export interface AnalyticsUpsellItem {
  id: string; kind: 'repeat_customer_open_request'; reference: string; sourceUrl: string; part: string;
  priorPaidOrders: number; lastPaidOrderAt: string; reason: string; suggestedAction: string;
}
export interface AnalyticsUpsell { method: 'observed_customer_requests_v1'; items: AnalyticsUpsellItem[]; totalMatched: number; limit: 20 }
export interface AnalyticsReport {
  checkedAt: string; timeZone: 'America/Chicago'; currency: 'USD'; sourceUrl: '/admin/analytics';
  status: 'available' | 'partial' | 'unavailable';
  window: { from: string; to: string; days: 90 | 180 | 365; completedDaysOnly: true };
  scope: { mode: 'operational'; label: string; classificationAvailable: boolean; orders: AnalyticsPopulation | null; quotes: AnalyticsPopulation | null };
  summary: AnalyticsSection<AnalyticsSummary>; revenue: AnalyticsSection<AnalyticsRevenue>; demand: AnalyticsSection<AnalyticsDemand>;
  risk: AnalyticsSection<AnalyticsRisk>; upsell: AnalyticsSection<AnalyticsUpsell>;
  quality: Array<{ code: string; section: string; message: string }>;
}

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const stamp = z.string().datetime()
const money = z.string().regex(/^\d+\.\d{2}$/).max(40)
const internalUrl = z.string().startsWith('/admin/').max(400).refine(value => !/[\u0000-\u001f]/.test(value))
const strings = z.array(z.string().max(1600)).max(30)
const forecast = <T extends z.ZodTypeAny>(value: T) => z.object({
  status: z.enum(['estimated', 'insufficient']), method: z.literal('trailing_8_week_mean'),
  horizon: z.object({ from: date, to: date, days: z.literal(28) }),
  training: z.object({ from: date, to: date, days: z.literal(56), recordCount: count, activeDays: count }),
  estimate: value.nullable(),
  backtest: z.object({ status: z.enum(['available', 'insufficient', 'not_supported']), folds: count, mae: value.nullable(), note: z.string().max(1600) }),
  reasons: strings,
}).superRefine((item, context) => { if ((item.status === 'estimated') !== (item.estimate !== null)) context.addIssue({ code: 'custom', message: 'Forecast eligibility and estimate disagree.' }) })
const section = <T extends z.ZodTypeAny>(data: T) => z.object({ status: z.enum(['available', 'partial', 'insufficient', 'unavailable']), data: data.nullable(), notes: strings, sources: strings })
  .superRefine((item, context) => { if ((item.status === 'unavailable') !== (item.data === null)) context.addIssue({ code: 'custom', message: 'Unavailable analytics must have null data.' }) })
const population = z.object({ included: count, explicitProduction: count, unreviewed: count, excludedTest: count })
export const analyticsReportSchema = z.object({
  checkedAt: stamp, timeZone: z.literal('America/Chicago'), currency: z.literal('USD'), sourceUrl: z.literal('/admin/analytics'), status: z.enum(['available', 'partial', 'unavailable']),
  window: z.object({ from: date, to: date, days: z.union([z.literal(90), z.literal(180), z.literal(365)]), completedDaysOnly: z.literal(true) }),
  scope: z.object({ mode: z.literal('operational'), label: z.string().max(240), classificationAvailable: z.boolean(), orders: population.nullable(), quotes: population.nullable() }),
  summary: section(z.object({ orders: count, paidOrders: count, paidOrderValue: money, quotes: count, quoteWins: count, quoteLosses: count, openQuotes: count, awaitingPaymentOrders: count, averagePaidOrderValue: money.nullable() })),
  revenue: section(z.object({ daily: z.array(z.object({ day: date, orders: count, paidOrders: count, paidOrderValue: money, quotes: count.nullable() })).max(365), forecast: forecast(money), populationStatuses: strings, basis: z.string().max(1600) })),
  demand: section(z.object({ measure: z.literal('quote_requests'), totalGroups: count, limit: z.literal(10), groups: z.array(z.object({ key: z.string().max(240), make: z.string().max(120), partType: z.string().max(120), windowRequests: count, last28Requests: count, previous28Requests: count, changePercent: z.number().finite().nullable(), forecast: forecast(z.number().finite().nonnegative()), sourceUrl: internalUrl })).max(10) })),
  risk: section(z.object({ method: z.literal('operational_followup_rules_v1'), churnProbability: z.null(), totalMatched: count, limit: z.literal(20), items: z.array(z.object({ id: z.string().max(160), kind: z.enum(['stale_quote', 'awaiting_payment', 'overdue_task', 'overdue_case']), priority: z.enum(['high', 'medium']), reference: z.string().max(200), recordType: z.enum(['quote', 'order', 'task', 'case']), sourceUrl: internalUrl, status: z.string().max(80), observedAt: stamp, reason: z.string().max(1600), ageDays: count, dueAt: stamp.nullable(), suggestedAction: z.string().max(1600) })).max(20) })),
  upsell: section(z.object({ method: z.literal('observed_customer_requests_v1'), totalMatched: count, limit: z.literal(20), items: z.array(z.object({ id: z.string().max(160), kind: z.literal('repeat_customer_open_request'), reference: z.string().max(200), sourceUrl: internalUrl, part: z.string().max(400), priorPaidOrders: count, lastPaidOrderAt: stamp, reason: z.string().max(1600), suggestedAction: z.string().max(1600) })).max(20) })),
  quality: z.array(z.object({ code: z.string().max(80), section: z.string().max(80), message: z.string().max(1600) })).max(50),
})
export function isAnalyticsReport(value: unknown): value is AnalyticsReport { return analyticsReportSchema.safeParse(value).success }
