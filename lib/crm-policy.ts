import { z } from 'zod'

export const CRM_VIEWS = ['contacts', 'leads', 'orders', 'tasks'] as const
export type CrmView = typeof CRM_VIEWS[number]
export const CRM_TASK_STATUSES = ['open', 'in_progress', 'completed', 'cancelled'] as const
export type CrmTaskStatus = typeof CRM_TASK_STATUSES[number]
const text = (max: number) => z.string().trim().max(max).refine(value => !/[\u0000-\u001f]/.test(value), 'Use a single line of text.')
export const crmContactKeySchema = z.string().max(160).regex(/^(?:(?:email|phone):[a-f0-9]{32}|order:[A-Za-z0-9_-]{1,64}|quote:[0-9]+|manual:[a-f0-9-]{36})$/)
const staffId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/)
const date = z.string().datetime().max(40)
export const crmDataScopeSchema = z.enum(['operational', 'test', 'unreviewed', 'all'])
export const crmQuerySchema = z.object({
  view: z.enum(CRM_VIEWS).default('contacts'), search: text(160).default(''),
  page: z.coerce.number().int().min(1).max(100000).default(1), pageSize: z.coerce.number().int().min(1).max(50).default(25),
  status: text(40).optional(), scope: crmDataScopeSchema.default('operational'), tag: z.string().uuid().optional(),
}).strict()
export const crmCreateContactSchema = z.object({
  name: text(120).refine(value => value.length > 0),
  email: z.union([z.string().trim().email().max(200).transform(value => value.toLowerCase()), z.literal('')]).optional(),
  phone: text(40).optional(), company: text(160).optional(),
}).strict().superRefine((value, context) => {
  if (!value.email && (!value.phone || value.phone.replace(/\D/g, '').length < 7)) context.addIssue({ code: 'custom', message: 'Provide a valid email or phone number.' })
  if (value.phone && (value.phone.replace(/\D/g, '').length < 7 || value.phone.replace(/\D/g, '').length > 20)) context.addIssue({ code: 'custom', path: ['phone'], message: 'Provide a valid phone number.' })
})
export const crmCreateTaskSchema = z.object({
  contactKey: crmContactKeySchema, title: text(200).refine(value => value.length >= 3), ownerId: staffId,
  dueAt: date.nullable().optional(), sourceType: z.enum(['order', 'quote']).nullable().optional(), sourceId: text(120).nullable().optional(),
}).strict().superRefine((value, context) => {
  if (Boolean(value.sourceType) !== Boolean(value.sourceId)) context.addIssue({ code: 'custom', message: 'Choose both the source record type and ID.' })
})
export const crmUpdateTaskSchema = z.object({
  title: text(200).refine(value => value.length >= 3).optional(), ownerId: staffId.optional(), dueAt: date.nullable().optional(),
  status: z.enum(CRM_TASK_STATUSES).optional(), expectedUpdatedAt: date.optional(),
}).strict().refine(value => Object.keys(value).some(key => key !== 'expectedUpdatedAt'), 'Provide a task change.')
export const crmContactPatchSchema = z.object({
  name: text(120).refine(value => value.length > 0).optional(),
  email: z.union([z.string().trim().email().max(200).transform(value => value.toLowerCase()), z.literal('')]).optional(),
  phone: text(40).optional(), company: text(160).optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'Provide a contact change.')
export const crmTaskIdSchema = z.string().uuid()
export const crmNoteSchema = z.object({ contactKey: crmContactKeySchema, body: z.string().trim().min(1).max(4000) }).strict()
export const crmAssignmentSchema = z.object({ contactKey: crmContactKeySchema, ownerId: staffId.nullable() }).strict()
// Kept literal here so this schema module has no local imports; tests check these lists match
// the labels in lib/crm-activity-options.ts and the schedule logic in lib/crm-schedule.ts.
export const CRM_CALL_DISPOSITION_KEYS = ['answered', 'voicemail', 'no_answer', 'callback', 'interested', 'quote', 'not_interested', 'wrong_number', 'closed'] as const
export type CrmCallDisposition = typeof CRM_CALL_DISPOSITION_KEYS[number]
export const CRM_SCHEDULE_PRESET_KEYS = ['m15', 'm30', 'm60', 'm120', 'tomorrow', 'custom'] as const
export const CRM_SNOOZE_PRESET_KEYS = ['m15', 'm30', 'm60', 'm120', 'tomorrow'] as const
export const CRM_TAG_LIMIT = 200
export const crmTagLabelSchema = z.string().transform(value => value.trim().replace(/\s+/g, ' ')).pipe(z.string().min(1).max(40)
  .regex(/^[\p{L}\p{N}][\p{L}\p{N} &'+./_-]*$/u, "Tag names start with a letter or number and use letters, numbers, spaces and & ' + . / _ - only."))
export const crmScheduleSchema = z.object({
  preset: z.enum(CRM_SCHEDULE_PRESET_KEYS), timezone: z.string().max(64), localDateTime: z.string().max(16).optional(),
}).strict()
export const crmCallSchema = z.object({
  contactKey: crmContactKeySchema,
  disposition: z.enum(CRM_CALL_DISPOSITION_KEYS),
  note: z.string().trim().max(4000).default(''),
  callback: z.object({ schedule: crmScheduleSchema, ownerId: staffId }).strict().nullable().optional(),
}).strict().superRefine((value, context) => {
  if (value.disposition === 'callback' && !value.callback) context.addIssue({ code: 'custom', path: ['callback'], message: 'Schedule the requested callback.' })
})
export const crmCreateRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create_contact'), contact: crmCreateContactSchema }).strict(),
  z.object({ action: z.literal('create_task'), task: crmCreateTaskSchema }).strict(),
  z.object({ action: z.literal('add_note'), note: crmNoteSchema }).strict(),
  z.object({ action: z.literal('assign_contact'), assignment: crmAssignmentSchema }).strict(),
  z.object({ action: z.literal('add_tag'), tag: z.object({ contactKey: crmContactKeySchema, label: crmTagLabelSchema }).strict() }).strict(),
  z.object({ action: z.literal('remove_tag'), tag: z.object({ contactKey: crmContactKeySchema, tagId: z.string().uuid() }).strict() }).strict(),
  z.object({ action: z.literal('log_call'), call: crmCallSchema }).strict(),
])
export const crmUpdateRequestSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('update_task'), id: crmTaskIdSchema, patch: crmUpdateTaskSchema }).strict(),
  z.object({ action: z.literal('update_contact'), id: z.string().uuid(), expectedUpdatedAt: date, patch: crmContactPatchSchema }).strict(),
  z.object({ action: z.literal('snooze_task'), id: crmTaskIdSchema, expectedUpdatedAt: date, schedule: crmScheduleSchema.extend({ preset: z.enum(CRM_SNOOZE_PRESET_KEYS) }).omit({ localDateTime: true }).strict() }).strict(),
])

export interface CrmOwner { id: string; name: string; role: string }
export interface CrmManualContact {
  id: string; name: string; email: string | null; phone: string | null; company: string | null; updatedAt: string
}
export interface CrmContact {
  key: string; name: string; email: string | null; phone: string | null; company: string | null; manual: boolean
  ownerId: string | null; ownerName: string | null; ordersCount: number; leadsCount: number; paidTotal: number; lastActivity: string | null
  manualId: string | null; manualUpdatedAt: string | null; manualValues: CrmManualContact | null; origin: 'manual' | 'source' | 'mixed'
}
export interface CrmLead { id: string; contactKey: string; reference: string; part: string; status: string; quoteAmount: number | null; createdAt: string; updatedAt: string; sourceUrl: string }
export interface CrmOrder { id: string; contactKey: string; orderNumber: string; status: string; totalAmount: number; createdAt: string; updatedAt: string; sourceUrl: string }
export interface CrmTask {
  id: string; contactKey: string; title: string; status: CrmTaskStatus; dueAt: string | null
  ownerId: string; ownerName: string | null; sourceType: 'order' | 'quote' | null; sourceId: string | null; sourceUrl: string | null
  createdAt: string; updatedAt: string; completedAt: string | null
}
export interface CrmTaskDetail { task: CrmTask; checkedAt: string; scope: 'operational' | 'test' | 'unreviewed' | 'all' }
export interface CrmNote { id: string; body: string; authorName: string; createdAt: string }
export interface CrmTag { id: string; label: string }
export interface CrmTagSummary extends CrmTag { contacts: number }
export interface CrmCall { id: string; disposition: CrmCallDisposition; dispositionLabel: string; note: string; callbackTaskId: string | null; actorName: string; createdAt: string }
export type CrmTaskHistoryAction = 'created' | 'updated' | 'snoozed' | 'rescheduled' | 'completed' | 'cancelled' | 'reopened'
export interface CrmTaskHistory { id: string; taskId: string; action: CrmTaskHistoryAction; fromDueAt: string | null; toDueAt: string | null; fromStatus: string | null; toStatus: string; timezone: string | null; actorName: string; createdAt: string }
export interface CrmTagHistory { id: string; tagId: string; tagLabel: string; action: 'added' | 'removed'; actorName: string; createdAt: string }
/** A call copied from JustCall. `contactNumber` is the customer number JustCall reported, which matched one of the contact's numbers when it was saved. */
export interface CrmJustCallCall {
  id: string; contactNumber: string; direction: 'incoming' | 'outgoing' | null; callType: string | null; disposition: string | null
  agentName: string | null; agentEmail: string | null; lineNumber: string | null; calledAt: string | null; durationSeconds: number | null; lastSyncedAt: string
}
export interface CrmJustCallHistory { configured: boolean; available: boolean; calls: CrmJustCallCall[]; lastSyncedAt: string | null }
export interface CrmJustCallSyncResult {
  success: true; contactKey: string; numbersChecked: string[]; numbersSkipped: number; received: number; saved: number; added: number; unmatched: number; complete: boolean; checkedAt: string
  justcall: CrmJustCallHistory
}
export const crmJustCallSyncSchema = z.object({ scope: crmDataScopeSchema.default('operational') }).strict()
export interface CrmSnapshot {
  available: true; checkedAt: string; view: CrmView; scope: 'operational' | 'test' | 'unreviewed' | 'all'; items: Array<CrmContact | CrmLead | CrmOrder | CrmTask>
  pagination: { page: number; pageSize: number; total: number; hasMore: boolean }
  summary: { contacts: number; leads: number; orders: number; openTasks: number; overdueTasks: number }
  owners: CrmOwner[]; pipeline: Array<{ status: string; count: number }>; sourceUrl: string; currency: 'USD'; note: string
  tags: CrmTagSummary[]; tag: string | null
}
export interface CrmContactDetail {
  requestedKey: string; resolution: { requestedKey: string; canonicalKey: string; alias: boolean; reason: 'source_key' | 'current_unique_alias' };
  scope: 'operational' | 'test' | 'unreviewed' | 'all'; contact: CrmContact; leads: CrmLead[]; orders: CrmOrder[]; tasks: CrmTask[]; notes: CrmNote[]; checkedAt: string
  tags: CrmTag[]; calls: CrmCall[]; taskHistory: CrmTaskHistory[]; tagHistory: CrmTagHistory[]; justcall: CrmJustCallHistory
  limits: { leads: number; orders: number; tasks: number; notes: number }
  truncated: { leads: boolean; orders: boolean; tasks: boolean; notes: boolean }
}
