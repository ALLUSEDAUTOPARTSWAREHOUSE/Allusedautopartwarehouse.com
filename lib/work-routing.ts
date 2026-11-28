import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getStaffSession, type StaffSession } from '@/lib/staff-auth'
import { getAdminSession, type AdminSession } from '@/lib/admin-auth'
import {
  presenceInputSchema, routingSettingsSchema, staffChatActionSchema, staffChatIdSchema, staffChatQuerySchema,
  WORK_HEARTBEAT_SECONDS, WORK_IDLE_SECONDS, WORK_PRESENCE_TTL_SECONDS, WORK_SWEEP_LIMIT,
  type RoutingStaff, type RoutingSweepResult, type StaffChatConversation, type StaffChatDetail,
  type StaffChatIndex, type StaffChatSaveResult, type StaffPresenceResponse, type WorkCounts,
  type WorkRoutingOverview, type WorkType,
} from '@/lib/work-routing-policy'
import type { z } from 'zod'

type Row = Record<string, unknown>
type Client = Pick<PoolClient, 'query'>
type Actor = { id: string; name: string; role: string; email?: string; staff?: StaffSession | AdminSession }
type Dependencies = { database: Pick<Pool, 'query' | 'connect'>; staff: () => Promise<StaffSession | null>; admin: () => Promise<AdminSession | null>; now?: () => Date }
type Counts = WorkCounts & { lastAssignedAt: string | null }
const SYSTEM: Actor = { id: 'system', name: 'Automatic work routing', role: 'system' }
const ACTIVE_QUOTES = "('new','contacted','quoted')"
const ACTIVE_ORDERS = "('pending','reserved_pending_fitment','confirmed','paid','shipped')"
const iso = (value: unknown) => value instanceof Date ? value.toISOString() : value == null ? null : String(value)
const truth = (value: unknown) => value === true
const normalizeTimestamp = (value: string) => value.replace(/\.(\d{1,6})Z$/, (_, fraction: string) => `.${fraction.padEnd(6, '0')}Z`)
const sourceUrl = (type: WorkType, id: string) => `/admin/${type === 'quote' ? 'quotes' : type === 'order' ? 'orders' : 'chats'}?${type === 'chat' ? 'conversationId' : 'recordId'}=${encodeURIComponent(id)}`
const parse = <T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown): T => {
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new WorkRoutingError('Invalid work availability or assignment request.', 400, 'INVALID_REQUEST')
  return parsed.data
}
export class WorkRoutingError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'WORK_ROUTING_INVALID') { super(message); this.name = 'WorkRoutingError' }
}
function failure(error: unknown): never {
  if (error instanceof WorkRoutingError) throw error
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (['42P01', '42703'].includes(code)) throw new WorkRoutingError('Work routing storage is not ready. Apply the reviewed staff-access, live-chat and work-routing migrations.', 503, 'WORK_ROUTING_STORAGE_UNAVAILABLE')
  if (code === '23505') throw new WorkRoutingError('This work request conflicts with an existing saved record. Refresh before retrying.', 409, 'WORK_ROUTING_CONFLICT')
  throw new WorkRoutingError('Work availability or assignment could not be confirmed. Refresh the workspace before retrying.', 503, 'WORK_ROUTING_UNAVAILABLE')
}

export function createWorkRoutingService(deps: Dependencies) {
  const database = deps.database, now = deps.now || (() => new Date())
  async function requireStaff(supportOnly = false) {
    let staff
    try { staff = await deps.staff() } catch { throw new WorkRoutingError('Staff authorization could not be verified.', 503, 'AUTH_UNAVAILABLE') }
    if (!staff) throw new WorkRoutingError('Sign in with your individual staff account.', 401, 'UNAUTHORIZED')
    if (supportOnly && staff.role !== 'support_team') throw new WorkRoutingError('Only the assigned support team member can use this chat workspace.', 403, 'FORBIDDEN')
    return staff
  }
  async function requireAdmin(): Promise<Actor> {
    let session
    try { session = await deps.admin() } catch { throw new WorkRoutingError('Administrator authorization could not be verified.', 503, 'AUTH_UNAVAILABLE') }
    if (!session?.email) throw new WorkRoutingError('Administrator sign-in is required.', 401, 'UNAUTHORIZED')
    const email = session.email.trim().toLowerCase()
    if (session.source === 'staff' && !session.staffId) throw new WorkRoutingError('Individual administrator identity is required.', 401, 'UNAUTHORIZED')
    return { id: session.source === 'staff' ? session.staffId! : `admin:${email}`, name: session.name || email, role: session.source === 'staff' ? session.staffRole || 'staff_admin' : 'admin', email, staff: session }
  }
  const staffActor = (staff: StaffSession): Actor => ({ id: staff.id, name: staff.name, role: staff.role, email: staff.email, staff })
  async function lockStaff(client: Client, staff: StaffSession) {
    const row = (await client.query<Row>(`SELECT s.id,s.name,s.email,s.role,s.status,c.session_version FROM public.staff_members s
      JOIN public.staff_credentials c ON c.staff_id=s.id WHERE s.id=$1 FOR UPDATE OF s,c`, [staff.id])).rows[0]
    if (!row || row.status !== 'active' || row.email !== staff.email || row.role !== staff.role || staff.exp * 1000 <= now().getTime() || (staff.sessionVersion !== undefined && Number(row.session_version) !== staff.sessionVersion)) throw new WorkRoutingError('Your staff session changed. Sign in again.', 401, 'ACCESS_CHANGED')
    return row
  }
  async function lockAdmin(client: Client, actor: Actor) {
    const session = actor.staff as AdminSession | undefined
    if (session?.source !== 'staff') return
    const row = (await client.query<Row>(`SELECT s.email,s.role,s.status,coalesce(to_jsonb(s)->>'access_level','limited') AS access_level
      FROM public.staff_members s WHERE s.id=$1 FOR SHARE`, [session.staffId])).rows[0]
    if (!row || row.status !== 'active' || row.email !== actor.email || row.access_level !== 'all' || (session.staffRole && row.role !== session.staffRole)) throw new WorkRoutingError('Your administrator access changed. Sign in again.', 401, 'ACCESS_CHANGED')
  }
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient | undefined, commitStarted = false, failed = true
    try {
      client = await database.connect(); await client.query('BEGIN')
      const result = await work(client)
      commitStarted = true; await client.query('COMMIT'); failed = false; return result
    } catch (error) {
      await client?.query('ROLLBACK').catch(() => undefined)
      if (commitStarted) throw new WorkRoutingError('The saved result is uncertain. Refresh first; retry a chat reply only with its original request ID and exact text.', 503, 'WORK_SAVE_UNCERTAIN')
      return failure(error)
    } finally { client?.release(failed) }
  }
  async function audit(client: Client, actor: Actor, action: string, outcome: string, type: WorkType | null = null, id: string | null = null, staffId: string | null = null) {
    await client.query(`INSERT INTO public.work_routing_events(id,actor_id,actor_name,actor_role,action,record_type,record_id,staff_id,outcome,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [randomUUID(), actor.id, actor.name, actor.role, action, type, id, staffId, outcome, now().toISOString()])
  }
  async function settings(client: Client = database, lock = false) {
    const row = (await client.query<Row>(`SELECT enabled,to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at
      FROM public.work_routing_settings WHERE id=1${lock ? ' FOR UPDATE' : ''}`)).rows[0]
    if (!row) throw new WorkRoutingError('Work routing settings are not initialized. Apply the reviewed migration.', 503, 'WORK_ROUTING_STORAGE_UNAVAILABLE')
    return { enabled: truth(row.enabled), updatedAt: iso(row.updated_at)! }
  }
  async function workloads(client: Client = database, staffId: string | null = null) {
    const { rows } = await client.query<Row>(`SELECT staff_id,
      SUM(CASE WHEN kind='order' AND active THEN 1 ELSE 0 END)::int AS orders,
      SUM(CASE WHEN kind='quote' AND active THEN 1 ELSE 0 END)::int AS quotes,
      SUM(CASE WHEN kind='chat' AND active THEN 1 ELSE 0 END)::int AS chats,
      MAX(updated_at) AS last_assigned_at FROM (
        SELECT a.staff_id,'order' AS kind,o.status IN ${ACTIVE_ORDERS} AS active,a.updated_at FROM public.followup_assignments a JOIN public.orders o ON o.id::text=a.record_id WHERE a.record_type='order'
        UNION ALL SELECT a.staff_id,'quote' AS kind,l.status IN ${ACTIVE_QUOTES} AS active,a.updated_at FROM public.followup_assignments a JOIN public.leads l ON l.id::text=a.record_id WHERE a.record_type='quote'
        UNION ALL SELECT a.staff_id,'chat' AS kind,c.status='open' AS active,a.updated_at FROM public.chat_assignments a JOIN public.chat_conversations c ON c.id=a.conversation_id
      ) assigned WHERE ($1::text IS NULL OR staff_id=$1) GROUP BY staff_id`, [staffId])
    return new Map<string, Counts>(rows.map(row => [String(row.staff_id), { orders: Number(row.orders), quotes: Number(row.quotes), chats: Number(row.chats), lastAssignedAt: iso(row.last_assigned_at) }]))
  }
  async function presenceRows(client: Client, at: Date, staffId: string | null = null) {
    const ttl = new Date(at.getTime() - WORK_PRESENCE_TTL_SECONDS * 1000).toISOString(), idle = new Date(at.getTime() - WORK_IDLE_SECONDS * 1000).toISOString()
    return (await client.query<Row>(`SELECT s.id,s.name,s.role,s.status,coalesce(p.availability,'away') AS availability,
      MAX(t.last_seen_at) AS last_heartbeat_at,MAX(t.last_interaction_at) AS last_interaction_at,
      coalesce(bool_or(t.last_seen_at>=$1 AND t.visible=TRUE),FALSE) AS visible_recent,
      coalesce(bool_or(t.last_seen_at>=$1 AND t.visible=TRUE AND t.last_interaction_at>=$2),FALSE) AS active_recent
      FROM public.staff_members s LEFT JOIN public.staff_work_presence p ON p.staff_id=s.id
      LEFT JOIN public.staff_credentials c ON c.staff_id=s.id
      LEFT JOIN public.staff_presence_tabs t ON t.staff_id=s.id AND t.session_version=c.session_version AND t.staff_role=s.role AND t.staff_email=s.email AND t.session_expires_at>$3
      WHERE ($4::text IS NULL OR s.id=$4)
      GROUP BY s.id,s.name,s.role,s.status,p.availability ORDER BY s.name,s.id LIMIT 500`, [ttl, idle, at.toISOString(), staffId])).rows
  }
  function presenceView(row: Row, counts: Counts | undefined, routingEnabled: boolean, at: Date): StaffPresenceResponse {
    const availability = row.availability === 'available' ? 'available' : 'away'
    const lastHeartbeatAt = iso(row.last_heartbeat_at), lastInteractionAt = iso(row.last_interaction_at)
    const reason = row.status !== 'active' ? 'inactive' : !['sales_agent', 'support_team', 'buying_team', 'finance_team'].includes(String(row.role)) ? 'ineligible'
      : availability === 'away' ? 'away' : !lastHeartbeatAt || Date.parse(lastHeartbeatAt) < at.getTime() - WORK_PRESENCE_TTL_SECONDS * 1000 ? 'expired'
        : !truth(row.visible_recent) ? 'hidden' : !truth(row.active_recent) ? 'idle' : 'available'
    const assigned = counts || { orders: 0, quotes: 0, chats: 0, lastAssignedAt: null }
    const assignments = { orders: assigned.orders, quotes: assigned.quotes, chats: assigned.chats }
    return {
      checkedAt: at.toISOString(), availability, eligible: reason === 'available', reason, lastHeartbeatAt, lastInteractionAt,
      assignments, assignmentVersion: createHash('sha256').update(JSON.stringify({ ...assignments, lastAssignedAt: assigned.lastAssignedAt })).digest('hex').slice(0, 24),
      routingEnabled, heartbeatSeconds: WORK_HEARTBEAT_SECONDS, ttlSeconds: WORK_PRESENCE_TTL_SECONDS, idleSeconds: WORK_IDLE_SECONDS,
    }
  }
  async function readMyPresence(): Promise<StaffPresenceResponse> {
    const staff = await requireStaff(), at = now()
    try {
      const [state, rows, counts] = await Promise.all([settings(), presenceRows(database, at, staff.id), workloads(database, staff.id)])
      if (!rows[0]) throw new WorkRoutingError('Your staff record is unavailable.', 401, 'ACCESS_CHANGED')
      return presenceView(rows[0], counts.get(staff.id), state.enabled, at)
    } catch (error) { return failure(error) }
  }
  async function savePresence(raw: unknown): Promise<StaffPresenceResponse> {
    const staff = await requireStaff(), input = parse(presenceInputSchema, raw)
    await transaction(async client => {
      const currentStaff = await lockStaff(client, staff), at = now(), timestamp = at.toISOString()
      await client.query('DELETE FROM public.staff_presence_tabs WHERE staff_id=$1 AND last_seen_at<$2', [staff.id, new Date(at.getTime() - 86400_000).toISOString()])
      const tabs = (await client.query<Row>('SELECT count(*)::int AS count FROM public.staff_presence_tabs WHERE staff_id=$1 AND last_seen_at>=$2', [staff.id, new Date(at.getTime() - WORK_PRESENCE_TTL_SECONDS * 1000).toISOString()])).rows[0]
      const existing = (await client.query<Row>('SELECT sequence FROM public.staff_presence_tabs WHERE staff_id=$1 AND tab_id=$2', [staff.id, input.tabId])).rows[0]
      if (!existing && Number(tabs.count) >= 20) throw new WorkRoutingError('Too many active browser tabs. Close an older tab and try again later.', 429, 'TOO_MANY_TABS')
      await client.query(`INSERT INTO public.staff_presence_tabs(staff_id,tab_id,sequence,visible,last_seen_at,last_interaction_at,session_version,session_expires_at,staff_role,staff_email)
        VALUES($1,$2,-1,FALSE,$3,NULL,$4,$5,$6,$7) ON CONFLICT(staff_id,tab_id) DO NOTHING`, [staff.id, input.tabId, timestamp, currentStaff.session_version, new Date(staff.exp * 1000).toISOString(), staff.role, staff.email])
      const tab = (await client.query<Row>('SELECT sequence FROM public.staff_presence_tabs WHERE staff_id=$1 AND tab_id=$2 FOR UPDATE', [staff.id, input.tabId])).rows[0]
      if (Number(tab.sequence) >= input.sequence) return
      const interactionAt = input.interactionAgeSeconds === null ? null : new Date(at.getTime() - input.interactionAgeSeconds * 1000).toISOString()
      await client.query(`UPDATE public.staff_presence_tabs SET sequence=$3,visible=$4,last_seen_at=$5,last_interaction_at=$6,session_version=$7,session_expires_at=$8,staff_role=$9,staff_email=$10 WHERE staff_id=$1 AND tab_id=$2`, [staff.id, input.tabId, input.sequence, input.visible, timestamp, interactionAt, currentStaff.session_version, new Date(staff.exp * 1000).toISOString(), staff.role, staff.email])
      await client.query("INSERT INTO public.staff_work_presence(staff_id,availability,updated_at) VALUES($1,'away',$2) ON CONFLICT(staff_id) DO NOTHING", [staff.id, timestamp])
      if (input.action === 'availability') {
        const current = (await client.query<Row>('SELECT availability FROM public.staff_work_presence WHERE staff_id=$1 FOR UPDATE', [staff.id])).rows[0]
        if (current.availability !== input.availability) {
          await client.query('UPDATE public.staff_work_presence SET availability=$2,updated_at=$3 WHERE staff_id=$1', [staff.id, input.availability, timestamp])
          await audit(client, staffActor(staff), 'availability_changed', input.availability, null, null, staff.id)
        }
      }
    })
    return readMyPresence()
  }
  async function getRoutingOverview(): Promise<WorkRoutingOverview> {
    await requireAdmin()
    const at = now()
    try {
      const [state, rows, counts, totals, backlog, recent, globalEligible] = await Promise.all([
        settings(), presenceRows(database, at), workloads(),
        database.query<Row>('SELECT count(*)::int AS count FROM public.staff_members'),
        database.query<Row>(`SELECT
          (SELECT count(*)::int FROM public.orders o WHERE o.status IN ${ACTIVE_ORDERS} AND NOT EXISTS(SELECT 1 FROM public.followup_assignments a WHERE a.record_type='order' AND a.record_id=o.id::text)) AS orders,
          (SELECT count(*)::int FROM public.leads l WHERE l.status IN ${ACTIVE_QUOTES} AND NOT EXISTS(SELECT 1 FROM public.followup_assignments a WHERE a.record_type='quote' AND a.record_id=l.id::text)) AS quotes,
          (SELECT count(*)::int FROM public.chat_conversations c WHERE c.status='open' AND NOT EXISTS(SELECT 1 FROM public.chat_assignments a WHERE a.conversation_id=c.id)) AS chats`),
        database.query<Row>(`SELECT e.id,e.record_type,e.record_id,e.staff_id,e.created_at,s.name AS staff_name FROM public.work_routing_events e LEFT JOIN public.staff_members s ON s.id=e.staff_id
          WHERE e.action='work_assigned' ORDER BY e.created_at DESC,e.id DESC LIMIT 50`),
        database.query<Row>(`SELECT coalesce(SUM(CASE WHEN s.role='sales_agent' THEN 1 ELSE 0 END),0)::int AS sales,
          coalesce(SUM(CASE WHEN s.role='support_team' THEN 1 ELSE 0 END),0)::int AS support,
          coalesce(SUM(CASE WHEN s.role='buying_team' THEN 1 ELSE 0 END),0)::int AS buying,
          coalesce(SUM(CASE WHEN s.role='finance_team' THEN 1 ELSE 0 END),0)::int AS finance
          FROM public.staff_members s JOIN public.staff_work_presence p ON p.staff_id=s.id JOIN public.staff_credentials credentials ON credentials.staff_id=s.id
          WHERE s.status='active' AND s.role IN ('sales_agent','support_team','buying_team','finance_team') AND p.availability='available'
          AND EXISTS(SELECT 1 FROM public.staff_presence_tabs t WHERE t.staff_id=s.id AND t.visible=TRUE AND t.last_seen_at>=$1 AND t.last_interaction_at>=$2
            AND t.session_version=credentials.session_version AND t.session_expires_at>$3 AND t.staff_role=s.role AND t.staff_email=s.email)`, [new Date(at.getTime() - WORK_PRESENCE_TTL_SECONDS * 1000).toISOString(), new Date(at.getTime() - WORK_IDLE_SECONDS * 1000).toISOString(), at.toISOString()]),
      ])
      const staff: RoutingStaff[] = rows.map(row => ({ ...presenceView(row, counts.get(String(row.id)), state.enabled, at), id: String(row.id), name: String(row.name), role: row.role as RoutingStaff['role'], status: String(row.status) }))
      return {
        checkedAt: at.toISOString(), settings: state, staff,
        backlog: { orders: Number(backlog.rows[0].orders), quotes: Number(backlog.rows[0].quotes), chats: Number(backlog.rows[0].chats) },
        eligibleUsers: { sales: Number(globalEligible.rows[0].sales), support: Number(globalEligible.rows[0].support), buying: Number(globalEligible.rows[0].buying), finance: Number(globalEligible.rows[0].finance) },
        recentAssignments: recent.rows.map(row => ({ id: String(row.id), recordType: row.record_type as WorkType, recordId: String(row.record_id), staffId: String(row.staff_id), staffName: row.staff_name == null ? null : String(row.staff_name), assignedAt: iso(row.created_at)!, sourceUrl: sourceUrl(row.record_type as WorkType, String(row.record_id)) })),
        limits: { staff: 500, staffTotal: Number(totals.rows[0].count), staffTruncated: Number(totals.rows[0].count) > staff.length, assignments: 50, sweep: WORK_SWEEP_LIMIT },
        note: 'Available means an active eligible staff account explicitly chose Available and has a recent visible tab with recent interaction. This is reported browser presence, not proof of work. Quotes/orders route to sales; chats route to support. Lowest active workload is preferred. Existing owners are preserved, including unavailable owners. Unassigned backlog remains when no eligible user is present. Recent assignment history shows routing events only.',
      }
    } catch (error) { return failure(error) }
  }
  async function setRoutingSettings(raw: unknown) {
    const actor = await requireAdmin(), input = parse(routingSettingsSchema, raw)
    await transaction(async client => {
      await lockAdmin(client, actor)
      const current = await settings(client, true)
      if (input.expectedUpdatedAt && normalizeTimestamp(current.updatedAt) !== normalizeTimestamp(input.expectedUpdatedAt)) throw new WorkRoutingError('Routing settings changed. Refresh and review the current state.', 409, 'ROUTING_STALE')
      if (current.enabled === input.enabled) return
      await client.query('UPDATE public.work_routing_settings SET enabled=$1,updated_at=$2 WHERE id=1', [input.enabled, now().toISOString()])
      await audit(client, actor, 'routing_settings_changed', input.enabled ? 'enabled' : 'disabled')
    })
    return getRoutingOverview()
  }
  async function runRoutingSweep(options: { limit?: number; recordType?: WorkType; recordId?: string; actor?: Actor } = {}): Promise<RoutingSweepResult> {
    const limit = Number.isSafeInteger(options.limit) ? Math.max(1, Math.min(WORK_SWEEP_LIMIT, options.limit!)) : WORK_SWEEP_LIMIT
    return transaction(async client => {
      // Serialize workload selection and claim creation across workers. Source
      // row locks plus unique assignment keys preserve concurrent manual owners.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('auapw-work-routing',0))")
      const actor = options.actor || SYSTEM
      await lockAdmin(client, actor)
      const state = (await client.query<Row>('SELECT enabled FROM public.work_routing_settings WHERE id=1 FOR SHARE')).rows[0]
      if (!state) throw new WorkRoutingError('Work routing settings are unavailable.', 503, 'WORK_ROUTING_STORAGE_UNAVAILABLE')
      const at = now(), timestamp = at.toISOString()
      if (!truth(state.enabled)) return { checkedAt: timestamp, enabled: false, assigned: 0, limit, assignments: [] }
      const eligible = (await client.query<Row>(`SELECT s.id,s.role FROM public.staff_members s JOIN public.staff_work_presence p ON p.staff_id=s.id
        JOIN public.staff_credentials credentials ON credentials.staff_id=s.id
        WHERE s.status='active' AND s.role IN ('sales_agent','support_team') AND p.availability='available'
        AND EXISTS(SELECT 1 FROM public.staff_presence_tabs t WHERE t.staff_id=s.id AND t.visible=TRUE AND t.last_seen_at>=$1 AND t.last_interaction_at>=$2
          AND t.session_version=credentials.session_version AND t.session_expires_at>$3 AND t.staff_role=s.role AND t.staff_email=s.email)
        ORDER BY s.id FOR SHARE OF s,p,credentials`, [new Date(at.getTime() - WORK_PRESENCE_TTL_SECONDS * 1000).toISOString(), new Date(at.getTime() - WORK_IDLE_SECONDS * 1000).toISOString(), timestamp])).rows
      if (!eligible.length) return { checkedAt: timestamp, enabled: true, assigned: 0, limit, assignments: [] }
      const candidates = (await client.query<Row>(`SELECT * FROM (
        SELECT 'quote' AS record_type,l.id::text AS record_id,l.created_at AS created_at FROM public.leads l WHERE l.status IN ${ACTIVE_QUOTES} AND NOT EXISTS(SELECT 1 FROM public.followup_assignments a WHERE a.record_type='quote' AND a.record_id=l.id::text)
        UNION ALL SELECT 'order' AS record_type,o.id::text AS record_id,o.createdat AS created_at FROM public.orders o WHERE o.status IN ${ACTIVE_ORDERS} AND NOT EXISTS(SELECT 1 FROM public.followup_assignments a WHERE a.record_type='order' AND a.record_id=o.id::text)
        UNION ALL SELECT 'chat' AS record_type,c.id AS record_id,c.created_at AS created_at FROM public.chat_conversations c WHERE c.status='open' AND NOT EXISTS(SELECT 1 FROM public.chat_assignments a WHERE a.conversation_id=c.id)
      ) candidates WHERE ($1::text IS NULL OR record_type=$1) AND ($2::text IS NULL OR record_id=$2)
        AND ((record_type IN ('quote','order') AND $3::boolean) OR (record_type='chat' AND $4::boolean))
      ORDER BY created_at,record_type,record_id LIMIT $5`, [options.recordType || null, options.recordId || null, eligible.some(row => row.role === 'sales_agent'), eligible.some(row => row.role === 'support_team'), limit])).rows
      const counts = await workloads(client), assignments: RoutingSweepResult['assignments'] = []
      for (const record of candidates) {
        const type = record.record_type as WorkType, id = String(record.record_id), role = type === 'chat' ? 'support_team' : 'sales_agent'
        const staff = eligible.filter(row => row.role === role).sort((a, b) => {
          const left = counts.get(String(a.id)), right = counts.get(String(b.id))
          return ((left?.orders || 0) + (left?.quotes || 0) + (left?.chats || 0)) - ((right?.orders || 0) + (right?.quotes || 0) + (right?.chats || 0)) || String(left?.lastAssignedAt || '').localeCompare(String(right?.lastAssignedAt || '')) || String(a.id).localeCompare(String(b.id))
        })[0]
        if (!staff) continue
        const table = type === 'quote' ? 'leads' : type === 'order' ? 'orders' : 'chat_conversations'
        const status = (await client.query<Row>(`SELECT status FROM public.${table} WHERE id::text=$1 FOR UPDATE`, [id])).rows[0]?.status
        const active = type === 'quote' ? ['new', 'contacted', 'quoted'].includes(String(status)) : type === 'order' ? ['pending', 'reserved_pending_fitment', 'confirmed', 'paid', 'shipped'].includes(String(status)) : status === 'open'
        if (!active) continue
        const assigned = type === 'chat'
          ? await client.query(`INSERT INTO public.chat_assignments(conversation_id,staff_id,assigned_by_email,created_at,updated_at) VALUES($1,$2,NULL,$3,$3) ON CONFLICT(conversation_id) DO NOTHING RETURNING staff_id`, [id, staff.id, timestamp])
          : await client.query(`INSERT INTO public.followup_assignments(record_type,record_id,staff_id,assigned_by_email,created_at,updated_at) VALUES($1,$2,$3,NULL,$4,$4) ON CONFLICT(record_type,record_id) DO NOTHING RETURNING staff_id`, [type, id, staff.id, timestamp])
        if (!assigned.rows.length) continue
        await audit(client, actor, 'work_assigned', 'assigned', type, id, String(staff.id))
        const count = counts.get(String(staff.id)) || { orders: 0, quotes: 0, chats: 0, lastAssignedAt: null }
        count[type === 'quote' ? 'quotes' : type === 'order' ? 'orders' : 'chats']++
        count.lastAssignedAt = timestamp; counts.set(String(staff.id), count)
        assignments.push({ recordType: type, recordId: id, staffId: String(staff.id) })
      }
      return { checkedAt: timestamp, enabled: true, assigned: assignments.length, limit, assignments }
    })
  }
  async function runAdminRoutingSweep() { return runRoutingSweep({ actor: await requireAdmin() }) }

  const chatProjection = (row: Row, staff: StaffSession): StaffChatConversation => ({
    id: String(row.id), customerName: row.customer_name == null ? null : String(row.customer_name), status: row.status === 'closed' ? 'closed' : 'open',
    unreadForStaff: truth(row.unread_for_admin), lastMessageAt: iso(row.last_message_at)!, createdAt: iso(row.created_at)!, assignedAt: iso(row.assigned_at)!,
    sourceUrl: staff.accessLevel === 'all' ? sourceUrl('chat', String(row.id)) : `/staff/support?chatId=${encodeURIComponent(String(row.id))}`,
  })
  const CHAT_SCOPE = `FROM public.chat_conversations c JOIN public.chat_assignments a ON a.conversation_id=c.id
    JOIN public.staff_members s ON s.id=a.staff_id WHERE a.staff_id=$1 AND s.email=$2 AND s.role='support_team' AND s.status='active'`
  const CHAT_FIELDS = 'c.id,c.customer_name,c.status,c.unread_for_admin,c.last_message_at,c.created_at,a.updated_at AS assigned_at'
  async function listAssignedChats(raw: unknown = {}): Promise<StaffChatIndex> {
    const staff = await requireStaff(true), input = parse(staffChatQuerySchema, raw), offset = (input.page - 1) * input.pageSize
    try {
      const args = [staff.id, staff.email, input.status]
      const [list, count] = await Promise.all([
        database.query<Row>(`SELECT ${CHAT_FIELDS} ${CHAT_SCOPE} AND ($3='all' OR c.status=$3) ORDER BY c.last_message_at DESC,c.id LIMIT $4 OFFSET $5`, [...args, input.pageSize, offset]),
        database.query<Row>(`SELECT count(*)::int AS count ${CHAT_SCOPE} AND ($3='all' OR c.status=$3)`, args),
      ])
      const total = Number(count.rows[0].count)
      return { checkedAt: now().toISOString(), conversations: list.rows.map(row => chatProjection(row, staff)), pagination: { page: input.page, pageSize: input.pageSize, total, hasMore: offset + list.rows.length < total } }
    } catch (error) { return failure(error) }
  }
  async function getAssignedChat(rawId: unknown): Promise<StaffChatDetail> {
    const staff = await requireStaff(true), id = parse(staffChatIdSchema, rawId)
    try {
      const row = (await database.query<Row>(`SELECT ${CHAT_FIELDS} ${CHAT_SCOPE} AND c.id=$3`, [staff.id, staff.email, id])).rows[0]
      if (!row) throw new WorkRoutingError('Assigned conversation not found.', 404, 'CHAT_NOT_FOUND')
      // Repeat assignment scope in the message query so reassignment between
      // these reads cannot expose another user's newly assigned conversation.
      const messages = (await database.query<Row>(`SELECT m.id,m.sender,m.body,m.created_at FROM public.chat_messages m
        JOIN public.chat_assignments a ON a.conversation_id=m.conversation_id JOIN public.staff_members s ON s.id=a.staff_id
        WHERE m.conversation_id=$1 AND a.staff_id=$2 AND s.email=$3 AND s.role='support_team' AND s.status='active'
        ORDER BY m.created_at DESC,m.id DESC LIMIT 101`, [id, staff.id, staff.email])).rows
      return { checkedAt: now().toISOString(), conversation: chatProjection(row, staff), messages: messages.slice(0, 100).reverse().map(message => ({ id: String(message.id), sender: message.sender === 'admin' ? 'admin' : 'customer', body: String(message.body), createdAt: iso(message.created_at)! })), messageLimit: 100, hasMore: messages.length > 100 }
    } catch (error) { return failure(error) }
  }
  async function saveAssignedChat(rawId: unknown, raw: unknown): Promise<StaffChatSaveResult> {
    const staff = await requireStaff(true), id = parse(staffChatIdSchema, rawId), input = parse(staffChatActionSchema, raw)
    return transaction(async client => {
      await lockStaff(client, staff)
      const conversation = (await client.query<Row>(`SELECT c.id,c.status,c.unread_for_admin ${CHAT_SCOPE} AND c.id=$3 FOR UPDATE OF c,a`, [staff.id, staff.email, id])).rows[0]
      if (!conversation) throw new WorkRoutingError('Assigned conversation not found.', 404, 'CHAT_NOT_FOUND')
      const timestamp = now().toISOString()
      if (input.action === 'reply') {
        const bodyHash = createHash('sha256').update(input.body).digest('hex')
        const receipt = (await client.query<Row>('SELECT staff_id,conversation_id,body_hash,message_id FROM public.staff_chat_reply_receipts WHERE request_id=$1', [input.requestId])).rows[0]
        if (receipt) {
          if (receipt.staff_id !== staff.id || receipt.conversation_id !== id || receipt.body_hash !== bodyHash) throw new WorkRoutingError('This reply request ID belongs to a different message. Refresh and review the conversation.', 409, 'CHAT_REPLY_MISMATCH')
          return { saved: true, duplicate: true, messageId: String(receipt.message_id), checkedAt: timestamp }
        }
        await client.query("INSERT INTO public.chat_messages(id,conversation_id,sender,body,is_bot,created_at) VALUES($1,$2,'admin',$3,FALSE,$4)", [input.requestId, id, input.body, timestamp])
        await client.query("UPDATE public.chat_conversations SET last_message_at=$2,unread_for_customer=TRUE,unread_for_admin=FALSE,status='open' WHERE id=$1", [id, timestamp])
        await client.query('INSERT INTO public.staff_chat_reply_receipts(request_id,staff_id,conversation_id,body_hash,message_id,created_at) VALUES($1,$2,$3,$4,$1,$5)', [input.requestId, staff.id, id, bodyHash, timestamp])
        await audit(client, staffActor(staff), 'chat_replied', 'saved', 'chat', id, staff.id)
        return { saved: true, duplicate: false, messageId: input.requestId, checkedAt: timestamp }
      }
      if (input.action === 'mark_read') {
        await client.query('UPDATE public.chat_conversations SET unread_for_admin=FALSE WHERE id=$1', [id])
        await audit(client, staffActor(staff), 'chat_opened', 'read', 'chat', id, staff.id)
      } else if (conversation.status !== input.status) {
        await client.query('UPDATE public.chat_conversations SET status=$2 WHERE id=$1', [id, input.status])
        await audit(client, staffActor(staff), 'chat_status_saved', input.status, 'chat', id, staff.id)
      }
      return { saved: true, duplicate: input.action === 'set_status' && conversation.status === input.status, messageId: null, checkedAt: timestamp }
    })
  }
  return { readMyPresence, savePresence, getRoutingOverview, setRoutingSettings, runRoutingSweep, runAdminRoutingSweep, listAssignedChats, getAssignedChat, saveAssignedChat }
}

const service = createWorkRoutingService({ database: pool, staff: getStaffSession, admin: getAdminSession })
export const { readMyPresence, savePresence, getRoutingOverview, setRoutingSettings, runRoutingSweep, runAdminRoutingSweep, listAssignedChats, getAssignedChat, saveAssignedChat } = service
