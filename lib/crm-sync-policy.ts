import { z } from 'zod'
import { crmContactKeySchema } from '@/lib/crm-policy'

export const CRM_SYNC_RECORD_TYPES = ['order', 'quote', 'contact', 'chat', 'case'] as const
export type CrmSyncRecordType = typeof CRM_SYNC_RECORD_TYPES[number]
export const CRM_DATA_SCOPES = ['operational', 'test', 'unreviewed', 'all'] as const
export type CrmDataScope = typeof CRM_DATA_SCOPES[number]
export const CRM_MATCH_STATUSES = ['unreviewed', 'linked', 'standalone', 'ambiguous', 'stale'] as const
export type CrmMatchStatus = typeof CRM_MATCH_STATUSES[number]
export type CrmClassification = 'unreviewed' | 'production' | 'test'
const line = (max: number) => z.string().trim().max(max).refine(value => !/[\u0000-\u001f]/.test(value), 'Use a single line of text.')
const recordId = z.string().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/)
const fingerprint = z.string().regex(/^[a-f0-9]{32}$/)
const version = z.number().int().nonnegative().max(2147483646)
const reason = line(500).refine(value => value.length >= 3, 'Record the reason for this review.')
const record = { recordType: z.enum(CRM_SYNC_RECORD_TYPES), recordId }
const envelope = { requestId: z.string().uuid() }
export const crmSyncQuerySchema = z.object({
  view: z.enum(['records', 'runs', 'events', 'followups']).default('records'),
  recordType: z.enum(CRM_SYNC_RECORD_TYPES).optional(), recordId: recordId.optional(),
  status: z.enum(CRM_MATCH_STATUSES).optional(), scope: z.enum(CRM_DATA_SCOPES).default('operational'),
  q: line(160).default(''), page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
}).strict().refine(value => !value.recordId || Boolean(value.recordType), 'Choose the source type with a record ID.')
export const crmSyncMutationSchema = z.discriminatedUnion('action', [
  z.object({ ...envelope, action: z.literal('sync'), limit: z.number().int().min(1).max(100).default(100) }).strict(),
  z.object({ ...envelope, ...record, action: z.literal('classify'), expectedVersion: version, isTest: z.boolean().nullable(), reason }).strict(),
  z.object({ ...envelope, ...record, action: z.literal('resolve'), expectedVersion: version, sourceFingerprint: fingerprint,
    contactKey: crmContactKeySchema.nullable(), orderId: recordId.nullable().default(null), reason }).strict(),
  z.object({ ...envelope, ...record, action: z.literal('reset_match'), expectedVersion: version, sourceFingerprint: fingerprint, reason }).strict(),
])
export type CrmSyncMutation = z.input<typeof crmSyncMutationSchema>
export type CrmSyncParsedMutation = z.output<typeof crmSyncMutationSchema>
export interface CrmMatchCandidate {
  contactKey: string; label: string; email: string | null; phone: string | null;
  sourceCount: number; orderCount: number; reason: 'exact_email' | 'exact_phone' | 'authoritative_order';
  sourceUrl: string
}
export interface CrmSyncRecord {
  recordType: CrmSyncRecordType; recordId: string; label: string; sourceUrl: string;
  name: string | null; email: string | null; phone: string | null; status: string; updatedAt: string;
  contactKey: string | null; baseContactKey: string; relatedOrderId: string | null;
  matchStatus: CrmMatchStatus; proposedStatus: 'linked' | 'standalone' | 'ambiguous';
  reasonCodes: string[]; candidates: CrmMatchCandidate[]; candidatesTruncated: boolean;
  sourceFingerprint: string; version: number; reviewed: boolean; classification: CrmClassification;
  classificationVersion: number; classificationReason: string; excludedByParentTest: boolean;
}
export interface CrmSyncRun {
  id: string; requestId: string; actorName: string; processed: number; linked: number;
  ambiguous: number; standalone: number; remaining: number; createdAt: string
}
export interface CrmSyncEvent {
  id: string; requestId: string; action: string; recordType: CrmSyncRecordType | null;
  recordId: string | null; actorName: string; detail: Record<string, unknown>; createdAt: string
}
export interface CrmDueFollowup {
  id: string; kind: 'task' | 'case'; label: string; status: string; ownerId: string | null;
  ownerName: string | null; dueAt: string; overdue: boolean; sourceUrl: string;
  sourceType: CrmSyncRecordType | null; sourceId: string | null; classification: CrmClassification;
}
export interface CrmSyncSnapshot {
  available: true; checkedAt: string; view: 'records' | 'runs' | 'events' | 'followups'; scope: CrmDataScope;
  records: CrmSyncRecord[]; runs: CrmSyncRun[]; events: CrmSyncEvent[]; followups: CrmDueFollowup[];
  pagination: { page: number; pageSize: number; total: number; hasMore: boolean };
  summary: { sourceRecords: number; pending: number; linked: number; ambiguous: number; stale: number;
    confirmedTest: number; confirmedProduction: number; unreviewed: number; overdueTasks: number; overdueCases: number };
  backgroundSync: { enabled: boolean; maxBatchSize: 100; schedule: 'daily' }; lastRun: CrmSyncRun | null; sourceUrl: '/admin/crm'; note: string; vinAvailable: false;
}
export interface CrmSyncReceipt {
  success: true; requestId: string; action: CrmSyncParsedMutation['action']; duplicate: boolean;
  recordType: CrmSyncRecordType | null; recordId: string | null; version: number | null;
  run: CrmSyncRun | null; message: string; sourceUrl: '/admin/crm';
}
