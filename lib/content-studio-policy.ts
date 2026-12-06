import { z } from 'zod'
import { isAssistantModelChoice } from '@/lib/ai/model-presets'
import { productEditorTargetSchema, type ProductEditorTarget, type ProductEditorValues } from '@/lib/product-editor-policy'

export const CONTENT_FORMATS = ['listing', 'buyer_guide', 'faq', 'landing_page'] as const
export type ContentFormat = typeof CONTENT_FORMATS[number]
export const CONTENT_PARTS = ['engine', 'transmission', 'starter', 'alternator', 'sensor', 'transfer-case', 'differential', 'other'] as const
export const CONTENT_PART_LABELS: Record<typeof CONTENT_PARTS[number], string> = { engine: 'Engine', transmission: 'Transmission', starter: 'Starter', alternator: 'Alternator', sensor: 'Sensor', 'transfer-case': 'Transfer case', differential: 'Differential', other: 'Auto part' }
const topic = z.object({ brand: z.string().min(1).max(60).regex(/^[a-z0-9-]+$/), part: z.enum(CONTENT_PARTS) }).strict()
const model = z.string().refine(isAssistantModelChoice, 'Choose a supported model.').default('default')
const contentId = z.string().uuid().transform(value => value.toLowerCase())
const generation = { requestId: contentId, engine: z.enum(['template', 'ai']).default('template'), model, audience: z.enum(['customer', 'sales', 'mechanic']).default('customer') }
export const contentGenerateSchema = z.discriminatedUnion('format', [
  z.object({ ...generation, action: z.literal('generate'), format: z.literal('listing'), target: productEditorTargetSchema }).strict(),
  z.object({ ...generation, action: z.literal('generate'), format: z.enum(['buyer_guide', 'faq', 'landing_page']), topic, days: z.union([z.literal(30), z.literal(90)]).default(90) }).strict(),
])
export const contentReviewSchema = z.object({ action: z.enum(['approve', 'reject', 'save_product_draft', 'publish_page', 'unpublish_page']), requestId: contentId, runId: contentId, expectedRevision: contentId, reason: z.string().trim().min(3).max(500) }).strict()
export const contentMutationSchema = z.union([contentGenerateSchema, contentReviewSchema])
export type ContentGenerationInput = z.output<typeof contentGenerateSchema>
export type ContentReviewInput = z.output<typeof contentReviewSchema>
export type ContentMutationInput = z.input<typeof contentMutationSchema>
export const CONTENT_SECTIONS = ['recorded_details', 'fitment_check', 'condition_check', 'quote_next_steps', 'workshop_checklist'] as const
export const contentPlanSchema = z.object({ titleStyle: z.enum(['vehicle_first', 'part_first']), sections: z.array(z.enum(CONTENT_SECTIONS)).min(3).max(5).refine(values => new Set(values).size === values.length && values.includes('recorded_details') && values.includes('fitment_check'), 'Include distinct recorded-details and fitment sections.'), tone: z.enum(['clear', 'technical']) }).strict()
export type ContentPlan = z.infer<typeof contentPlanSchema>
export const DEFAULT_CONTENT_PLAN: ContentPlan = { titleStyle: 'vehicle_first', sections: ['recorded_details', 'fitment_check', 'condition_check', 'quote_next_steps'], tone: 'clear' }
export type ContentFacts = { make: string | null; model: string | null; year: string | null; part: string | null; condition: string | null; vin: string | null; mileage: string | null; engine: string | null; transmission: string | null; warranty: string | null }
export type ContentEvidence = { kind: 'product' | 'demand'; label: string; sourceUrl: string; fingerprint: string; facts: ContentFacts; product?: { target: ProductEditorTarget; version: string; values: ProductEditorValues }; topic?: { brand: string; part: typeof CONTENT_PARTS[number]; days: 30 | 90; enquiries: number }; checkedAt: string }
export type ContentDraft = { title: string; seoTitle: string; seoDescription: string; body: string; facts: { field: keyof ContentFacts; label: string; value: string | null }[]; faqs: { question: string; answer: string }[]; missingFields: string[]; notice: string }
export type ContentRunStatus = 'generating' | 'pending_review' | 'approved' | 'rejected' | 'saved_draft' | 'published' | 'failed' | 'handoff_pending'
export type ContentRun = { id: string; revision: string; format: ContentFormat; engine: 'template' | 'ai'; model: string | null; audience: string; status: ContentRunStatus; actorName: string; reviewedBy: string | null; reviewReason: string | null; createdAt: string; updatedAt: string; evidence: ContentEvidence; draft: ContentDraft | null; error: string | null; productEditorUrl: string | null; publicUrl: string | null; publicationNote: string }
export type ContentBacklog = { checkedAt: string; days: 90; population: string; topics: { brand: string; brandLabel: string; part: typeof CONTENT_PARTS[number]; enquiries: number; latestAt: string; sourceUrl: string }[]; limit: 30; note: string }
export type ContentStudioSnapshot = { runs: ContentRun[]; page: number; hasMore: boolean; checkedAt: string; templates: { id: string; label: string; text: string }[]; contactConfiguration: { primaryPhone: string; secondaryPhone: string | null; address: string | null; note: string } }

const factLabels: Record<keyof ContentFacts, string> = { make: 'Make', model: 'Model', year: 'Year', part: 'Part type', condition: 'Condition', vin: 'VIN', mileage: 'Mileage', engine: 'Engine specification', transmission: 'Transmission specification', warranty: 'Unit warranty terms' }
/** AI selects structure from fixed options. Every factual word comes from a
 * source field or reviewed guidance; arbitrary model prose cannot enter copy. */
export function renderContentDraft(evidence: ContentEvidence, format: ContentFormat, plan: ContentPlan = DEFAULT_CONTENT_PLAN): ContentDraft {
  const safe = contentPlanSchema.parse(plan), facts = evidence.facts
  const vehicle = [facts.year, facts.make, facts.model].filter(Boolean).join(' ')
  const part = facts.part || 'Auto part'
  const base = (safe.titleStyle === 'vehicle_first' ? `${vehicle} ${part}` : `${part} for ${vehicle || 'your vehicle'}`).trim()
  const suffix = format === 'listing' ? '' : format === 'faq' ? ' — fitment FAQ' : format === 'landing_page' ? ' — parts enquiry guide' : ' — buyer guide'
  const title = `${base}${suffix}`.slice(0, 150)
  const rows = (Object.keys(factLabels) as (keyof ContentFacts)[]).map(field => ({ field, label: factLabels[field], value: facts[field] }))
  const detailText = evidence.kind === 'product' ? rows.filter(row => row.value !== null).map(row => `${row.label}: ${row.value}`).join('\n') : `Parts enquiry topic: ${[facts.make, part].filter(Boolean).join(' ')}. This guide is a request checklist, not an offer for a specific unit.`
  const sections: Record<typeof CONTENT_SECTIONS[number], string> = {
    recorded_details: `Recorded details\n${detailText || 'Specific unit details have not been recorded.'}`,
    fitment_check: 'Fitment verification\nProvide the vehicle year, make, model and VIN, together with the required part number and engine or transmission specification. Have the supplier and installer verify the exact unit before ordering. A matching vehicle name alone does not establish compatibility.',
    condition_check: facts.condition ? `Condition and unit history\nRecorded condition: ${facts.condition}. Request unit-specific photos and available testing or history evidence. Condition labels do not establish mileage or service history.` : 'Condition and unit history\nAsk for the exact unit condition, photographs and available testing or history evidence before purchase. No unit condition, mileage or testing result is established by this guide.',
    quote_next_steps: 'Next steps\nAsk the team to confirm the specific unit, current price, availability, written warranty terms and delivery options. A quote or recorded product status is not a warehouse reservation or a confirmed dispatch date.',
    workshop_checklist: 'Installer checklist\nAsk the installer to compare the original part number, connectors, mounts, accessories and applicable programming requirements with the offered unit. The vehicle service information and the installer’s assessment should determine the installation procedure.',
  }
  const body = safe.sections.map(section => sections[section]).join('\n\n')
  const faqs = [
    { question: 'Will this part fit my vehicle?', answer: 'Compatibility requires verification of the exact unit, vehicle details and relevant part numbers. Provide the VIN and ask the supplier and installer to confirm fitment.' },
    { question: 'What mileage and warranty apply?', answer: `${facts.mileage ? `Recorded unit mileage: ${facts.mileage}. ` : 'Unit mileage is not established here. '}${facts.warranty ? `Recorded unit terms: ${facts.warranty}. Confirm the current written order terms before purchase.` : 'Ask for the unit history and current written warranty terms before purchase.'}` },
    { question: 'Is the part available and when will it arrive?', answer: 'Confirm current availability, destination and shipping options with the team. This content does not establish a reservation, dispatch or delivery date.' },
  ]
  return { title, seoTitle: title.slice(0, 70), seoDescription: `Review ${[facts.make, facts.model, part.toLowerCase()].filter(Boolean).join(' ')} details and the information needed to verify fitment, condition and an exact quote.`.slice(0, 160), body, facts: rows, faqs, missingFields: rows.filter(row => row.value === null).map(row => row.label), notice: 'Review against the exact product and current company terms before publication. Unknown VIN, mileage and warranty values remain unknown.' }
}
