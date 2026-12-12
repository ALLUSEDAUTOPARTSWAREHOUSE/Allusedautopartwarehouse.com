import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession } from '@/lib/admin-auth'
import { getStaffSession } from '@/lib/staff-auth'
import { crmContactCtes } from '@/lib/crm-identity'
import type { CrmDataScope } from '@/lib/crm-sync-policy'
import { CrmScheduleError, resolveCrmSchedule, type CrmScheduleRequest } from '@/lib/crm-schedule'
import { CRM_CALL_DISPOSITIONS } from '@/lib/crm-activity-options'
import { JustCallError, justCallCredentials, listJustCallCallsForNumber, type JustCallCall } from '@/lib/justcall'
import { justCallNumber } from '@/lib/justcall-dialer'
import {
  CRM_TAG_LIMIT,
  crmContactKeySchema, crmCreateContactSchema, crmCreateRequestSchema, crmJustCallSyncSchema, crmQuerySchema, crmUpdateRequestSchema, crmDataScopeSchema, crmTaskIdSchema,
  type CrmCall, type CrmCallDisposition, type CrmContact, type CrmContactDetail, type CrmJustCallCall, type CrmJustCallHistory, type CrmJustCallSyncResult, type CrmLead, type CrmManualContact, type CrmNote, type CrmOrder, type CrmSnapshot,
  type CrmTag, type CrmTagHistory, type CrmTask, type CrmTaskDetail, type CrmTaskHistory, type CrmTaskHistoryAction,
} from '@/lib/crm-policy'

type Row = Record<string, unknown>
type CrmActor = { email: string; source?: 'owner' | 'staff'; staffId?: string; name?: string; staffRole?: string; sessionVersion?: number }
type QueryClient = Pick<PoolClient, 'query'>
export class CrmError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_CRM_REQUEST') { super(message); this.name = 'CrmError' }
}
const CONTACT_CTE = crmContactCtes('operational')
const CONTACT_FROM = `contacts c LEFT JOIN crm_alias_owners a ON a.contact_key=c.contact_key LEFT JOIN public.staff_members owner ON owner.id=a.staff_id LEFT JOIN public.crm_contacts m ON m.id::text=c.manual_id`
const MANUAL_FIELDS = `m.name AS manual_name,m.email AS manual_email,m.phone AS manual_phone,m.company AS manual_company,
  to_char(m.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS manual_updated_at`
const CONTACT_FIELDS = `c.*,a.staff_id AS owner_id,owner.name AS owner_name,${MANUAL_FIELDS}`
const TASK_FROM = 'public.crm_tasks t LEFT JOIN public.staff_members owner ON owner.id=t.owner_staff_id'
const TASK_FIELDS = 't.*,owner.name AS owner_name'
const SCOPED_TASK_FROM = 'scoped_tasks t LEFT JOIN public.staff_members owner ON owner.id=t.owner_staff_id'
const scalar = (value: unknown) => value === null || value === undefined ? null : String(value)
const iso = (value: unknown) => value instanceof Date ? value.toISOString() : String(value)
const nullableIso = (value: unknown) => value === null || value === undefined ? null : iso(value)
const actorId = (actor: CrmActor) => actor.source === 'staff' ? actor.staffId! : `admin:${actor.email.trim().toLowerCase()}`
const actorName = (actor: CrmActor) => actor.name || actor.email.trim().toLowerCase()
const sourceUrl = (type: string, id: string) => `/admin/${type === 'order' ? 'orders' : 'quotes'}?recordId=${encodeURIComponent(id)}`
const like = (value: string) => value ? `%${value.replace(/[\\%_]/g, '\\$&')}%` : null
const normalizeVersion = (value: string) => value.replace(/(?:\.(\d+))?Z$/, (_, fraction = '') => `.${fraction.padEnd(6, '0')}Z`)
const identityKey = (type: 'email' | 'phone', value: string) => `${type}:${createHash('md5').update(value).digest('hex')}`
const manualContact = (row: Row): CrmManualContact | null => row.manual_id && row.manual_updated_at ? {
  id: String(row.manual_id), name: String(row.manual_name), email: scalar(row.manual_email), phone: scalar(row.manual_phone), company: scalar(row.manual_company), updatedAt: String(row.manual_updated_at),
} : null
const contact = (row: Row): CrmContact => {
  const manual = manualContact(row), hasSource = Number(row.orders_count) > 0 || Number(row.leads_count) > 0
  return {
    key: String(row.contact_key), name: String(row.name), email: scalar(row.email), phone: scalar(row.phone), company: scalar(row.company), manual: Boolean(row.manual),
    ownerId: scalar(row.owner_id), ownerName: scalar(row.owner_name), ordersCount: Number(row.orders_count), leadsCount: Number(row.leads_count), paidTotal: Number(row.paid_total), lastActivity: nullableIso(row.last_activity),
    manualId: manual?.id || null, manualUpdatedAt: manual?.updatedAt || null, manualValues: manual, origin: row.manual ? hasSource ? 'mixed' : 'manual' : 'source',
  }
}
const lead = (row: Row): CrmLead => ({ id: String(row.id), contactKey: String(row.contact_key), reference: `Quote #${row.id}`, part: String(row.part || ''), status: String(row.status), quoteAmount: row.quote_amount === null ? null : Number(row.quote_amount), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), sourceUrl: sourceUrl('quote', String(row.id)) })
const order = (row: Row): CrmOrder => ({ id: String(row.id), contactKey: String(row.contact_key), orderNumber: String(row.ordernumber), status: String(row.status), totalAmount: Number(row.totalamount), createdAt: iso(row.createdat), updatedAt: iso(row.updatedat), sourceUrl: sourceUrl('order', String(row.id)) })
const task = (row: Row): CrmTask => ({
  id: String(row.id), contactKey: String(row.canonical_contact_key || row.contact_key), title: String(row.title), status: row.status as CrmTask['status'], dueAt: nullableIso(row.due_at),
  ownerId: String(row.owner_staff_id), ownerName: scalar(row.owner_name), sourceType: row.source_type as CrmTask['sourceType'], sourceId: scalar(row.source_id),
  sourceUrl: row.source_type && row.source_id ? sourceUrl(String(row.source_type), String(row.source_id)) : null,
  createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), completedAt: nullableIso(row.completed_at),
})
const note = (row: Row): CrmNote => ({ id: String(row.id), body: String(row.body), authorName: String(row.author_name), createdAt: iso(row.created_at) })
const tag = (row: Row): CrmTag => ({ id: String(row.id), label: String(row.label) })
const call = (row: Row): CrmCall => ({
  id: String(row.id), disposition: row.disposition as CrmCallDisposition, dispositionLabel: CRM_CALL_DISPOSITIONS[row.disposition as CrmCallDisposition] ?? String(row.disposition),
  note: String(row.note ?? ''), callbackTaskId: scalar(row.callback_task_id), actorName: String(row.actor_name), createdAt: iso(row.created_at),
})
const taskHistory = (row: Row): CrmTaskHistory => ({
  id: String(row.id), taskId: String(row.task_id), action: row.action as CrmTaskHistoryAction, fromDueAt: nullableIso(row.from_due_at), toDueAt: nullableIso(row.to_due_at),
  fromStatus: scalar(row.from_status), toStatus: String(row.to_status), timezone: scalar(row.timezone), actorName: String(row.actor_name), createdAt: iso(row.created_at),
})
const tagHistory = (row: Row): CrmTagHistory => ({ id: String(row.id), tagId: String(row.tag_id), tagLabel: String(row.tag_label), action: row.action === 'removed' ? 'removed' : 'added', actorName: String(row.actor_name), createdAt: iso(row.created_at) })
const justCallRow = (row: Row): CrmJustCallCall => ({
  id: String(row.justcall_call_id), contactNumber: String(row.contact_number), direction: row.direction === 'incoming' || row.direction === 'outgoing' ? row.direction : null,
  callType: scalar(row.call_type), disposition: scalar(row.disposition), agentName: scalar(row.agent_name), agentEmail: scalar(row.agent_email), lineNumber: scalar(row.line_number),
  calledAt: row.called_at === null || row.called_at === undefined ? null : utc(row.called_at), durationSeconds: row.duration_seconds === null || row.duration_seconds === undefined ? null : Number(row.duration_seconds),
  lastSyncedAt: utc(row.last_synced_at)!,
})
// Three numbers with two 100-call pages each stays inside JustCall's smallest per-minute burst limit (30).
const JUSTCALL_MAX_NUMBERS = 3
const sameInstant = (a: unknown, b: unknown) => (a === null || a === undefined) ? (b === null || b === undefined) : (b !== null && b !== undefined && new Date(iso(a)).getTime() === new Date(iso(b)).getTime())
const OPEN_STATUSES = ['open', 'in_progress']
const utc = (value: unknown) => value === null || value === undefined ? null : new Date(iso(value)).toISOString()
/** Names the history entry for a task change: a status move wins over a due-time move. */
export function crmTaskHistoryAction(before: { status: string; dueAt: unknown }, after: { status: string; dueAt: unknown }): CrmTaskHistoryAction {
  if (before.status !== after.status) {
    if (after.status === 'completed' || after.status === 'cancelled') return after.status
    if (!OPEN_STATUSES.includes(before.status)) return 'reopened'
  }
  return sameInstant(before.dueAt, after.dueAt) ? 'updated' : 'rescheduled'
}
function schedule(request: CrmScheduleRequest, now: number, options?: { allowCustom?: boolean }) {
  try { return resolveCrmSchedule(request, now, options) } catch (error) {
    if (error instanceof CrmScheduleError) throw new CrmError(error.message, 400, 'CRM_SCHEDULE_INVALID')
    throw error
  }
}
// Activity tables arrive with a separate migration; until it is applied, reads show no activity instead of failing the CRM.
async function optionalRows(read: Promise<{ rows: Row[] }>): Promise<Row[] | null> {
  try { return (await read).rows } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
    if (code === '42P01' || code === '42703') return null
    throw error
  }
}
function parse<T>(schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }, value: unknown): T {
  const checked = schema.safeParse(value)
  if (!checked.success) throw new CrmError('The CRM request contains missing, unsupported, or invalid fields.')
  return checked.data
}
function storageError(error: unknown): never {
  if (error instanceof CrmError) throw error
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (code === '23505') throw new CrmError('This contact already exists. Refresh CRM and open the existing contact.', 409, 'CRM_DUPLICATE')
  if (code === '42P01' || code === '42703') throw new CrmError('CRM storage is not ready. Apply the reviewed CRM migration and verify the existing commerce schema.', 503, 'CRM_STORAGE_UNAVAILABLE')
  throw new CrmError('CRM data could not be read or saved. Refresh the workspace before retrying.', 503, 'CRM_STORAGE_ERROR')
}

export function createCrmService(deps: { database: Pick<Pool, 'query' | 'connect'>; session: () => Promise<CrmActor | null>; now?: () => number; environment?: () => Record<string, string | undefined>; fetcher?: typeof fetch }) {
  const database = deps.database, now = deps.now ?? Date.now, environment = deps.environment ?? (() => process.env)
  async function requireCrmAdministrator(): Promise<CrmActor> {
    let actor: CrmActor | null
    try { actor = await deps.session() } catch { throw new CrmError('Administrator authorization could not be verified.', 503, 'AUTH_UNAVAILABLE') }
    if (!actor?.email || (actor.source === 'staff' && !actor.staffId)) throw new CrmError('Administrator sign-in is required.', 401, 'UNAUTHORIZED')
    const normalized = { ...actor, email: actor.email.trim().toLowerCase() }
    if (normalized.source === 'staff') {
      try { await assertActor(database, normalized) } catch (error) { return storageError(error) }
    }
    return normalized
  }
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient | undefined, commitStarted = false, failed = true
    try {
      client = await database.connect(); await client.query('BEGIN')
      const result = await work(client)
      commitStarted = true; await client.query('COMMIT'); failed = false; return result
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined)
      if (commitStarted) throw new CrmError('The saved CRM result could not be confirmed. Refresh the contact and tasks before retrying.', 503, 'CRM_SAVE_UNCERTAIN')
      return storageError(error)
    } finally { client?.release(failed) }
  }
  async function assertActor(client: QueryClient, actor: CrmActor) {
    if (actor.source !== 'staff') return
    const { rows } = await client.query('SELECT email,status,access_level FROM public.staff_members WHERE id=$1 FOR SHARE', [actor.staffId])
    if (!rows[0] || rows[0].status !== 'active' || rows[0].access_level !== 'all' || String(rows[0].email).trim().toLowerCase() !== actor.email) throw new CrmError('Your dashboard access changed. Sign in again.', 401, 'AUTH_REVOKED')
  }
  async function assertContactEditor(client: QueryClient, actor: CrmActor) {
    if (!Number.isSafeInteger(actor.sessionVersion) || (actor.sessionVersion ?? -1) < 0) throw new CrmError('Your administrator credential version could not be verified. Sign in again.', 401, 'AUTH_REVOKED')
    if (actor.source !== 'staff') {
      const current = (await client.query('SELECT session_version FROM public.admin_security_settings WHERE id=1 FOR SHARE')).rows[0]
      if (!current || Number(current.session_version) !== actor.sessionVersion) throw new CrmError('Owner credentials changed while the request was waiting. Sign in again.', 401, 'AUTH_REVOKED')
      return
    }
    const { rows } = await client.query(`SELECT s.email,s.name,s.role,s.status,coalesce(to_jsonb(s)->>'access_level','limited') AS access_level,c.session_version
      FROM public.staff_members s JOIN public.staff_credentials c ON c.staff_id=s.id WHERE s.id=$1 FOR SHARE OF s,c`, [actor.staffId])
    const current = rows[0]
    if (!current || String(current.email).trim().toLowerCase() !== actor.email || current.role !== actor.staffRole || current.status !== 'active' || current.access_level !== 'all' || Number(current.session_version) !== actor.sessionVersion) throw new CrmError('Your administrator access changed. Sign in again.', 401, 'AUTH_REVOKED')
    actor.name = String(current.name || current.email)
  }
  async function getContact(client: QueryClient, key: string, scope: CrmDataScope = 'operational') {
    const { rows } = await client.query<Row>(`${crmContactCtes(scope)} SELECT ${CONTACT_FIELDS} FROM ${CONTACT_FROM} WHERE c.contact_key=CASE WHEN EXISTS(SELECT 1 FROM contacts WHERE contact_key=$1) THEN $1 ELSE coalesce((SELECT canonical_key FROM contact_aliases WHERE original_contact_key=$1),$1) END`, [key])
    if (!rows[0]) throw new CrmError('CRM contact not found. Refresh the contact index.', 404, 'CRM_CONTACT_NOT_FOUND')
    return contact(rows[0])
  }
  async function owner(client: QueryClient, id: string) {
    const { rows } = await client.query('SELECT id,name,role FROM public.staff_members WHERE id=$1 AND status=\'active\' AND role IN (\'sales_agent\',\'support_team\') FOR SHARE', [id])
    if (!rows[0]) throw new CrmError('Choose an active sales or support team member.', 409, 'CRM_OWNER_UNAVAILABLE')
    return rows[0]
  }
  async function audit(client: QueryClient, actor: CrmActor, action: string, key: string, entityId: string | null, detail: Row = {}) {
    await client.query('INSERT INTO public.crm_events(id,actor_id,actor_name,action,contact_key,entity_id,detail) VALUES($1,$2,$3,$4,$5,$6,$7)', [randomUUID(), actorId(actor), actorName(actor), action, key, entityId, JSON.stringify(detail)])
  }
  // Task create/update predate the activity migration, so they must keep working if the app is
  // deployed before `migrate:crm-activity` runs. Only those callers pass `optional`; the savepoint
  // keeps a missing history table from aborting the surrounding Postgres transaction.
  async function recordTaskHistory(client: QueryClient, actor: CrmActor, entry: { taskId: string; contactKey: string; action: CrmTaskHistoryAction; fromDueAt: unknown; toDueAt: unknown; fromStatus: string | null; toStatus: string; timezone?: string | null }, options: { optional?: boolean } = {}) {
    if (options.optional) {
      await client.query('SAVEPOINT crm_task_history')
      try {
        await recordTaskHistory(client, actor, entry)
        await client.query('RELEASE SAVEPOINT crm_task_history')
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
        if (code !== '42P01') throw error
        await client.query('ROLLBACK TO SAVEPOINT crm_task_history')
        await client.query('RELEASE SAVEPOINT crm_task_history')
      }
      return
    }
    await client.query('INSERT INTO public.crm_task_history(id,task_id,contact_key,action,from_due_at,to_due_at,from_status,to_status,timezone,actor_id,actor_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [randomUUID(), entry.taskId, entry.contactKey, entry.action, utc(entry.fromDueAt), utc(entry.toDueAt), entry.fromStatus, entry.toStatus, entry.timezone ?? null, actorId(actor), actorName(actor)])
  }
  async function contactTags(client: QueryClient, keys: string[]) {
    const marks = keys.map((_, index) => `$${index + 1}`).join(',')
    const { rows } = await client.query<Row>(`SELECT t.id,t.label FROM public.crm_contact_tags ct JOIN public.crm_tags t ON t.id=ct.tag_id WHERE ct.contact_key IN (${marks}) GROUP BY t.id,t.label ORDER BY lower(t.label),t.id`, keys)
    return rows.map(tag)
  }
  async function aliasKeys(client: QueryClient, key: string, scope: CrmDataScope = 'operational') {
    const { rows } = await client.query<Row>(`${crmContactCtes(scope)} SELECT original_contact_key FROM contact_aliases WHERE canonical_key=$1 ORDER BY original_contact_key LIMIT 50`, [key])
    return [key, ...rows.map(row => String(row.original_contact_key)).filter(value => value !== key)]
  }  async function justCallHistory(client: QueryClient, keys: string[]): Promise<CrmJustCallHistory> {
    const marks = keys.map((_, index) => `$${index + 1}`).join(',')
    const rows = await optionalRows(client.query<Row>(`SELECT justcall_call_id,contact_number,direction,call_type,disposition,agent_name,agent_email,line_number,called_at,duration_seconds,last_synced_at FROM public.crm_justcall_calls WHERE contact_key IN (${marks}) ORDER BY called_at DESC,justcall_call_id DESC LIMIT 100`, keys))
    const calls = (rows ?? []).map(justCallRow)
    return { configured: Boolean(justCallCredentials(environment())), available: rows !== null, calls, lastSyncedAt: calls.reduce<string | null>((latest, item) => !latest || item.lastSyncedAt > latest ? item.lastSyncedAt : latest, null) }
  }
  /**
   * Copies the contact's recent JustCall calls into the CRM. Only calls whose customer number equals one of the
   * contact's own numbers are kept, so a call JustCall returns for a near-match never attaches to the wrong contact.
   * JustCall is read before the database transaction; the saved calls and their audit row commit together.
   */
  async function syncJustCallCalls(rawKey: string, raw: unknown): Promise<CrmJustCallSyncResult> {
    const actor = await requireCrmAdministrator(), key = parse(crmContactKeySchema, rawKey), { scope } = parse(crmJustCallSyncSchema, raw ?? {})
    const credentials = justCallCredentials(environment())
    if (!credentials) throw new CrmError('JustCall is not connected. Set JUSTCALL_API_KEY and JUSTCALL_API_SECRET in the deployment settings.', 503, 'JUSTCALL_NOT_CONFIGURED')
    let current: CrmContact, keys: string[], phones: Row[]
    try {
      current = await getContact(database, key, scope)
      keys = await aliasKeys(database, current.key, scope)
      phones = (await database.query<Row>(`${crmContactCtes(scope)} SELECT DISTINCT phone FROM source_contacts WHERE contact_key=$1 AND phone IS NOT NULL LIMIT 20`, [current.key])).rows
    } catch (error) { return storageError(error) }
    const numbers = [...new Set([current.phone, ...phones.map(row => scalar(row.phone))].map(justCallNumber).filter((value): value is string => Boolean(value)))].sort()
    if (!numbers.length) throw new CrmError('This contact has no phone number JustCall can search. Add a full phone number first.', 409, 'JUSTCALL_NO_NUMBER')
    const checked = numbers.slice(0, JUSTCALL_MAX_NUMBERS), found = new Map<string, JustCallCall>()
    let received = 0, unmatched = 0, complete = numbers.length <= JUSTCALL_MAX_NUMBERS
    for (const number of checked) {
      let result: Awaited<ReturnType<typeof listJustCallCallsForNumber>>
      try { result = await listJustCallCallsForNumber({ credentials, number, fetcher: deps.fetcher }) } catch (error) {
        if (error instanceof JustCallError) throw new CrmError(error.message, error.code === 'rate_limited' ? 429 : 502, error.code === 'forbidden' ? 'JUSTCALL_FORBIDDEN' : error.code === 'rate_limited' ? 'JUSTCALL_RATE_LIMITED' : 'JUSTCALL_UNAVAILABLE')
        throw error
      }
      received += result.calls.length
      complete &&= result.complete
      for (const item of result.calls) {
        if (item.contactNumber === number) found.set(item.id, item)
        else unmatched++
      }
    }
    const ids = [...found.keys()]
    return transaction(async client => {
      await assertActor(client, actor)
      const existing = new Set<string>()
      for (let start = 0; start < ids.length; start += 200) {
        const chunk = ids.slice(start, start + 200)
        const { rows } = await client.query<Row>(`SELECT justcall_call_id FROM public.crm_justcall_calls WHERE justcall_call_id IN (${chunk.map((_, index) => `$${index + 1}`).join(',')})`, chunk)
        for (const row of rows) existing.add(String(row.justcall_call_id))
      }
      for (const item of found.values()) {
        // A call keeps the contact it was first saved under; later contact merges reach it through alias keys.
        await client.query(`INSERT INTO public.crm_justcall_calls(justcall_call_id,contact_key,contact_number,direction,call_type,disposition,agent_name,agent_email,line_number,called_at,duration_seconds,synced_by)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
          ON CONFLICT(justcall_call_id) DO UPDATE SET direction=excluded.direction,call_type=excluded.call_type,disposition=excluded.disposition,agent_name=excluded.agent_name,agent_email=excluded.agent_email,line_number=excluded.line_number,called_at=excluded.called_at,duration_seconds=excluded.duration_seconds,last_synced_at=NOW(),synced_by=excluded.synced_by`,
          [item.id, current.key, item.contactNumber, item.direction, item.callType, item.disposition, item.agentName, item.agentEmail, item.lineNumber, item.calledAt, item.durationSeconds, actorId(actor)])
      }
      const added = ids.filter(id => !existing.has(id)).length, numbersSkipped = numbers.length - checked.length
      await audit(client, actor, 'justcall_synced', current.key, null, { numbersChecked: checked.length, numbersSkipped, received, saved: found.size, added, unmatched, complete, customerContacted: false })
      return { success: true as const, contactKey: current.key, numbersChecked: checked, numbersSkipped, received, saved: found.size, added, unmatched, complete, checkedAt: new Date(now()).toISOString(), justcall: await justCallHistory(client, keys) }
    })
  }

  async function getCrmSnapshot(raw: unknown = {}): Promise<CrmSnapshot> {
    await requireCrmAdministrator()
    const input = parse(crmQuerySchema, raw), pattern = like(input.search), offset = (input.page - 1) * input.pageSize, contactCte = crmContactCtes(input.scope)
    let from: string, fields: string, where: string, sort: string, params: unknown[], mapper: (row: Row) => CrmContact | CrmLead | CrmOrder | CrmTask
    if (input.view === 'contacts') {
      from = CONTACT_FROM; fields = CONTACT_FIELDS; sort = 'c.last_activity DESC NULLS LAST,c.contact_key'; params = [pattern]; mapper = contact
      where = '($1::text IS NULL OR c.name ILIKE $1 OR c.email ILIKE $1 OR c.phone ILIKE $1 OR c.company ILIKE $1)'
      // The tag table is referenced only when filtering, so the index still loads before the activity migration.
      if (input.tag) {
        params.push(input.tag)
        where += ` AND EXISTS(SELECT 1 FROM public.crm_contact_tags ct WHERE ct.tag_id::text=$2
          AND (ct.contact_key=c.contact_key OR ct.contact_key IN (SELECT original_contact_key FROM contact_aliases WHERE canonical_key=c.contact_key)))`
      }
    } else if (input.view === 'leads') {
      from = "public.leads l JOIN source_contacts source ON source.source_type='quote' AND source.source_id=l.id::text"
      fields = "l.id,source.contact_key,l.status,l.quote_amount,l.created_at,l.updated_at,concat_ws(' ',l.year,l.make,l.model,l.part_type) AS part"
      where = '($1::text IS NULL OR l.full_name ILIKE $1 OR l.email ILIKE $1 OR l.phone ILIKE $1 OR l.part_type ILIKE $1 OR l.make ILIKE $1 OR l.model ILIKE $1) AND ($2::text IS NULL OR l.status=$2)'; sort = 'l.updated_at DESC,l.id DESC'; params = [pattern, input.status || null]; mapper = lead
    } else if (input.view === 'orders') {
      from = "public.orders o JOIN source_contacts source ON source.source_type='order' AND source.source_id=o.id::text"
      fields = 'o.id,source.contact_key,o.ordernumber,o.status,o.totalamount,o.createdat,o.updatedat'
      where = '($1::text IS NULL OR o.ordernumber ILIKE $1 OR o.customer_name ILIKE $1 OR o.customer_email ILIKE $1 OR o.customer_phone ILIKE $1) AND ($2::text IS NULL OR o.status=$2)'; sort = 'o.updatedat DESC,o.id'; params = [pattern, input.status || null]; mapper = order
    } else {
      from = SCOPED_TASK_FROM; fields = TASK_FIELDS; where = '($1::text IS NULL OR t.title ILIKE $1 OR owner.name ILIKE $1) AND ($2::text IS NULL OR t.status=$2)'; sort = 't.created_at DESC,t.id'; params = [pattern, input.status || null]; mapper = task
    }
    try {
      const [items, total, summary, owners, pipeline, tags] = await Promise.all([
        database.query<Row>(`${contactCte} SELECT ${fields} FROM ${from} WHERE ${where} ORDER BY ${sort} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, input.pageSize, offset]),
        database.query<Row>(`${contactCte} SELECT count(*)::int AS total FROM ${from} WHERE ${where}`, params),
        database.query<Row>(`${contactCte} SELECT (SELECT count(*)::int FROM contacts) AS contacts,
          (SELECT count(*)::int FROM source_contacts WHERE source_type='quote') AS leads,(SELECT count(*)::int FROM source_contacts WHERE source_type='order') AS orders,
          (SELECT count(*)::int FROM scoped_tasks WHERE status IN ('open','in_progress')) AS open_tasks,
          (SELECT count(*)::int FROM scoped_tasks WHERE status IN ('open','in_progress') AND due_at<NOW()) AS overdue_tasks`),
        database.query<Row>("SELECT id,name,role FROM public.staff_members WHERE status='active' AND role IN ('sales_agent','support_team') ORDER BY name,id"),
        database.query<Row>(`${contactCte} SELECT status,count(*)::int AS count FROM source_contacts WHERE source_type='quote' GROUP BY status ORDER BY status`),
        optionalRows(database.query<Row>(`SELECT t.id,t.label,count(ct.contact_key)::int AS contacts FROM public.crm_tags t LEFT JOIN public.crm_contact_tags ct ON ct.tag_id=t.id GROUP BY t.id,t.label ORDER BY lower(t.label),t.id LIMIT ${CRM_TAG_LIMIT}`)),
      ])
      const metrics = summary.rows[0], count = Number(total.rows[0].total)
      return {
        available: true, checkedAt: new Date().toISOString(), view: input.view, scope: input.scope, items: items.rows.map(mapper), pagination: { page: input.page, pageSize: input.pageSize, total: count, hasMore: offset + items.rows.length < count },
        summary: { contacts: Number(metrics.contacts), leads: Number(metrics.leads), orders: Number(metrics.orders), openTasks: Number(metrics.open_tasks), overdueTasks: Number(metrics.overdue_tasks) },
        owners: owners.rows.map(row => ({ id: String(row.id), name: String(row.name), role: String(row.role) })), pipeline: pipeline.rows.map(row => ({ status: String(row.status), count: Number(row.count) })),
        tags: (tags ?? []).map(row => ({ ...tag(row), contacts: Number(row.contacts) })), tag: input.view === 'contacts' ? input.tag ?? null : null,
        sourceUrl: '/admin/crm', currency: 'USD', note: 'Contact history uses source email/phone identity and current reviewed matching evidence; stale links are not applied. Summary and pipeline follow the selected data scope, while table search/status/pagination are narrower. Operational scope excludes only confirmed test records and includes unreviewed records. Paid totals follow recorded paid/shipped/delivered order status, not reconciled accounting. CRM ownership and tasks do not change source-record assignments or send messages.',
      }
    } catch (error) { return storageError(error) }
  }
  async function getCrmContact(rawKey: string, rawScope: unknown = 'operational'): Promise<CrmContactDetail> {
    await requireCrmAdministrator(); const key = parse(crmContactKeySchema, rawKey), scope = parse(crmDataScopeSchema, rawScope), contactCte = crmContactCtes(scope)
    try {
      const current = await getContact(database, key, scope)
      const [leads, orders, tasks, notes] = await Promise.all([
        database.query<Row>(`${contactCte} SELECT l.id,source.contact_key,l.status,l.quote_amount,l.created_at,l.updated_at,concat_ws(' ',l.year,l.make,l.model,l.part_type) AS part FROM public.leads l JOIN source_contacts source ON source.source_type='quote' AND source.source_id=l.id::text WHERE source.contact_key=$1 ORDER BY l.created_at DESC,l.id DESC LIMIT 101`, [current.key]),
        database.query<Row>(`${contactCte} SELECT o.id,source.contact_key,o.ordernumber,o.status,o.totalamount,o.createdat,o.updatedat FROM public.orders o JOIN source_contacts source ON source.source_type='order' AND source.source_id=o.id::text WHERE source.contact_key=$1 ORDER BY o.createdat DESC,o.id LIMIT 101`, [current.key]),
        database.query<Row>(`${contactCte} SELECT ${TASK_FIELDS} FROM ${SCOPED_TASK_FROM} WHERE t.canonical_contact_key=$1 ORDER BY t.created_at DESC,t.id LIMIT 101`, [current.key]),
        database.query<Row>(`${contactCte} SELECT id,body,author_name,created_at FROM public.crm_notes WHERE contact_key=$1 OR contact_key IN (SELECT original_contact_key FROM contact_aliases WHERE canonical_key=$1) ORDER BY created_at DESC,id LIMIT 101`, [current.key]),
      ])
      const keys = await aliasKeys(database, current.key, scope), marks = keys.map((_, index) => `$${index + 1}`).join(',')
      const [tags, calls, history, tagEvents] = await Promise.all([
        optionalRows(database.query<Row>(`SELECT t.id,t.label FROM public.crm_contact_tags ct JOIN public.crm_tags t ON t.id=ct.tag_id WHERE ct.contact_key IN (${marks}) GROUP BY t.id,t.label ORDER BY lower(t.label),t.id`, keys)),
        optionalRows(database.query<Row>(`SELECT id,disposition,note,callback_task_id,actor_name,created_at FROM public.crm_calls WHERE contact_key IN (${marks}) ORDER BY created_at DESC,id LIMIT 50`, keys)),
        optionalRows(database.query<Row>(`SELECT id,task_id,action,from_due_at,to_due_at,from_status,to_status,timezone,actor_name,created_at FROM public.crm_task_history WHERE contact_key IN (${marks}) ORDER BY created_at DESC,id LIMIT 100`, keys)),
        optionalRows(database.query<Row>(`SELECT id,tag_id,tag_label,action,actor_name,created_at FROM public.crm_tag_history WHERE contact_key IN (${marks}) ORDER BY created_at DESC,id LIMIT 50`, keys)),
      ])
      const activity = { tags: (tags ?? []).map(tag), calls: (calls ?? []).map(call), taskHistory: (history ?? []).map(taskHistory), tagHistory: (tagEvents ?? []).map(tagHistory), justcall: await justCallHistory(database, keys) }
      return { ...activity, requestedKey: key, resolution: { requestedKey: key, canonicalKey: current.key, alias: key !== current.key, reason: key === current.key ? 'source_key' : 'current_unique_alias' }, scope, contact: current, leads: leads.rows.slice(0, 100).map(lead), orders: orders.rows.slice(0, 100).map(order), tasks: tasks.rows.slice(0, 100).map(task), notes: notes.rows.slice(0, 100).map(note), checkedAt: new Date().toISOString(), limits: { leads: 100, orders: 100, tasks: 100, notes: 100 }, truncated: { leads: leads.rows.length > 100, orders: orders.rows.length > 100, tasks: tasks.rows.length > 100, notes: notes.rows.length > 100 } }
    } catch (error) { return storageError(error) }
  }
  async function getCrmTask(rawId: string, rawScope: unknown = 'operational'): Promise<CrmTaskDetail> {
    await requireCrmAdministrator()
    const id = parse(crmTaskIdSchema, rawId), scope = parse(crmDataScopeSchema, rawScope)
    try {
      const { rows } = await database.query<Row>(`${crmContactCtes(scope)} SELECT ${TASK_FIELDS} FROM ${SCOPED_TASK_FROM} WHERE t.id=$1`, [id])
      if (!rows[0]) throw new CrmError('CRM task not found in the selected data scope.', 404, 'CRM_TASK_NOT_FOUND')
      return { task: task(rows[0]), checkedAt: new Date().toISOString(), scope }
    } catch (error) { return storageError(error) }
  }
  async function createCrmItem(raw: unknown) {
    const actor = await requireCrmAdministrator(), input = parse(crmCreateRequestSchema, raw)
    return transaction(async client => {
      // Contact creation and correction share the matching lock, so two different
      // stable keys cannot claim the same new identity concurrently.
      if (input.action === 'create_contact') {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('auapw-crm-sync',0))")
        await assertContactEditor(client, actor)
      } else await assertActor(client, actor)
      if (input.action === 'create_contact') {
        const email = input.contact.email || null, phone = input.contact.phone || null, digits = phone?.replace(/\D/g, '') || null
        const key = `${email ? 'email' : 'phone'}:${createHash('md5').update(email || digits!).digest('hex')}`
        const duplicate = await client.query(`${crmContactCtes('all')} SELECT contact_key FROM source_contacts WHERE contact_key=$1 OR ($2::text IS NOT NULL AND lower(trim(email))=$2) OR ($3::text IS NOT NULL AND regexp_replace(coalesce(phone,''),'[^0-9]','','g')=$3) LIMIT 1`, [key, email, digits])
        if (duplicate.rows[0]) throw new CrmError('A matching contact already exists in CRM or the order/lead records. Open that contact instead.', 409, 'CRM_DUPLICATE')
        const id = randomUUID()
        await client.query('INSERT INTO public.crm_contacts(id,contact_key,name,email,phone,company,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)', [id, key, input.contact.name, email, phone, input.contact.company || null, actorId(actor)])
        await audit(client, actor, 'contact_created', key, id)
        return { success: true as const, contact: await getContact(client, key) }
      }
      if (input.action === 'create_task') {
        const value = input.task, current = await getContact(client, value.contactKey); await owner(client, value.ownerId)
        if (value.sourceType && value.sourceId) {
          const table = value.sourceType === 'order' ? 'orders' : 'leads'
          await client.query(`SELECT id FROM public.${table} WHERE id::text=$1 FOR SHARE`, [value.sourceId])
          const source = await client.query(`${CONTACT_CTE} SELECT source_id FROM source_contacts WHERE source_type=$1 AND source_id=$2 AND contact_key=$3`, [value.sourceType, value.sourceId, current.key])
          if (!source.rows[0]) throw new CrmError('The source record does not belong to this contact.', 409, 'CRM_SOURCE_MISMATCH')
        }
        const id = randomUUID()
        await client.query(`INSERT INTO public.crm_tasks(id,contact_key,title,owner_staff_id,due_at,source_type,source_id,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)`, [id, current.key, value.title, value.ownerId, value.dueAt || null, value.sourceType || null, value.sourceId || null, actorId(actor)])
        await recordTaskHistory(client, actor, { taskId: id, contactKey: current.key, action: 'created', fromDueAt: null, toDueAt: value.dueAt || null, fromStatus: null, toStatus: 'open' }, { optional: true })
        await audit(client, actor, 'task_created', current.key, id, { ownerId: value.ownerId, sourceType: value.sourceType || null, sourceId: value.sourceId || null })
        const saved = await client.query<Row>(`SELECT ${TASK_FIELDS} FROM ${TASK_FROM} WHERE t.id=$1`, [id])
        return { success: true as const, task: task(saved.rows[0]) }
      }
      if (input.action === 'add_note') {
        const current = await getContact(client, input.note.contactKey)
        const { rows } = await client.query<Row>('INSERT INTO public.crm_notes(id,contact_key,body,author_id,author_name) VALUES($1,$2,$3,$4,$5) RETURNING id,body,author_name,created_at', [randomUUID(), current.key, input.note.body, actorId(actor), actorName(actor)])
        await audit(client, actor, 'note_added', current.key, String(rows[0].id))
        return { success: true as const, note: note(rows[0]) }
      }
      if (input.action === 'add_tag') {
        const current = await getContact(client, input.tag.contactKey), label = input.tag.label, labelKey = label.toLowerCase()
        let existing = (await client.query<Row>('SELECT id,label FROM public.crm_tags WHERE label_key=$1', [labelKey])).rows[0], created = false
        if (!existing) {
          const count = Number((await client.query<Row>('SELECT count(*)::int AS n FROM public.crm_tags')).rows[0]?.n)
          if (count >= CRM_TAG_LIMIT) throw new CrmError(`The tag list is full (${CRM_TAG_LIMIT} tags). Reuse an existing tag.`, 409, 'CRM_TAG_LIMIT')
          const inserted = await client.query<Row>('INSERT INTO public.crm_tags(id,label,label_key,created_by) VALUES($1,$2,$3,$4) ON CONFLICT(label_key) DO NOTHING RETURNING id,label', [randomUUID(), label, labelKey, actorId(actor)])
          created = Boolean(inserted.rows[0])
          existing = inserted.rows[0] || (await client.query<Row>('SELECT id,label FROM public.crm_tags WHERE label_key=$1', [labelKey])).rows[0]
        }
        const saved = tag(existing)
        if ((await contactTags(client, await aliasKeys(client, current.key))).some(item => item.id === saved.id)) throw new CrmError(`This contact already has the tag ${saved.label}.`, 409, 'CRM_TAG_EXISTS')
        const linked = await client.query<Row>('INSERT INTO public.crm_contact_tags(contact_key,tag_id,added_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING tag_id', [current.key, saved.id, actorId(actor)])
        if (!linked.rows[0]) throw new CrmError(`This contact already has the tag ${saved.label}.`, 409, 'CRM_TAG_EXISTS')
        await client.query('INSERT INTO public.crm_tag_history(id,contact_key,tag_id,tag_label,action,actor_id,actor_name) VALUES($1,$2,$3,$4,$5,$6,$7)', [randomUUID(), current.key, saved.id, saved.label, 'added', actorId(actor), actorName(actor)])
        await audit(client, actor, 'tag_added', current.key, saved.id, { label: saved.label, created })
        return { success: true as const, tag: saved, created }
      }
      if (input.action === 'remove_tag') {
        const current = await getContact(client, input.tag.contactKey), keys = await aliasKeys(client, current.key)
        const saved = (await client.query<Row>('SELECT id,label FROM public.crm_tags WHERE id=$1', [input.tag.tagId])).rows[0]
        const removed = saved ? await client.query<Row>(`DELETE FROM public.crm_contact_tags WHERE tag_id=$1 AND contact_key IN (${keys.map((_, index) => `$${index + 2}`).join(',')}) RETURNING contact_key`, [input.tag.tagId, ...keys]) : { rows: [] }
        if (!saved || !removed.rows[0]) throw new CrmError('That tag is not on this contact. Refresh its current tags.', 404, 'CRM_TAG_NOT_FOUND')
        await client.query('INSERT INTO public.crm_tag_history(id,contact_key,tag_id,tag_label,action,actor_id,actor_name) VALUES($1,$2,$3,$4,$5,$6,$7)', [randomUUID(), current.key, String(saved.id), String(saved.label), 'removed', actorId(actor), actorName(actor)])
        await audit(client, actor, 'tag_removed', current.key, String(saved.id), { label: saved.label })
        return { success: true as const, tag: tag(saved) }
      }
      if (input.action === 'log_call') {
        const value = input.call, current = await getContact(client, value.contactKey)
        const due = value.callback ? schedule(value.callback.schedule, now()) : null
        let callback: CrmTask | null = null
        if (value.callback && due) {
          await owner(client, value.callback.ownerId)
          const taskId = randomUUID(), title = `Call back ${current.name}`.slice(0, 200)
          await client.query(`INSERT INTO public.crm_tasks(id,contact_key,title,owner_staff_id,due_at,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$6)`, [taskId, current.key, title, value.callback.ownerId, due.dueAt, actorId(actor)])
          await recordTaskHistory(client, actor, { taskId, contactKey: current.key, action: 'created', fromDueAt: null, toDueAt: due.dueAt, fromStatus: null, toStatus: 'open', timezone: due.timezone })
          await audit(client, actor, 'task_created', current.key, taskId, { ownerId: value.callback.ownerId, fromCall: true })
          callback = task((await client.query<Row>(`SELECT ${TASK_FIELDS} FROM ${TASK_FROM} WHERE t.id=$1`, [taskId])).rows[0])
        }
        const { rows } = await client.query<Row>('INSERT INTO public.crm_calls(id,contact_key,disposition,note,callback_task_id,actor_id,actor_name) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,disposition,note,callback_task_id,actor_name,created_at',
          [randomUUID(), current.key, value.disposition, value.note, callback?.id ?? null, actorId(actor), actorName(actor)])
        // Logging records what happened on a call made outside the portal; nothing is sent to the customer.
        await audit(client, actor, 'call_logged', current.key, String(rows[0].id), { disposition: value.disposition, callbackTaskId: callback?.id ?? null, customerContacted: false })
        return { success: true as const, call: call(rows[0]), task: callback }
      }
      const { ownerId } = input.assignment
      const { key: contactKey } = await getContact(client, input.assignment.contactKey)
      const selected = ownerId ? await owner(client, ownerId) : null
      if (ownerId) await client.query(`INSERT INTO public.crm_contact_assignments(contact_key,staff_id,updated_by,updated_at) VALUES($1,$2,$3,NOW()) ON CONFLICT(contact_key) DO UPDATE SET staff_id=EXCLUDED.staff_id,updated_by=EXCLUDED.updated_by,updated_at=NOW()`, [contactKey, ownerId, actorId(actor)])
      else await client.query(`${CONTACT_CTE} DELETE FROM public.crm_contact_assignments WHERE contact_key=$1 OR contact_key IN (SELECT original_contact_key FROM contact_aliases WHERE canonical_key=$1)`, [contactKey])
      await audit(client, actor, 'contact_assigned', contactKey, null, { ownerId })
      return { success: true as const, assignment: { contactKey, ownerId, ownerName: selected ? String(selected.name) : null } }
    })
  }
  async function updateCrmItem(raw: unknown) {
    const actor = await requireCrmAdministrator(), input = parse(crmUpdateRequestSchema, raw)
    return transaction(async client => {
      if (input.action === 'update_contact') {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('auapw-crm-sync',0))")
        // Recheck the verified individual/owner credential after every possible
        // lock wait, using this transaction rather than re-entering the pool.
        await assertContactEditor(client, actor)
        const existing = await client.query<Row>(`SELECT m.id::text AS manual_id,m.contact_key,${MANUAL_FIELDS}
          FROM public.crm_contacts m WHERE m.id=$1 FOR UPDATE OF m`, [input.id])
        const before = manualContact(existing.rows[0] || {})
        if (!before) throw new CrmError('The exact manual CRM contact was not found. Source contacts must be edited in their original workspace.', 404, 'CRM_CONTACT_NOT_FOUND')
        if (normalizeVersion(before.updatedAt) !== normalizeVersion(input.expectedUpdatedAt)) throw new CrmError('This manual contact changed after it was loaded. Refresh and review its current values before saving.', 409, 'CRM_CONTACT_STALE')
        const key = String(existing.rows[0].contact_key), current = await getContact(client, key, 'all')
        const source = (await client.query<Row>(`${crmContactCtes('all')} SELECT effective_contact_key,saved_contact_key,effective_is_test FROM crm_identity_records WHERE record_type='contact' AND record_id=$1`, [input.id])).rows[0]
        if (current.manualId !== input.id || !source || source.effective_contact_key !== key || (source.saved_contact_key && source.saved_contact_key !== key)) throw new CrmError('This manual contact has an existing shared or redirected identity. Review its matching evidence before editing; no history was moved.', 409, 'CRM_IDENTITY_REVIEW_REQUIRED')
        const after = parse(crmCreateContactSchema, {
          name: input.patch.name ?? before.name,
          email: input.patch.email ?? before.email ?? '', phone: input.patch.phone ?? before.phone ?? '', company: input.patch.company ?? before.company ?? '',
        })
        const fields = ['name', 'email', 'phone', 'company'] as const
        const changedFields = fields.filter(field => (before[field] || '') !== (after[field] || ''))
        if (!changedFields.length) return { success: true as const, contact: current, manual: before, changed: false, sourceRecordsChanged: false as const, rekeyed: false as const }
        const oldEmail = (before.email || '').trim().toLowerCase(), newEmail = after.email || ''
        const oldPhone = (before.phone || '').replace(/\D/g, ''), newPhone = (after.phone || '').replace(/\D/g, '')
        const changedEmail = newEmail !== oldEmail ? newEmail || null : null, changedPhone = newPhone !== oldPhone ? newPhone || null : null
        if (changedEmail || changedPhone) {
          const conflict = await client.query<Row>(`${crmContactCtes('all')} SELECT record_type,record_id FROM crm_identity_records r
            WHERE r.record_type IN ('order','quote','contact','chat') AND NOT(r.record_type='contact' AND r.record_id=$1)
              AND (($2::text IS NOT NULL AND r.email_norm=$2) OR ($3::text IS NOT NULL AND r.phone_norm=$3)
                OR ($6::text IS NOT NULL AND (r.base_contact_key=$6 OR r.effective_contact_key=$6))
                OR ($7::text IS NOT NULL AND (r.base_contact_key=$7 OR r.effective_contact_key=$7)))
              AND (r.effective_contact_key<>$4 OR r.record_type='contact' OR r.effective_is_test<>$5) LIMIT 1`,
          [input.id, changedEmail, changedPhone, key, Boolean(source.effective_is_test), changedEmail ? identityKey('email', changedEmail) : null, changedPhone ? identityKey('phone', changedPhone) : null])
          if (conflict.rows[0]) throw new CrmError('That email or phone is already associated with another source identity. Review matching evidence instead of merging or overwriting contacts.', 409, 'CRM_IDENTITY_CONFLICT')
        }
        const saved = await client.query<Row>(`UPDATE public.crm_contacts AS m SET name=$2,email=$3,phone=$4,company=$5,
          updated_at=GREATEST(clock_timestamp(),updated_at+INTERVAL '1 microsecond')
          WHERE m.id=$1 RETURNING m.id::text AS manual_id,${MANUAL_FIELDS}`, [input.id, after.name, after.email || null, after.phone || null, after.company || null])
        const manual = manualContact(saved.rows[0] || {})
        if (!manual) throw new CrmError('The manual contact save could not be confirmed. Refresh before retrying.', 409, 'CRM_CONTACT_NOT_SAVED')
        await audit(client, actor, 'contact_updated', key, input.id, { changedFields, sourceRecordsChanged: false, rekeyed: false })
        return { success: true as const, contact: await getContact(client, key, 'all'), manual, changed: true, sourceRecordsChanged: false as const, rekeyed: false as const }
      }
      await assertActor(client, actor)
      const existing = await client.query<Row>('SELECT * FROM public.crm_tasks WHERE id=$1 FOR UPDATE', [input.id])
      const before = existing.rows[0]
      if (!before) throw new CrmError('CRM task not found.', 404, 'CRM_TASK_NOT_FOUND')
      if (input.action === 'snooze_task') {
        if (new Date(iso(before.updated_at)).getTime() !== new Date(input.expectedUpdatedAt).getTime()) throw new CrmError('This task changed after it was loaded. Refresh before snoozing.', 409, 'CRM_TASK_STALE')
        if (!OPEN_STATUSES.includes(String(before.status))) throw new CrmError('Only open follow-ups can be snoozed. Reopen it first.', 409, 'CRM_TASK_CLOSED')
        const due = schedule(input.schedule, now(), { allowCustom: false })
        const updated = await client.query('UPDATE public.crm_tasks SET due_at=$2,updated_by=$3,updated_at=NOW() WHERE id=$1 RETURNING id', [input.id, due.dueAt, actorId(actor)])
        if (!updated.rows[0]) throw new CrmError('The task could not be saved. Refresh CRM.', 409, 'CRM_TASK_NOT_SAVED')
        await recordTaskHistory(client, actor, { taskId: input.id, contactKey: String(before.contact_key), action: 'snoozed', fromDueAt: before.due_at, toDueAt: due.dueAt, fromStatus: String(before.status), toStatus: String(before.status), timezone: due.timezone })
        await audit(client, actor, 'task_snoozed', String(before.contact_key), input.id, { previousDueAt: before.due_at == null ? null : iso(before.due_at), dueAt: due.dueAt, timezone: due.timezone })
        const saved = await client.query<Row>(`SELECT ${TASK_FIELDS} FROM ${TASK_FROM} WHERE t.id=$1`, [input.id])
        return { success: true as const, task: task(saved.rows[0]) }
      }
      if (input.patch.expectedUpdatedAt && new Date(iso(before.updated_at)).getTime() !== new Date(input.patch.expectedUpdatedAt).getTime()) throw new CrmError('This task changed after it was loaded. Refresh before saving.', 409, 'CRM_TASK_STALE')
      const ownerId = input.patch.ownerId ?? String(before.owner_staff_id)
      if (input.patch.ownerId) await owner(client, ownerId)
      const status = input.patch.status || String(before.status), dueAt = input.patch.dueAt === undefined ? before.due_at : input.patch.dueAt
      const updated = await client.query('UPDATE public.crm_tasks SET title=$2,owner_staff_id=$3,due_at=$4,status=$5,completed_at=CASE WHEN $5=\'completed\' THEN coalesce(completed_at,NOW()) ELSE NULL END,updated_by=$6,updated_at=NOW() WHERE id=$1 RETURNING id', [input.id, input.patch.title || before.title, ownerId, dueAt, status, actorId(actor)])
      if (!updated.rows[0]) throw new CrmError('The task could not be saved. Refresh CRM.', 409, 'CRM_TASK_NOT_SAVED')
      await recordTaskHistory(client, actor, { taskId: input.id, contactKey: String(before.contact_key), action: crmTaskHistoryAction({ status: String(before.status), dueAt: before.due_at }, { status, dueAt }), fromDueAt: before.due_at, toDueAt: dueAt, fromStatus: String(before.status), toStatus: status }, { optional: true })
      await audit(client, actor, 'task_updated', String(before.contact_key), input.id, { previousStatus: before.status, status, previousOwnerId: before.owner_staff_id, ownerId })
      const saved = await client.query<Row>(`SELECT ${TASK_FIELDS} FROM ${TASK_FROM} WHERE t.id=$1`, [input.id])
      return { success: true as const, task: task(saved.rows[0]) }
    })
  }
  return { requireCrmAdministrator, getCrmSnapshot, getCrmContact, getCrmTask, createCrmItem, updateCrmItem, syncJustCallCalls }
}

const service = createCrmService({ database: pool, session: async () => {
  const session = await getAdminSession()
  if (session?.source !== 'staff') return session
  const staff = await getStaffSession()
  if (!staff || staff.id !== session.staffId || staff.email !== session.email || staff.role !== session.staffRole || staff.accessLevel !== 'all') return null
  return { ...session, sessionVersion: staff.sessionVersion }
} })
export const { requireCrmAdministrator, getCrmSnapshot, getCrmContact, getCrmTask, createCrmItem, updateCrmItem, syncJustCallCalls } = service
