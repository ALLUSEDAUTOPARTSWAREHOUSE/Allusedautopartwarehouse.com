import { z } from 'zod'

export const MARKETING_PLATFORMS = ['google_ads', 'meta_ads'] as const
export type MarketingPlatform = typeof MARKETING_PLATFORMS[number]
export const marketingPlatformSchema = z.enum(MARKETING_PLATFORMS)
export const marketingCurrencySchema = z.enum(['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD'])
export type MarketingCurrency = z.infer<typeof marketingCurrencySchema>
export const marketingDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value, 'Use a valid date.')
export function moneyToMicros(value: string): string {
  if (!/^\d{1,9}(?:\.\d{1,6})?$/.test(value)) throw new Error('Use a positive decimal amount with at most six decimal places.')
  const [whole, fraction = ''] = value.split('.')
  return (BigInt(whole) * BigInt(1000000) + BigInt(fraction.padEnd(6, '0'))).toString()
}
export function microsToMoney(value: string): string {
  if (!/^-?\d{1,25}$/.test(value)) throw new Error('Invalid recorded amount.')
  const amount = BigInt(value), sign = amount < BigInt(0) ? '-' : '', absolute = amount < BigInt(0) ? -amount : amount
  const fraction = (absolute % BigInt(1000000)).toString().padStart(6, '0').replace(/0+$/, '').padEnd(2, '0')
  return `${sign}${absolute / BigInt(1000000)}.${fraction}`
}
const amount = z.string().trim().regex(/^\d{1,9}(?:\.\d{1,6})?$/).refine(value => { try { return BigInt(moneyToMicros(value)) > BigInt(0) } catch { return false } }, 'Enter an amount greater than zero.')
const singleLine = (max: number) => z.string().trim().min(1).max(max).refine(value => !/[\u0000-\u001f]/.test(value), 'Use one line of text.')
export const marketingRangeSchema = z.object({ from: marketingDaySchema, to: marketingDaySchema }).strict().refine(value => {
  const days = (Date.parse(value.to) - Date.parse(value.from)) / 86400000
  return days >= 0 && days <= 30
}, 'Choose a date range of at most 31 days.')
export const marketingEntrySchema = z.object({
  requestId: z.string().uuid(), kind: z.enum(['investment', 'expense']), amount,
  currency: marketingCurrencySchema, occurredOn: marketingDaySchema,
  platform: z.enum(['general', 'google_ads', 'meta_ads', 'justcall', 'resend']),
  category: z.enum(['advertising', 'inventory', 'shipping', 'software', 'payroll', 'other']),
  description: singleLine(240), reference: z.string().trim().max(120).optional().default(''),
}).strict()
export const marketingBudgetSchema = z.object({ requestId: z.string().uuid(), platform: marketingPlatformSchema, targetId: z.string().regex(/^[1-9]\d{0,29}$/), amount, currency: marketingCurrencySchema }).strict()
export const marketingActionSchema = z.discriminatedUnion('action', [
  marketingEntrySchema.extend({ action: z.literal('record_entry') }),
  marketingBudgetSchema.extend({ action: z.literal('prepare_budget') }),
  z.object({ action: z.literal('decide_budget'), proposalId: z.string().uuid(), decision: z.enum(['approve', 'deny']) }).strict(),
  z.object({ action: z.literal('reconcile_budget'), proposalId: z.string().uuid() }).strict(),
  z.object({ action: z.literal('sync_spend'), platform: marketingPlatformSchema, from: marketingDaySchema, to: marketingDaySchema }).strict(),
  z.object({ action: z.literal('set_auto_sync'), platform: marketingPlatformSchema, enabled: z.boolean() }).strict(),
])
export type MarketingEntryInput = z.input<typeof marketingEntrySchema>
export type MarketingBudgetInput = z.input<typeof marketingBudgetSchema>
export interface MarketingProviderConfiguration {
  platform: MarketingPlatform
  configured: boolean
  accountId: string | null
  credentials: Array<{ name: string; set: boolean }>
  dashboardUrl: string
  setupUrl: string
}
export interface MarketingBudgetTarget {
  platform: MarketingPlatform
  accountId: string
  targetId: string
  name: string
  currency: MarketingCurrency
  amountMicros: string
  timeZone: string
  shared: boolean
  affectedCount: number | null
  state: string
  resourceName: string
}
export interface MarketingSpendDay { day: string; amountMicros: string }
export interface MarketingSpendSnapshot {
  platform: MarketingPlatform; accountId: string; currency: MarketingCurrency; timeZone: string
  from: string; to: string; days: MarketingSpendDay[]; checkedAt: string
}
export interface MarketingEntry {
  id: string; kind: 'investment' | 'expense'; amount: string; currency: MarketingCurrency; occurredOn: string
  platform: string; category: string; description: string; reference: string; actorName: string; createdAt: string
}
export type BudgetProposalStatus = 'pending' | 'executing' | 'completed' | 'denied' | 'expired' | 'stale' | 'failed' | 'unknown'
export interface MarketingBudgetProposal {
  id: string; status: BudgetProposalStatus; target: MarketingBudgetTarget
  previousAmount: string; requestedAmount: string; createdAt: string; expiresAt: string
  actorEmail: string; canApprove: boolean; result: string | null
  reconcileAfter: string | null
}
export interface MarketingOverview {
  checkedAt: string; range: { from: string; to: string }; page: number; pageSize: number; totalEntries: number
  entries: MarketingEntry[]
  totals: Array<{ currency: string; investmentsRecorded: string; manualExpenses: string; syncedAdSpend: string }>
  spend: Array<{ platform: MarketingPlatform; accountId: string; day: string; currency: string; amount: string; timeZone: string; syncedAt: string }>
  proposals: MarketingBudgetProposal[]
  providers: Array<MarketingProviderConfiguration & { autoSync: boolean; lastSyncAt: string | null; lastSyncStatus: string | null; lastSyncMessage: string | null }>
  limitations: string[]
}
