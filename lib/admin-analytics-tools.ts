import 'server-only'
import { tool } from 'ai'
import { getAnalyticsReport } from '@/lib/admin-analytics'
import { analyticsQuerySchema } from '@/lib/admin-analytics-policy'

export function createAnalyticsAssistantTools() {
  return {
    getAnalyticsReport: tool({
      description: 'Read company analytics for 90, 180 or 365 completed business days (default 90): recorded totals, transparent eight-week-mean parts enquiry/revenue baselines, eligibility and historical-error limits, observable follow-up risks and actual repeat-customer open enquiries. Excludes explicitly confirmed test records and identifies unreviewed data. This is authenticated read-only evidence; no customer churn probabilities, model-invented numeric predictions, product fitment assumptions, sends or writes. The assistant receives a bounded 14-day series and at most 10 risk/opportunity examples; aggregate totals keep their full stated scope.',
      inputSchema: analyticsQuerySchema,
      execute: async input => {
        const report = await getAnalyticsReport(input)
        return {
          ...report,
          revenue: { ...report.revenue, data: report.revenue.data ? { ...report.revenue.data, daily: report.revenue.data.daily.slice(-14) } : null },
          risk: { ...report.risk, data: report.risk.data ? { ...report.risk.data, items: report.risk.data.items.slice(0, 10), limit: 10 } : null },
          upsell: { ...report.upsell, data: report.upsell.data ? { ...report.upsell.data, items: report.upsell.data.items.slice(0, 10), limit: 10 } : null },
          assistantSampleLimits: { dailyDays: 14, fullDailyDays: report.window.days, demandGroups: 10, riskSignals: 10, opportunities: 10 },
        }
      },
    }),
  }
}
