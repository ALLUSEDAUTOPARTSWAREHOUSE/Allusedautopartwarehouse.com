import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { PortalAccessError, requirePortalEmployee, verifyPortalEmployee, type PortalEmployee } from '@/lib/portal-employee'
import { CRM_IDENTITY_CTES, crmScopeSql } from '@/lib/crm-identity'
import {
  crmSyncMutationSchema, crmSyncQuerySchema,
  type CrmSyncParsedMutation, type CrmMatchCandidate, type CrmSyncRecord, type CrmSyncRecordType,
  type CrmSyncReceipt, type CrmSyncRun, type CrmSyncEvent, type CrmDueFollowup, type CrmSyncSnapshot,
} from '@/lib/crm-sync-policy'

type Row = Record<string, unknown>
type Client = Pick<PoolClient, 'query'>
type CrmSyncActor = PortalEmployee | { source: 'system'; id: 'system:crm-sync'; name: 'CRM background sync' }
const SYSTEM: CrmSyncActor = Object.freeze({ source: 'system', id: 'system:crm-sync', name: 'CRM background sync' })
const string = (value: unknown) => value == null ? null : String(value)
const iso = (value: unknown) => value instanceof Date ? value.toISOString() : String(value)
const truth = (value: unknown) => value === true || value === 1 || value === 'true'
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const escaped = (value: string) => value ? `%${value.replace(/[\\%_]/g, '\\$&')}%` : null
const json = <T>(value: unknown, fallback: T): T => { if (typeof value === 'string') { try { return JSON.parse(value) as T } catch { return fallback } }; return value == null ? fallback : value as T }
const classification = (value: unknown) => value == null ? 'unreviewed' as const : truth(value) ? 'test' as const : 'production' as const
const sourceUrl = (type: CrmSyncRecordType, id: string, parent?: string | null) => {
  if (type === 'order') return `/admin/order-operations/${encodeURIComponent(id)}`
  if (type === 'quote') return `/admin/quotes?recordId=${encodeURIComponent(id)}`
  if (type === 'chat') return `/admin/chats?conversationId=${encodeURIComponent(id)}`
  if (type === 'case') return `/admin/order-operations/${encodeURIComponent(parent || '')}?caseId=${encodeURIComponent(id)}`
  return '/admin/crm'
}
export class CrmSyncError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_CRM_SYNC_REQUEST') { super(message); this.name = 'CrmSyncError' }
}
function errorFor(error: unknown): CrmSyncError {
  if (error instanceof CrmSyncError) return error
  if (error instanceof PortalAccessError) return new CrmSyncError(error.message, error.status, error.code)
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (code === '42P01' || code === '42703') return new CrmSyncError('CRM matching or its source storage is unavailable. Apply the reviewed CRM sync migration and verify the commerce, CRM, chat and order-case schema.', 503, 'CRM_SYNC_STORAGE_UNAVAILABLE')
  if (code === '40001' || code === '40P01') return new CrmSyncError('The source or access changed during review. Refresh and retry the same request after reviewing current records.', 409, 'CRM_SYNC_CONCURRENT_CHANGE')
  return new CrmSyncError('CRM matching could not be confirmed. Refresh this request before retrying with the same request ID.', 503, 'CRM_SYNC_UNAVAILABLE')
}
function parse<T>(schema: { safeParse(input: unknown): { success: true; data: T } | { success: false } }, raw: unknown): T {
  const value = schema.safeParse(raw)
  if (!value.success) throw new CrmSyncError('Use the documented CRM matching fields, source IDs, versions and request ID.')
  return value.data
}
const RUN_FIELDS = 'id,request_id,actor_name,processed,linked,ambiguous,standalone,remaining,created_at'
const run = (row: Row): CrmSyncRun => ({ id: String(row.id), requestId: String(row.request_id), actorName: String(row.actor_name), processed: Number(row.processed), linked: Number(row.linked), ambiguous: Number(row.ambiguous), standalone: Number(row.standalone), remaining: Number(row.remaining), createdAt: iso(row.created_at) })
const event = (row: Row): CrmSyncEvent => ({ id: String(row.id), requestId: String(row.request_id), actorName: String(row.actor_name), action: String(row.action), recordType: row.record_type as CrmSyncRecordType | null, recordId: string(row.record_id), detail: json<Row>(row.detail, {}), createdAt: iso(row.created_at) })
const SOURCE_SORT = "CASE record_type WHEN 'order' THEN 0 WHEN 'quote' THEN 1 WHEN 'contact' THEN 2 WHEN 'chat' THEN 3 ELSE 4 END,activity_at,record_id"
const PENDING = "match_status IN ('unreviewed','stale')"

const FOLLOWUP_CTE = `, due_records AS (
  SELECT t.id::text AS id,'task'::text AS kind,t.title AS label,t.status,t.owner_staff_id AS owner_id,owner.name AS owner_name,
    t.due_at,t.due_at<NOW() AS overdue,t.source_type,t.source_id,
    coalesce(r.is_test,m.is_test) AS is_test,coalesce(r.parent_is_test,FALSE) AS parent_is_test,
    coalesce(r.effective_is_test,m.effective_is_test,FALSE) AS effective_is_test,NULL::text AS parent_order_id
  FROM public.crm_tasks t LEFT JOIN public.staff_members owner ON owner.id=t.owner_staff_id
  LEFT JOIN crm_identity_records r ON r.record_type=t.source_type AND r.record_id=t.source_id
  LEFT JOIN public.crm_contacts mc ON mc.contact_key=t.contact_key AND t.source_type IS NULL
  LEFT JOIN crm_identity_records m ON m.record_type='contact' AND m.record_id=mc.id::text
  WHERE t.status IN ('open','in_progress') AND t.due_at IS NOT NULL
  UNION ALL
  SELECT c.id::text,'case',c.title,c.status,c.assigned_staff_id,owner.name,c.due_on::timestamptz,
    c.due_on<CURRENT_DATE,'case',c.id::text,r.is_test,r.parent_is_test,r.effective_is_test,c.order_id
  FROM public.order_ops_cases c JOIN crm_identity_records r ON r.record_type='case' AND r.record_id=c.id::text
  LEFT JOIN public.staff_members owner ON owner.id=c.assigned_staff_id
  WHERE c.status NOT IN ('settled','resolved','cancelled') AND c.due_on IS NOT NULL
)`

export function createCrmSyncService(deps: {
  database: Pick<Pool, 'connect'>; authorize: () => Promise<PortalEmployee>;
  verify?: typeof verifyPortalEmployee; now?: () => Date; automationEnabled?: () => boolean
}) {
  const verify = deps.verify || verifyPortalEmployee, now = deps.now || (() => new Date())
  const automationEnabled = deps.automationEnabled || (() => process.env.AUAPW_CRM_SYNC_ENABLED === 'true')
  async function authorize() {
    try { const actor = await deps.authorize(); if (!actor.administrator) throw new CrmSyncError('Full administrator access is required.', 403, 'FORBIDDEN'); return actor } catch (error) { throw errorFor(error) }
  }
  async function liveActor(client: Client, actor: CrmSyncActor) {
    if (actor.source === 'system') {
      if (!automationEnabled()) throw new CrmSyncError('Background CRM sync is disabled.', 409, 'CRM_SYNC_DISABLED')
      return
    }
    if (!actor.administrator) throw new CrmSyncError('Full administrator access is required.', 403, 'FORBIDDEN')
    await verify(client, actor, true)
    if (actor.source === 'owner') {
      if (!Number.isSafeInteger(actor.sessionVersion) || (actor.sessionVersion ?? -1) < 0) throw new CrmSyncError('Sign in again to verify owner credentials.', 401, 'AUTH_REVOKED')
      const current = (await client.query('SELECT session_version FROM public.admin_security_settings WHERE id=1 FOR SHARE')).rows[0]
      if (!current || Number(current.session_version) !== actor.sessionVersion) throw new CrmSyncError('Owner credentials changed while this request was waiting. Sign in again.', 401, 'AUTH_REVOKED')
    }
  }
  async function transaction<T>(work: (client: PoolClient) => Promise<T>) {
    let client: PoolClient | undefined, committing = false, failed = true
    try {
      client = await deps.database.connect(); await client.query('BEGIN')
      const result = await work(client); committing = true; await client.query('COMMIT'); failed = false; return result
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined)
      if (committing) throw new CrmSyncError('The CRM result may have been saved. Retry this exact request ID to read its receipt; do not create a new request.', 503, 'CRM_SYNC_SAVE_UNCERTAIN')
      throw errorFor(error)
    } finally { client?.release(failed) }
  }
  async function source(client: Client, type: CrmSyncRecordType, id: string, lock = false): Promise<Row> {
    if (lock) {
      const table = { order: 'orders', quote: 'leads', contact: 'crm_contacts', chat: 'chat_conversations', case: 'order_ops_cases' }[type]
      await client.query(`SELECT id FROM public.${table} WHERE id::text=$1 FOR SHARE`, [id])
    }
    const result = await client.query<Row>(`${CRM_IDENTITY_CTES} SELECT * FROM crm_identity_records WHERE record_type=$1 AND record_id=$2`, [type, id])
    if (!result.rows[0]) throw new CrmSyncError('The exact source record is unavailable. Refresh its original workspace.', 404, 'CRM_SOURCE_NOT_FOUND')
    return result.rows[0]
  }
  async function candidates(client: Client, row: Row): Promise<{ values: CrmMatchCandidate[]; truncated: boolean }> {
    const result = await client.query<Row>(`${CRM_IDENTITY_CTES} SELECT
        CASE WHEN $2::text IS NOT NULL THEN r.effective_contact_key ELSE r.auto_contact_key END AS candidate_key,
        max(r.name) AS name,max(r.email) AS email,max(r.phone) AS phone,count(*)::int AS source_count,
        count(*) FILTER(WHERE r.record_type='order')::int AS order_count
      FROM crm_identity_records r WHERE r.record_type IN ('order','quote','contact') AND r.effective_is_test=$1
        AND (($2::text IS NOT NULL AND r.record_type='order' AND r.record_id=$2)
          OR ($2::text IS NULL AND (($3::text<>'' AND r.match_email=$3) OR ($3::text='' AND $4::text<>'' AND r.match_phone=$4))))
      GROUP BY candidate_key ORDER BY candidate_key LIMIT 21`, [truth(row.effective_is_test), string(row.parent_order_id), String(row.match_email || ''), String(row.match_phone || '')])
    return { values: result.rows.slice(0, 20).map(item => ({
      contactKey: String(item.candidate_key), label: String(item.name || 'Source customer'), email: string(item.email), phone: string(item.phone), sourceCount: Number(item.source_count), orderCount: Number(item.order_count),
      reason: row.parent_order_id ? 'authoritative_order' : String(item.email || '').trim().toLowerCase() === row.match_email ? 'exact_email' : 'exact_phone',
      sourceUrl: `/admin/crm?contactKey=${encodeURIComponent(String(item.candidate_key))}`,
    })), truncated: result.rows.length > 20 }
  }
  function reasons(row: Row) {
    if (row.match_status !== 'stale' && truth(row.fresh)) return json<string[]>(row.reason_codes, [])
    if (row.record_type === 'case') return ['authoritative_order_id']
    if (Number(row.phone_email_count) > 1) return ['shared_phone_multiple_emails', 'manual_review_required']
    if (row.auto_status === 'ambiguous') return ['conflicting_manual_identity_anchors', 'manual_review_required']
    if (row.auto_status === 'linked') return row.match_email ? ['exact_normalized_email'] : ['unique_exact_phone']
    return row.match_email || row.match_phone ? ['no_additional_exact_contact'] : ['missing_usable_identity']
  }
  async function record(client: Client, row: Row): Promise<CrmSyncRecord> {
    const found = await candidates(client, row), type = row.record_type as CrmSyncRecordType
    return {
      recordType: type, recordId: String(row.record_id), label: String(row.label || row.record_id), sourceUrl: sourceUrl(type, String(row.record_id), string(row.parent_order_id)),
      name: string(row.name), email: string(row.email), phone: string(row.phone), status: String(row.status), updatedAt: iso(row.activity_at),
      contactKey: type === 'chat' && !found.values.length ? null : String(row.effective_contact_key), baseContactKey: String(row.base_contact_key), relatedOrderId: string(row.related_order_id),
      matchStatus: row.match_status as CrmSyncRecord['matchStatus'], proposedStatus: row.auto_status as CrmSyncRecord['proposedStatus'], reasonCodes: reasons(row), candidates: found.values, candidatesTruncated: found.truncated,
      sourceFingerprint: String(row.source_fingerprint), version: Number(row.sync_version), reviewed: truth(row.reviewed), classification: classification(row.is_test),
      classificationVersion: Number(row.classification_version), classificationReason: String(row.classification_reason || ''), excludedByParentTest: truth(row.parent_is_test),
    }
  }
  async function audit(client: Client, actor: CrmSyncActor, requestId: string, action: string, type: CrmSyncRecordType | null, id: string | null, detail: Row) {
    await client.query('INSERT INTO public.crm_sync_events(id,request_id,actor_id,actor_name,action,record_type,record_id,detail) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [randomUUID(), requestId, actor.id, actor.name, action, type, id, JSON.stringify(detail)])
  }
  async function saveMatch(client: Client, actor: CrmSyncActor, requestId: string, row: Row, decision?: { contactKey: string; orderId: string | null; standalone: boolean; reason: string }, reset = false) {
    // A changed manually reviewed association never silently becomes a new
    // automatic association. It returns to review until explicitly resolved/reset.
    const expiredReview = !decision && !reset && truth(row.reviewed) && row.match_status === 'stale'
    const key = decision?.contactKey || (expiredReview ? String(row.base_contact_key) : String(row.auto_contact_key))
    const status = decision ? decision.standalone ? 'standalone' : 'linked' : expiredReview ? 'ambiguous' : String(row.auto_status)
    const method = decision || expiredReview ? 'manual_review' : String(row.auto_method)
    const reasonCodes = decision ? ['explicit_administrator_review'] : expiredReview ? ['reviewed_source_changed', 'manual_review_required'] : reasons({ ...row, fresh: false, match_status: 'stale' })
    const orderId = row.parent_order_id ? String(row.parent_order_id) : decision?.orderId || null
    const result = await client.query<Row>(`INSERT INTO public.crm_sync_records(record_type,record_id,source_fingerprint,match_fingerprint,contact_key,related_order_id,match_status,match_method,reason_codes,reviewed,version,updated_by,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,$11,NOW())
      ON CONFLICT(record_type,record_id) DO UPDATE SET source_fingerprint=EXCLUDED.source_fingerprint,match_fingerprint=EXCLUDED.match_fingerprint,
        contact_key=EXCLUDED.contact_key,related_order_id=EXCLUDED.related_order_id,match_status=EXCLUDED.match_status,match_method=EXCLUDED.match_method,
        reason_codes=EXCLUDED.reason_codes,reviewed=EXCLUDED.reviewed,version=crm_sync_records.version+1,updated_by=EXCLUDED.updated_by,updated_at=NOW()
      RETURNING version`, [row.record_type, row.record_id, row.source_fingerprint, row.match_fingerprint, key, orderId, status, method, JSON.stringify(reasonCodes), Boolean(decision || expiredReview), actor.id])
    await audit(client, actor, requestId, decision ? 'match_reviewed' : reset ? 'match_review_reset' : 'source_matched', row.record_type as CrmSyncRecordType, String(row.record_id), {
      previousVersion: Number(row.sync_version), version: Number(result.rows[0].version), matchStatus: status, method, reasonCodes,
      relatedOrderId: orderId, ...(decision ? { reviewReason: decision.reason } : {}),
    })
    return { version: Number(result.rows[0].version), status }
  }
  async function getCrmSyncSnapshot(raw: unknown = {}): Promise<CrmSyncSnapshot> {
    const actor = await authorize(), input = parse(crmSyncQuerySchema, raw)
    return transaction(async client => {
      await liveActor(client, actor)
      const scope = crmScopeSql('r', input.scope), offset = (input.page - 1) * input.pageSize, pattern = escaped(input.q)
      const metrics = (await client.query<Row>(`${CRM_IDENTITY_CTES} SELECT
        count(*) FILTER(WHERE ${scope})::int AS source_records,
        count(*) FILTER(WHERE ${scope} AND ${PENDING})::int AS pending,
        count(*) FILTER(WHERE ${scope} AND match_status='linked')::int AS linked,
        count(*) FILTER(WHERE ${scope} AND match_status='ambiguous')::int AS ambiguous,
        count(*) FILTER(WHERE ${scope} AND match_status='stale')::int AS stale,
        count(*) FILTER(WHERE effective_is_test=TRUE)::int AS confirmed_test,
        count(*) FILTER(WHERE is_test=FALSE AND parent_is_test=FALSE)::int AS confirmed_production,
        count(*) FILTER(WHERE is_test IS NULL AND parent_is_test=FALSE)::int AS unreviewed
        FROM crm_identity_records r`)).rows[0]
      const overdue = (await client.query<Row>(`${CRM_IDENTITY_CTES}${FOLLOWUP_CTE} SELECT
        count(*) FILTER(WHERE kind='task' AND overdue)::int AS tasks,
        count(*) FILTER(WHERE kind='case' AND overdue)::int AS cases FROM due_records d WHERE ${crmScopeSql('d', input.scope)}`)).rows[0]
      const recent = (await client.query<Row>(`SELECT ${RUN_FIELDS} FROM public.crm_sync_runs ORDER BY created_at DESC,id DESC LIMIT 1`)).rows[0]
      let total = 0
      const records: CrmSyncRecord[] = [], runs: CrmSyncRun[] = [], events: CrmSyncEvent[] = [], followups: CrmDueFollowup[] = []
      if (input.view === 'records') {
        const where = `${scope} AND ($1::text IS NULL OR r.record_type=$1) AND ($2::text IS NULL OR r.record_id=$2)
          AND ($3::text IS NULL OR r.match_status=$3) AND ($4::text IS NULL OR r.label ILIKE $4 OR r.name ILIKE $4 OR r.email ILIKE $4 OR r.phone ILIKE $4 OR r.record_id ILIKE $4)`
        const args = [input.recordType || null, input.recordId || null, input.status || null, pattern]
        total = Number((await client.query<Row>(`${CRM_IDENTITY_CTES} SELECT count(*)::int AS total FROM crm_identity_records r WHERE ${where}`, args)).rows[0].total)
        const selected = (await client.query<Row>(`${CRM_IDENTITY_CTES} SELECT r.* FROM crm_identity_records r WHERE ${where} ORDER BY r.activity_at DESC,r.record_type,r.record_id LIMIT $5 OFFSET $6`, [...args, input.pageSize, offset])).rows
        for (const row of selected) records.push(await record(client, row))
      } else if (input.view === 'runs') {
        total = Number((await client.query<Row>('SELECT count(*)::int AS total FROM public.crm_sync_runs')).rows[0].total)
        runs.push(...(await client.query<Row>(`SELECT ${RUN_FIELDS} FROM public.crm_sync_runs ORDER BY created_at DESC,id DESC LIMIT $1 OFFSET $2`, [input.pageSize, offset])).rows.map(run))
      } else if (input.view === 'events') {
        const where = '($1::text IS NULL OR record_type=$1) AND ($2::text IS NULL OR record_id=$2) AND ($3::text IS NULL OR action ILIKE $3 OR record_id ILIKE $3)'
        const args = [input.recordType || null, input.recordId || null, pattern]
        total = Number((await client.query<Row>(`SELECT count(*)::int AS total FROM public.crm_sync_events WHERE ${where}`, args)).rows[0].total)
        events.push(...(await client.query<Row>(`SELECT id,request_id,actor_name,action,record_type,record_id,detail,created_at FROM public.crm_sync_events WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT $4 OFFSET $5`, [...args, input.pageSize, offset])).rows.map(event))
      } else {
        const where = `${crmScopeSql('d', input.scope)} AND ($1::text IS NULL OR d.label ILIKE $1 OR d.owner_name ILIKE $1 OR d.id ILIKE $1)`
        total = Number((await client.query<Row>(`${CRM_IDENTITY_CTES}${FOLLOWUP_CTE} SELECT count(*)::int AS total FROM due_records d WHERE ${where}`, [pattern])).rows[0].total)
        const rows = (await client.query<Row>(`${CRM_IDENTITY_CTES}${FOLLOWUP_CTE} SELECT * FROM due_records d WHERE ${where} ORDER BY overdue DESC,due_at,id LIMIT $2 OFFSET $3`, [pattern, input.pageSize, offset])).rows
        followups.push(...rows.map(row => ({ id: String(row.id), kind: row.kind as CrmDueFollowup['kind'], label: String(row.label), status: String(row.status), ownerId: string(row.owner_id), ownerName: string(row.owner_name), dueAt: iso(row.due_at), overdue: truth(row.overdue), sourceType: row.source_type as CrmSyncRecordType | null, sourceId: string(row.source_id), classification: truth(row.effective_is_test) ? 'test' : classification(row.is_test), sourceUrl: row.kind === 'case' ? sourceUrl('case', String(row.id), string(row.parent_order_id)) : '/admin/crm' })))
      }
      return { available: true, checkedAt: now().toISOString(), view: input.view, scope: input.scope, records, runs, events, followups,
        pagination: { page: input.page, pageSize: input.pageSize, total, hasMore: offset + (records.length + runs.length + events.length + followups.length) < total },
        summary: { sourceRecords: Number(metrics.source_records), pending: Number(metrics.pending), linked: Number(metrics.linked), ambiguous: Number(metrics.ambiguous), stale: Number(metrics.stale), confirmedTest: Number(metrics.confirmed_test), confirmedProduction: Number(metrics.confirmed_production), unreviewed: Number(metrics.unreviewed), overdueTasks: Number(overdue.tasks), overdueCases: Number(overdue.cases) },
        backgroundSync: { enabled: automationEnabled(), maxBatchSize: 100, schedule: 'daily' }, lastRun: recent ? run(recent) : null, sourceUrl: '/admin/crm', vinAvailable: false,
        note: 'Internal matching reads existing orders, quotes, manual contacts, chats and order-linked cases. Operational scope excludes only explicitly confirmed test records (including cases of test orders); unreviewed records remain visible. Source totals follow the selected scope; classification totals cover all sources. Run/event logs are complete audit scope and are not test-filtered. Email/phone matches identify contacts, never a particular order. VIN is not captured by these source records. Follow-up lateness uses saved task deadlines and case due dates; no delivery, response SLA or external CRM sync is inferred.',
      }
    })
  }
  async function mutateWithActor(actor: CrmSyncActor, input: CrmSyncParsedMutation): Promise<CrmSyncReceipt> {
    const payloadHash = hash(input)
    return transaction(async client => {
      // One order for all matching/classification mutations: request, matcher,
      // live actor, source. No source assignment or commerce row is modified.
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`crm-sync-request:${input.requestId}`])
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('auapw-crm-sync',0))")
      await liveActor(client, actor)
      const prior = (await client.query<Row>('SELECT actor_id,payload_hash,receipt_json FROM public.crm_sync_requests WHERE id=$1', [input.requestId])).rows[0]
      if (prior) {
        if (prior.actor_id !== actor.id || prior.payload_hash !== payloadHash) throw new CrmSyncError('This request ID belongs to another actor or payload. Review its original receipt.', 409, 'CRM_SYNC_REQUEST_CONFLICT')
        return { ...json<CrmSyncReceipt>(prior.receipt_json, {} as CrmSyncReceipt), duplicate: true }
      }
      let receipt: CrmSyncReceipt
      if (input.action === 'sync') {
        const selected = (await client.query<Row>(`${CRM_IDENTITY_CTES} SELECT record_type,record_id FROM crm_identity_records WHERE ${PENDING} ORDER BY ${SOURCE_SORT} LIMIT $1`, [input.limit])).rows
        const counts = { linked: 0, ambiguous: 0, standalone: 0 }
        for (const selectedRow of selected) {
          const row = await source(client, selectedRow.record_type as CrmSyncRecordType, String(selectedRow.record_id), true)
          // A preceding parent match may have refreshed this source's evidence.
          if (!['unreviewed', 'stale'].includes(String(row.match_status))) continue
          const saved = await saveMatch(client, actor, input.requestId, row)
          counts[saved.status as keyof typeof counts]++
        }
        const remaining = Number((await client.query<Row>(`${CRM_IDENTITY_CTES} SELECT count(*)::int AS total FROM crm_identity_records WHERE ${PENDING}`)).rows[0].total)
        const processed = counts.linked + counts.ambiguous + counts.standalone
        const row = (await client.query<Row>(`INSERT INTO public.crm_sync_runs(id,request_id,actor_id,actor_name,processed,linked,ambiguous,standalone,remaining)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${RUN_FIELDS}`, [randomUUID(), input.requestId, actor.id, actor.name, processed, counts.linked, counts.ambiguous, counts.standalone, remaining])).rows[0]
        await audit(client, actor, input.requestId, 'sync_completed', null, null, { processed, ...counts, remaining, limit: input.limit })
        receipt = { success: true, requestId: input.requestId, action: input.action, duplicate: false, recordType: null, recordId: null, version: null, run: run(row), message: `Reviewed ${processed} existing source records. ${remaining} records remain pending; no customer message, source status or assignment was changed.`, sourceUrl: '/admin/crm' }
      } else {
        const row = await source(client, input.recordType, input.recordId, true)
        let savedVersion: number
        if (input.action === 'classify') {
          if (Number(row.classification_version) !== input.expectedVersion) throw new CrmSyncError('This classification changed. Refresh before reviewing it.', 409, 'CRM_CLASSIFICATION_STALE')
          const result = await client.query<Row>(`INSERT INTO public.crm_record_classifications(record_type,record_id,is_test,reason,version,updated_by,updated_at)
            VALUES($1,$2,$3,$4,1,$5,NOW()) ON CONFLICT(record_type,record_id) DO UPDATE SET is_test=EXCLUDED.is_test,reason=EXCLUDED.reason,
            version=crm_record_classifications.version+1,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING version`, [input.recordType, input.recordId, input.isTest, input.reason, actor.id])
          savedVersion = Number(result.rows[0].version)
          await audit(client, actor, input.requestId, 'classification_reviewed', input.recordType, input.recordId, { previous: classification(row.is_test), classification: classification(input.isTest), version: savedVersion, reason: input.reason })
        } else {
          if (Number(row.sync_version) !== input.expectedVersion || row.source_fingerprint !== input.sourceFingerprint) throw new CrmSyncError('This source or matching decision changed. Refresh and review the current evidence.', 409, 'CRM_MATCH_STALE')
          if (input.action === 'reset_match') savedVersion = (await saveMatch(client, actor, input.requestId, row, undefined, true)).version
          else {
            const available = await candidates(client, row)
            if (available.truncated) throw new CrmSyncError('Too many exact candidates exist for this identifier. Correct the authoritative source identity before resolving it.', 409, 'CRM_MATCH_TOO_AMBIGUOUS')
            if (input.contactKey && !available.values.some(item => item.contactKey === input.contactKey)) throw new CrmSyncError('Choose a current exact-match candidate; arbitrary customer links are not permitted.', 409, 'CRM_MATCH_CANDIDATE_CHANGED')
            if (input.recordType === 'case' && (input.contactKey !== row.auto_contact_key || (input.orderId !== null && input.orderId !== row.parent_order_id))) throw new CrmSyncError('A case must retain its actual source order and that order’s current contact.', 409, 'CRM_AUTHORITATIVE_ORDER_REQUIRED')
            if (input.contactKey) {
              const conflicting = await client.query(`${CRM_IDENTITY_CTES} SELECT record_id FROM crm_identity_records
                WHERE base_contact_key=$1 AND effective_is_test=$2 AND effective_contact_key<>base_contact_key
                  AND effective_contact_key<>$3 LIMIT 1`, [row.base_contact_key, truth(row.effective_is_test), input.contactKey])
              if (conflicting.rows.length) throw new CrmSyncError('This original contact already has a different reviewed association. Reset that review or correct the source identity before splitting its shared notes and follow-ups.', 409, 'CRM_CONTACT_SPLIT_REVIEW_REQUIRED')
            }
            if (input.orderId) {
              if (!input.contactKey) throw new CrmSyncError('Review the contact before selecting an exact order.', 400, 'CRM_ORDER_CONTACT_REQUIRED')
              const target = await source(client, 'order', input.orderId, true)
              if (truth(target.effective_is_test) !== truth(row.effective_is_test) || (target.effective_contact_key !== input.contactKey && target.auto_contact_key !== input.contactKey)) throw new CrmSyncError('The selected order does not have the reviewed contact identity and data scope.', 409, 'CRM_ORDER_CONTACT_MISMATCH')
            }
            savedVersion = (await saveMatch(client, actor, input.requestId, row, { contactKey: input.contactKey || String(row.base_contact_key), orderId: input.orderId, standalone: input.contactKey === null, reason: input.reason })).version
          }
        }
        receipt = { success: true, requestId: input.requestId, action: input.action, duplicate: false, recordType: input.recordType, recordId: input.recordId, version: savedVersion, run: null, message: input.action === 'classify' ? 'Explicit record classification saved. Source data is unchanged; affected matching evidence is rechecked.' : 'Matching review saved with its source fingerprint and audit. No source order, lead or assignment was changed.', sourceUrl: '/admin/crm' }
      }
      await client.query('INSERT INTO public.crm_sync_requests(id,actor_id,payload_hash,receipt_json) VALUES($1,$2,$3,$4)', [input.requestId, actor.id, payloadHash, JSON.stringify(receipt)])
      return receipt
    })
  }
  async function mutateCrmSync(raw: unknown): Promise<CrmSyncReceipt> {
    return mutateWithActor(await authorize(), parse(crmSyncMutationSchema, raw))
  }
  async function runScheduledCrmSync() {
    const at = now()
    if (!automationEnabled()) return { enabled: false, checkedAt: at.toISOString(), receipt: null, message: 'Background CRM sync is disabled. Manual administrator sync remains available.' }
    // The configured daily sweep has one immutable receipt per UTC date. A
    // repeated scheduler delivery cannot create another run or audit sequence.
    const hex = hash(['crm-sync-scheduled-v1', at.toISOString().slice(0, 10)])
    const requestId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
    const receipt = await mutateWithActor(SYSTEM, { action: 'sync', requestId, limit: 100 })
    return { enabled: true, checkedAt: at.toISOString(), receipt, message: 'Bounded daily internal sync recorded. No external CRM or customer message was invoked.' }
  }
  return { authorize, getCrmSyncSnapshot, mutateCrmSync, runScheduledCrmSync }
}
const service = createCrmSyncService({ database: pool, authorize: () => requirePortalEmployee(true) })
export const { getCrmSyncSnapshot, mutateCrmSync, runScheduledCrmSync } = service
