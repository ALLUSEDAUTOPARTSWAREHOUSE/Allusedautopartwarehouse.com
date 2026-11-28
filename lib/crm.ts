import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession } from '@/lib/admin-auth'
import {
  crmContactKeySchema, crmCreateRequestSchema, crmQuerySchema, crmUpdateRequestSchema,
  type CrmContact, type CrmContactDetail, type CrmLead, type CrmNote, type CrmOrder, type CrmSnapshot, type CrmTask,
} from '@/lib/crm-policy'

type Row = Record<string, unknown>
type CrmActor = { email: string; source?: 'owner' | 'staff'; staffId?: string; name?: string }
type QueryClient = Pick<PoolClient, 'query'>
export class CrmError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_CRM_REQUEST') { super(message); this.name = 'CrmError' }
}
const CONTACT_CTE = `WITH source_contacts AS (
  SELECT 'order'::text AS source_type,id::text AS source_id,
    CASE WHEN nullif(trim(customer_email),'') IS NOT NULL THEN 'email:'||md5(lower(trim(customer_email)))
      WHEN regexp_replace(coalesce(customer_phone,''),'[^0-9]','','g')<>'' THEN 'phone:'||md5(regexp_replace(customer_phone,'[^0-9]','','g'))
      ELSE 'order:'||id::text END AS contact_key,
    nullif(trim(customer_name),'') AS name,nullif(trim(customer_email),'') AS email,nullif(trim(customer_phone),'') AS phone,
    NULL::text AS company,status,totalamount::numeric AS amount,coalesce(updatedat,createdat)::timestamptz AS activity_at
  FROM public.orders
  UNION ALL
  SELECT 'quote',id::text,
    CASE WHEN nullif(trim(email),'') IS NOT NULL THEN 'email:'||md5(lower(trim(email)))
      WHEN regexp_replace(coalesce(phone,''),'[^0-9]','','g')<>'' THEN 'phone:'||md5(regexp_replace(phone,'[^0-9]','','g'))
      ELSE 'quote:'||id::text END,
    nullif(trim(full_name),''),nullif(trim(email),''),nullif(trim(phone),''),NULL::text,status,quote_amount::numeric,coalesce(updated_at,created_at)::timestamptz
  FROM public.leads
  UNION ALL
  SELECT 'manual',id::text,contact_key,name,email,phone,company,NULL::text,NULL::numeric,updated_at
  FROM public.crm_contacts
), contacts AS (
  SELECT contact_key,
    coalesce(max(name) FILTER(WHERE source_type='manual'),max(name),'Unnamed source contact') AS name,
    coalesce(max(email) FILTER(WHERE source_type='manual'),max(email)) AS email,
    coalesce(max(phone) FILTER(WHERE source_type='manual'),max(phone)) AS phone,
    max(company) AS company,bool_or(source_type='manual') AS manual,
    count(*) FILTER(WHERE source_type='order')::int AS orders_count,
    count(*) FILTER(WHERE source_type='quote')::int AS leads_count,
    coalesce(sum(amount) FILTER(WHERE source_type='order' AND status IN ('paid','shipped','delivered')),0) AS paid_total,
    max(activity_at) AS last_activity
  FROM source_contacts GROUP BY contact_key
)`
const CONTACT_FROM = `contacts c LEFT JOIN public.crm_contact_assignments a ON a.contact_key=c.contact_key LEFT JOIN public.staff_members owner ON owner.id=a.staff_id`
const CONTACT_FIELDS = 'c.*,a.staff_id AS owner_id,owner.name AS owner_name'
const TASK_FROM = 'public.crm_tasks t LEFT JOIN public.staff_members owner ON owner.id=t.owner_staff_id'
const TASK_FIELDS = 't.*,owner.name AS owner_name'
const scalar = (value: unknown) => value === null || value === undefined ? null : String(value)
const iso = (value: unknown) => value instanceof Date ? value.toISOString() : String(value)
const nullableIso = (value: unknown) => value === null || value === undefined ? null : iso(value)
const actorId = (actor: CrmActor) => actor.source === 'staff' ? actor.staffId! : `admin:${actor.email.trim().toLowerCase()}`
const actorName = (actor: CrmActor) => actor.name || actor.email.trim().toLowerCase()
const sourceUrl = (type: string, id: string) => `/admin/${type === 'order' ? 'orders' : 'quotes'}?recordId=${encodeURIComponent(id)}`
const like = (value: string) => value ? `%${value.replace(/[\\%_]/g, '\\$&')}%` : null
const contact = (row: Row): CrmContact => ({
  key: String(row.contact_key), name: String(row.name), email: scalar(row.email), phone: scalar(row.phone), company: scalar(row.company), manual: Boolean(row.manual),
  ownerId: scalar(row.owner_id), ownerName: scalar(row.owner_name), ordersCount: Number(row.orders_count), leadsCount: Number(row.leads_count), paidTotal: Number(row.paid_total), lastActivity: nullableIso(row.last_activity),
})
const lead = (row: Row): CrmLead => ({ id: String(row.id), contactKey: String(row.contact_key), reference: `Quote #${row.id}`, part: String(row.part || ''), status: String(row.status), quoteAmount: row.quote_amount === null ? null : Number(row.quote_amount), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), sourceUrl: sourceUrl('quote', String(row.id)) })
const order = (row: Row): CrmOrder => ({ id: String(row.id), contactKey: String(row.contact_key), orderNumber: String(row.ordernumber), status: String(row.status), totalAmount: Number(row.totalamount), createdAt: iso(row.createdat), updatedAt: iso(row.updatedat), sourceUrl: sourceUrl('order', String(row.id)) })
const task = (row: Row): CrmTask => ({
  id: String(row.id), contactKey: String(row.contact_key), title: String(row.title), status: row.status as CrmTask['status'], dueAt: nullableIso(row.due_at),
  ownerId: String(row.owner_staff_id), ownerName: scalar(row.owner_name), sourceType: row.source_type as CrmTask['sourceType'], sourceId: scalar(row.source_id),
  sourceUrl: row.source_type && row.source_id ? sourceUrl(String(row.source_type), String(row.source_id)) : null,
  createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), completedAt: nullableIso(row.completed_at),
})
const note = (row: Row): CrmNote => ({ id: String(row.id), body: String(row.body), authorName: String(row.author_name), createdAt: iso(row.created_at) })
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

export function createCrmService(deps: { database: Pick<Pool, 'query' | 'connect'>; session: () => Promise<CrmActor | null> }) {
  const database = deps.database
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
  async function getContact(client: QueryClient, key: string) {
    const { rows } = await client.query<Row>(`${CONTACT_CTE} SELECT ${CONTACT_FIELDS} FROM ${CONTACT_FROM} WHERE c.contact_key=$1`, [key])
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
  async function getCrmSnapshot(raw: unknown = {}): Promise<CrmSnapshot> {
    await requireCrmAdministrator()
    const input = parse(crmQuerySchema, raw), pattern = like(input.search), offset = (input.page - 1) * input.pageSize
    let from: string, fields: string, where: string, sort: string, params: unknown[], mapper: (row: Row) => CrmContact | CrmLead | CrmOrder | CrmTask
    if (input.view === 'contacts') {
      from = CONTACT_FROM; fields = CONTACT_FIELDS; where = '($1::text IS NULL OR c.name ILIKE $1 OR c.email ILIKE $1 OR c.phone ILIKE $1 OR c.company ILIKE $1)'; sort = 'c.last_activity DESC NULLS LAST,c.contact_key'; params = [pattern]; mapper = contact
    } else if (input.view === 'leads') {
      from = "public.leads l JOIN source_contacts source ON source.source_type='quote' AND source.source_id=l.id::text"
      fields = "l.id,source.contact_key,l.status,l.quote_amount,l.created_at,l.updated_at,concat_ws(' ',l.year,l.make,l.model,l.part_type) AS part"
      where = '($1::text IS NULL OR l.full_name ILIKE $1 OR l.email ILIKE $1 OR l.phone ILIKE $1 OR l.part_type ILIKE $1 OR l.make ILIKE $1 OR l.model ILIKE $1) AND ($2::text IS NULL OR l.status=$2)'; sort = 'l.updated_at DESC,l.id DESC'; params = [pattern, input.status || null]; mapper = lead
    } else if (input.view === 'orders') {
      from = "public.orders o JOIN source_contacts source ON source.source_type='order' AND source.source_id=o.id::text"
      fields = 'o.id,source.contact_key,o.ordernumber,o.status,o.totalamount,o.createdat,o.updatedat'
      where = '($1::text IS NULL OR o.ordernumber ILIKE $1 OR o.customer_name ILIKE $1 OR o.customer_email ILIKE $1 OR o.customer_phone ILIKE $1) AND ($2::text IS NULL OR o.status=$2)'; sort = 'o.updatedat DESC,o.id'; params = [pattern, input.status || null]; mapper = order
    } else {
      from = TASK_FROM; fields = TASK_FIELDS; where = '($1::text IS NULL OR t.title ILIKE $1 OR owner.name ILIKE $1) AND ($2::text IS NULL OR t.status=$2)'; sort = 't.created_at DESC,t.id'; params = [pattern, input.status || null]; mapper = task
    }
    try {
      const [items, total, summary, owners, pipeline] = await Promise.all([
        database.query<Row>(`${CONTACT_CTE} SELECT ${fields} FROM ${from} WHERE ${where} ORDER BY ${sort} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, input.pageSize, offset]),
        database.query<Row>(`${CONTACT_CTE} SELECT count(*)::int AS total FROM ${from} WHERE ${where}`, params),
        database.query<Row>(`${CONTACT_CTE} SELECT (SELECT count(*)::int FROM contacts) AS contacts,
          (SELECT count(*)::int FROM public.leads) AS leads,(SELECT count(*)::int FROM public.orders) AS orders,
          (SELECT count(*)::int FROM public.crm_tasks WHERE status IN ('open','in_progress')) AS open_tasks,
          (SELECT count(*)::int FROM public.crm_tasks WHERE status IN ('open','in_progress') AND due_at<NOW()) AS overdue_tasks`),
        database.query<Row>("SELECT id,name,role FROM public.staff_members WHERE status='active' AND role IN ('sales_agent','support_team') ORDER BY name,id"),
        database.query<Row>('SELECT status,count(*)::int AS count FROM public.leads GROUP BY status ORDER BY status'),
      ])
      const metrics = summary.rows[0], count = Number(total.rows[0].total)
      return {
        available: true, checkedAt: new Date().toISOString(), view: input.view, items: items.rows.map(mapper), pagination: { page: input.page, pageSize: input.pageSize, total: count, hasMore: offset + items.rows.length < count },
        summary: { contacts: Number(metrics.contacts), leads: Number(metrics.leads), orders: Number(metrics.orders), openTasks: Number(metrics.open_tasks), overdueTasks: Number(metrics.overdue_tasks) },
        owners: owners.rows.map(row => ({ id: String(row.id), name: String(row.name), role: String(row.role) })), pipeline: pipeline.rows.map(row => ({ status: String(row.status), count: Number(row.count) })),
        sourceUrl: '/admin/crm', currency: 'USD', note: 'Contact identity uses exact normalized email, otherwise phone digits; records without either stay separate. Summary and pipeline cover all current source records; the table is filtered and paginated. Paid totals follow recorded paid/shipped/delivered order status, not reconciled accounting. CRM ownership and tasks do not change source-record assignments or send messages.',
      }
    } catch (error) { return storageError(error) }
  }
  async function getCrmContact(rawKey: string): Promise<CrmContactDetail> {
    await requireCrmAdministrator(); const key = parse(crmContactKeySchema, rawKey)
    try {
      const current = await getContact(database, key)
      const [leads, orders, tasks, notes] = await Promise.all([
        database.query<Row>(`${CONTACT_CTE} SELECT l.id,source.contact_key,l.status,l.quote_amount,l.created_at,l.updated_at,concat_ws(' ',l.year,l.make,l.model,l.part_type) AS part FROM public.leads l JOIN source_contacts source ON source.source_type='quote' AND source.source_id=l.id::text WHERE source.contact_key=$1 ORDER BY l.created_at DESC,l.id DESC LIMIT 101`, [key]),
        database.query<Row>(`${CONTACT_CTE} SELECT o.id,source.contact_key,o.ordernumber,o.status,o.totalamount,o.createdat,o.updatedat FROM public.orders o JOIN source_contacts source ON source.source_type='order' AND source.source_id=o.id::text WHERE source.contact_key=$1 ORDER BY o.createdat DESC,o.id LIMIT 101`, [key]),
        database.query<Row>(`SELECT ${TASK_FIELDS} FROM ${TASK_FROM} WHERE t.contact_key=$1 ORDER BY t.created_at DESC,t.id LIMIT 101`, [key]),
        database.query<Row>('SELECT id,body,author_name,created_at FROM public.crm_notes WHERE contact_key=$1 ORDER BY created_at DESC,id LIMIT 101', [key]),
      ])
      return { contact: current, leads: leads.rows.slice(0, 100).map(lead), orders: orders.rows.slice(0, 100).map(order), tasks: tasks.rows.slice(0, 100).map(task), notes: notes.rows.slice(0, 100).map(note), checkedAt: new Date().toISOString(), limits: { leads: 100, orders: 100, tasks: 100, notes: 100 }, truncated: { leads: leads.rows.length > 100, orders: orders.rows.length > 100, tasks: tasks.rows.length > 100, notes: notes.rows.length > 100 } }
    } catch (error) { return storageError(error) }
  }
  async function createCrmItem(raw: unknown) {
    const actor = await requireCrmAdministrator(), input = parse(crmCreateRequestSchema, raw)
    return transaction(async client => {
      await assertActor(client, actor)
      if (input.action === 'create_contact') {
        const email = input.contact.email || null, phone = input.contact.phone || null, digits = phone?.replace(/\D/g, '') || null
        const key = `${email ? 'email' : 'phone'}:${createHash('md5').update(email || digits!).digest('hex')}`
        const duplicate = await client.query(`${CONTACT_CTE} SELECT contact_key FROM source_contacts WHERE contact_key=$1 OR ($2::text IS NOT NULL AND lower(trim(email))=$2) OR ($3::text IS NOT NULL AND regexp_replace(coalesce(phone,''),'[^0-9]','','g')=$3) LIMIT 1`, [key, email, digits])
        if (duplicate.rows[0]) throw new CrmError('A matching contact already exists in CRM or the order/lead records. Open that contact instead.', 409, 'CRM_DUPLICATE')
        const id = randomUUID()
        await client.query('INSERT INTO public.crm_contacts(id,contact_key,name,email,phone,company,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)', [id, key, input.contact.name, email, phone, input.contact.company || null, actorId(actor)])
        await audit(client, actor, 'contact_created', key, id)
        return { success: true as const, contact: await getContact(client, key) }
      }
      if (input.action === 'create_task') {
        const value = input.task; await getContact(client, value.contactKey); await owner(client, value.ownerId)
        if (value.sourceType && value.sourceId) {
          const table = value.sourceType === 'order' ? 'orders' : 'leads'
          await client.query(`SELECT id FROM public.${table} WHERE id::text=$1 FOR SHARE`, [value.sourceId])
          const source = await client.query(`${CONTACT_CTE} SELECT source_id FROM source_contacts WHERE source_type=$1 AND source_id=$2 AND contact_key=$3`, [value.sourceType, value.sourceId, value.contactKey])
          if (!source.rows[0]) throw new CrmError('The source record does not belong to this contact.', 409, 'CRM_SOURCE_MISMATCH')
        }
        const id = randomUUID()
        await client.query(`INSERT INTO public.crm_tasks(id,contact_key,title,owner_staff_id,due_at,source_type,source_id,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8)`, [id, value.contactKey, value.title, value.ownerId, value.dueAt || null, value.sourceType || null, value.sourceId || null, actorId(actor)])
        await audit(client, actor, 'task_created', value.contactKey, id, { ownerId: value.ownerId, sourceType: value.sourceType || null, sourceId: value.sourceId || null })
        const saved = await client.query<Row>(`SELECT ${TASK_FIELDS} FROM ${TASK_FROM} WHERE t.id=$1`, [id])
        return { success: true as const, task: task(saved.rows[0]) }
      }
      if (input.action === 'add_note') {
        await getContact(client, input.note.contactKey)
        const { rows } = await client.query<Row>('INSERT INTO public.crm_notes(id,contact_key,body,author_id,author_name) VALUES($1,$2,$3,$4,$5) RETURNING id,body,author_name,created_at', [randomUUID(), input.note.contactKey, input.note.body, actorId(actor), actorName(actor)])
        await audit(client, actor, 'note_added', input.note.contactKey, String(rows[0].id))
        return { success: true as const, note: note(rows[0]) }
      }
      const { contactKey, ownerId } = input.assignment
      await getContact(client, contactKey)
      const selected = ownerId ? await owner(client, ownerId) : null
      if (ownerId) await client.query(`INSERT INTO public.crm_contact_assignments(contact_key,staff_id,updated_by,updated_at) VALUES($1,$2,$3,NOW()) ON CONFLICT(contact_key) DO UPDATE SET staff_id=EXCLUDED.staff_id,updated_by=EXCLUDED.updated_by,updated_at=NOW()`, [contactKey, ownerId, actorId(actor)])
      else await client.query('DELETE FROM public.crm_contact_assignments WHERE contact_key=$1', [contactKey])
      await audit(client, actor, 'contact_assigned', contactKey, null, { ownerId })
      return { success: true as const, assignment: { contactKey, ownerId, ownerName: selected ? String(selected.name) : null } }
    })
  }
  async function updateCrmItem(raw: unknown) {
    const actor = await requireCrmAdministrator(), input = parse(crmUpdateRequestSchema, raw)
    return transaction(async client => {
      await assertActor(client, actor)
      const existing = await client.query<Row>('SELECT * FROM public.crm_tasks WHERE id=$1 FOR UPDATE', [input.id])
      const before = existing.rows[0]
      if (!before) throw new CrmError('CRM task not found.', 404, 'CRM_TASK_NOT_FOUND')
      if (input.patch.expectedUpdatedAt && new Date(iso(before.updated_at)).getTime() !== new Date(input.patch.expectedUpdatedAt).getTime()) throw new CrmError('This task changed after it was loaded. Refresh before saving.', 409, 'CRM_TASK_STALE')
      const ownerId = input.patch.ownerId ?? String(before.owner_staff_id)
      if (input.patch.ownerId) await owner(client, ownerId)
      const status = input.patch.status || String(before.status), dueAt = input.patch.dueAt === undefined ? before.due_at : input.patch.dueAt
      const updated = await client.query('UPDATE public.crm_tasks SET title=$2,owner_staff_id=$3,due_at=$4,status=$5,completed_at=CASE WHEN $5=\'completed\' THEN coalesce(completed_at,NOW()) ELSE NULL END,updated_by=$6,updated_at=NOW() WHERE id=$1 RETURNING id', [input.id, input.patch.title || before.title, ownerId, dueAt, status, actorId(actor)])
      if (!updated.rows[0]) throw new CrmError('The task could not be saved. Refresh CRM.', 409, 'CRM_TASK_NOT_SAVED')
      await audit(client, actor, 'task_updated', String(before.contact_key), input.id, { previousStatus: before.status, status, previousOwnerId: before.owner_staff_id, ownerId })
      const saved = await client.query<Row>(`SELECT ${TASK_FIELDS} FROM ${TASK_FROM} WHERE t.id=$1`, [input.id])
      return { success: true as const, task: task(saved.rows[0]) }
    })
  }
  return { requireCrmAdministrator, getCrmSnapshot, getCrmContact, createCrmItem, updateCrmItem }
}

const service = createCrmService({ database: pool, session: getAdminSession })
export const { requireCrmAdministrator, getCrmSnapshot, getCrmContact, createCrmItem, updateCrmItem } = service
