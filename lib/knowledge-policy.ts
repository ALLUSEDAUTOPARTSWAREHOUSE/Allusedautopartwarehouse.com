import { z } from 'zod'
import { STAFF_ROLES } from '@/lib/staff-access'

export const KNOWLEDGE_CATEGORIES = ['fitment', 'engines', 'transmissions', 'parts_catalog', 'sourcing', 'sales_objections', 'customer_support', 'shipping_orders', 'returns_disputes', 'payments_quotes', 'policies', 'workshop_guidance', 'part_history', 'customer_history', 'marketing_content', 'general'] as const
export type KnowledgeCategory = typeof KNOWLEDGE_CATEGORIES[number]
export const KNOWLEDGE_CATEGORY_LABELS: Record<KnowledgeCategory, string> = {
  fitment: 'Fitment verification', engines: 'Engines', transmissions: 'Transmissions', sourcing: 'Buying and sourcing',
  sales_objections: 'Sales objections', customer_support: 'Customer support', shipping_orders: 'Shipping and orders',
  returns_disputes: 'Returns and disputes', payments_quotes: 'Payments and quotes', policies: 'Approved policies', workshop_guidance: 'Workshop questions', part_history: 'Part history', customer_history: 'Customer and team history', parts_catalog: 'Other parts and assemblies', marketing_content: 'Content and reputation', general: 'General guidance',
}
export const KNOWLEDGE_COLLECTIONS = ['all', 'faq', 'rebuttal', 'history'] as const
export type KnowledgeCollection = typeof KNOWLEDGE_COLLECTIONS[number]
export const KNOWLEDGE_COLLECTION_LABELS: Record<KnowledgeCollection, string> = { all: 'All guidance', faq: 'FAQs', rebuttal: 'Rebuttals', history: 'History playbooks' }
export function inKnowledgeCollection(item: Pick<KnowledgeValues, 'title' | 'category'>, collection: KnowledgeCollection) {
  return collection === 'all' || (collection === 'faq' && /^FAQ:/i.test(item.title))
    || (collection === 'rebuttal' && item.category === 'sales_objections')
    || (collection === 'history' && ['part_history', 'customer_history'].includes(item.category))
}
export const KNOWLEDGE_ROLES = STAFF_ROLES
export type KnowledgeRole = typeof KNOWLEDGE_ROLES[number]
export type KnowledgeValues = {
  title: string; category: KnowledgeCategory; partType: 'engine' | 'transmission' | 'general'; brand: string | null;
  summary: string; content: string; audience: KnowledgeRole[]; sourceLabel: string
}
export type KnowledgeStarter = Omit<KnowledgeValues, 'brand'> & { id: string; brand?: string | null }
export type KnowledgeArticle = KnowledgeValues & {
  id: string; origin: 'builtin' | 'managed'; version: string; status: 'published'; updatedAt: string | null; publishedAt: string | null; sourceUrl: string
}
export type KnowledgeDocument = {
  id: string; origin: 'managed'; version: string; status: 'draft' | 'published' | 'unpublished';
  values: KnowledgeValues; draft: KnowledgeValues | null; updatedAt: string; publishedAt: string | null
}
export type KnowledgeSearchResult = {
  articles: KnowledgeArticle[]; page: number; hasMore: boolean; pageSize: 20; scope: 'published_for_role' | 'published_all'; checkedAt: string; storageReady: boolean
}
export type KnowledgeAdminListItem = Pick<KnowledgeValues, 'title' | 'category' | 'partType' | 'brand' | 'summary' | 'sourceLabel'> & {
  id: string; version: string; status: 'draft' | 'published' | 'unpublished'; hasDraft: boolean; updatedAt: string; publishedAt: string | null
}
export type KnowledgeAdminSearchResult = {
  articles: KnowledgeAdminListItem[]; page: number; hasMore: boolean; pageSize: 20; checkedAt: string; storageReady: boolean
}
export type KnowledgeMutationResult = { document: KnowledgeDocument; message: string; requestId: string; intent: 'create_draft' | 'save_draft' | 'publish' | 'unpublish'; duplicate?: boolean }
export type KnowledgeRevision = { id: string; articleId: string; actor: { id: string; name: string; email: string; role: string }; intent: KnowledgeMutationResult['intent']; previousVersion: string | null; nextVersion: string; createdAt: string; document: KnowledgeDocument }
export type KnowledgeHistoryResult = { events: KnowledgeRevision[]; articleId: string | null; page: number; pageSize: 20; hasMore: boolean; checkedAt: string }
export const knowledgeHistorySchema = z.object({ articleId: z.string().uuid().optional(), page: z.number().int().min(1).max(1000).default(1) }).strict()
export const knowledgeSearchSchema = z.object({
  q: z.string().trim().max(120).default(''), brand: z.string().max(60).regex(/^[a-z0-9-]+$/).optional(),
  category: z.enum(KNOWLEDGE_CATEGORIES).optional(), partType: z.enum(['engine', 'transmission', 'general']).optional(),
  page: z.number().int().min(1).max(1000).default(1),
  collection: z.enum(KNOWLEDGE_COLLECTIONS).default('all'),
}).strict()
export const knowledgeValuesSchema = z.object({
  title: z.string().trim().min(2).max(160), category: z.enum(KNOWLEDGE_CATEGORIES), partType: z.enum(['engine', 'transmission', 'general']),
  brand: z.string().max(60).regex(/^[a-z0-9-]+$/).nullable().default(null), summary: z.string().trim().max(500),
  // Content is deliberately not trimmed: imported words, spacing and line endings must survive an exact round trip.
  content: z.string().min(1).max(24000), audience: z.array(z.enum(KNOWLEDGE_ROLES)).min(1).max(KNOWLEDGE_ROLES.length).refine(roles => new Set(roles).size === roles.length, 'Choose each department once.'),
  sourceLabel: z.string().trim().min(2).max(160),
}).strict()
export const knowledgeMutationSchema = z.object({
  intent: z.enum(['create_draft', 'save_draft', 'publish', 'unpublish']), requestId: z.string().uuid(),
  articleId: z.string().uuid().optional(), expectedVersion: z.string().regex(/^[a-f0-9]{64}$/).optional(), values: knowledgeValuesSchema.optional(),
}).strict().superRefine((input, context) => {
  if (input.intent === 'create_draft' && (input.articleId !== undefined || input.expectedVersion !== undefined)) context.addIssue({ code: 'custom', message: 'A new article must not include an existing article ID or version.' })
  if (input.intent !== 'create_draft' && (!input.articleId || !input.expectedVersion)) context.addIssue({ code: 'custom', message: 'Open the saved article and include its current version.' })
  if (input.intent !== 'unpublish' && !input.values) context.addIssue({ code: 'custom', message: 'Include the reviewed article content.' })
})
