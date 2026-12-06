import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession, type AdminSession } from '@/lib/admin-auth'
import { getStaffSession, type StaffSession } from '@/lib/staff-auth'
import { activityActorFromAdminSession } from '@/lib/record-activity'
import { emailFromAddress, type MailResult } from '@/lib/mailer'
import { sendShipmentEmail, type ShipmentEmailSnapshot } from '@/lib/fulfillment-mail'
import { shipmentInputSchema, SHIPMENT_STATUS_LABELS, shipmentTrackingUrl, type FulfillmentOrder, type Shipment, type ShipmentEmailStatus } from '@/lib/fulfillment-policy'

type Row = Record<string, unknown>
type Actor = { id: string; email: string; name: string; role: string; allAccess: boolean; source: 'owner' | 'staff' }
type Configuration = { ready: boolean; sender: string | null; origin: string; cronConfigured: boolean }
type Dependencies = {
  database: Pick<Pool, 'query' | 'connect'>; admin: () => Promise<AdminSession | null>; staff: () => Promise<StaffSession | null>;
  now?: () => Date; mailConfiguration?: () => Configuration;
  send?: (snapshot: ShipmentEmailSnapshot, key: string) => Promise<MailResult>
}
export class FulfillmentError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_SHIPMENT') { super(message); this.name = 'FulfillmentError' }
}
const iso = (value: unknown) => value instanceof Date ? value.toISOString() : String(value ?? '')
const validEmail = (value: unknown): value is string => typeof value === 'string' && value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)
const literalSearch = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
function configuration(): Configuration {
  const from = emailFromAddress(), address = from.match(/<([^<>]+)>$/)?.[1] || from
  let origin = ''
  try { const url = new URL(process.env.AUAPW_PUBLIC_URL || process.env.BETTER_AUTH_URL || 'https://www.allusedautopartswarehouse.com'); if (url.protocol === 'https:' && !url.username && !url.password) origin = url.origin } catch {}
  const sender = validEmail(address) && !/[\r\n\u0000]/.test(from) && !/@resend\.dev$/i.test(address) ? from : null
  return { ready: Boolean(process.env.RESEND_API_KEY && sender && origin && process.env.CRON_SECRET), sender, origin, cronConfigured: Boolean(process.env.CRON_SECRET) }
}
function shipment(row: Row): Shipment {
  return { eventId: String(row.shipment_id ?? row.id), carrier: String(row.carrier), trackingNumber: String(row.tracking_number), shipmentStatus: row.shipment_status as Shipment['shipmentStatus'], customerNote: String(row.customer_note ?? ''), recordedAt: iso(row.created_at), evidence: 'manual_staff_entry' }
}
function failure(error: unknown): never {
  if (error instanceof FulfillmentError) throw error
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (['42P01', '42703'].includes(code)) throw new FulfillmentError('Shipment storage is not ready. Ask an administrator to apply the reviewed fulfillment and record-activity migrations.', 503, 'SHIPMENT_STORAGE_UNAVAILABLE')
  throw new FulfillmentError('The shipment result could not be confirmed. Refresh the order before retrying.', 503, 'SHIPMENT_UNAVAILABLE')
}

export function createFulfillmentService(deps: Dependencies) {
  const database = deps.database, now = deps.now || (() => new Date()), mailConfig = deps.mailConfiguration || configuration
  async function actor(requireAdmin = false): Promise<Actor> {
    const admin = await deps.admin()
    if (admin) {
      const identity = activityActorFromAdminSession(admin)
      if (!identity) throw new FulfillmentError('Your individual administrator identity could not be verified.', 401)
      return { ...identity, email: admin.email, allAccess: true, source: admin.source === 'staff' ? 'staff' : 'owner' }
    }
    const staff = await deps.staff()
    if (!staff) throw new FulfillmentError('Sign in to manage shipment updates.', 401, 'UNAUTHORIZED')
    if (requireAdmin || !['sales_agent', 'support_team'].includes(staff.role)) throw new FulfillmentError('This account cannot manage these shipment records.', 403, 'FORBIDDEN')
    return { id: staff.id, email: staff.email, name: staff.name, role: staff.role, allAccess: false, source: 'staff' }
  }
  function scope(person: Actor) {
    return person.allAccess ? { clause: 'TRUE', params: [] } : {
      clause: `EXISTS (SELECT 1 FROM public.followup_assignments a JOIN public.staff_members s ON s.id=a.staff_id
        WHERE a.record_type='order' AND a.record_id=o.id::text AND a.staff_id=$2 AND s.role=$3 AND s.email=$4 AND s.status='active')`,
      params: [person.id, person.role, person.email],
    }
  }
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient | undefined, commitStarted = false, failed = true
    try {
      client = await database.connect(); await client.query('BEGIN')
      const result = await work(client)
      commitStarted = true; await client.query('COMMIT'); failed = false; return result
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined)
      if (commitStarted) throw new FulfillmentError('The commit acknowledgment was lost. Refresh the shipment timeline before retrying the same saved request.', 503, 'SHIPMENT_SAVE_UNCERTAIN')
      return failure(error)
    } finally { client?.release(failed) }
  }
  async function lockActor(client: PoolClient, person: Actor) {
    if (person.source === 'owner') return
    const { rows } = await client.query(`SELECT s.email,s.role,s.status,coalesce(to_jsonb(s)->>'access_level','limited') AS access_level FROM public.staff_members s WHERE s.id=$1 FOR SHARE`, [person.id])
    const member = rows[0]
    if (!member || member.status !== 'active' || member.email !== person.email || member.role !== person.role || (person.allAccess && member.access_level !== 'all')) throw new FulfillmentError('Your staff access changed. Sign in again.', 401, 'ACCESS_CHANGED')
  }
  async function readOrder(orderId: string) {
    const person = await actor(), allowed = scope(person)
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(orderId)) throw new FulfillmentError('Choose a valid order.')
    try {
      const { rows } = await database.query(`SELECT o.id,o.ordernumber,o.status FROM public.orders o WHERE o.id::text=$1 AND ${allowed.clause}`, [orderId, ...allowed.params])
      if (!rows[0]) throw new FulfillmentError('This order is not available to your account.', 404)
      const history = await database.query('SELECT id,carrier,tracking_number,shipment_status,customer_note,created_at FROM public.shipment_events WHERE order_id=$1 ORDER BY sequence DESC LIMIT 20', [orderId])
      return { orderId, orderNumber: String(rows[0].ordernumber), orderStatus: String(rows[0].status), current: history.rows[0] ? shipment(history.rows[0]) : null, history: history.rows.map(shipment), limit: 20 }
    } catch (error) { return failure(error) }
  }
  async function listOrders(search = '', requestedPage = 1) {
    const person = await actor(), allowed = scope(person)
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 10000) : 1
    const params: unknown[] = [search.trim() ? literalSearch(search.trim().slice(0, 100)) : null, ...allowed.params]
    const limit = params.push(26), offset = params.push((page - 1) * 25)
    try {
      const { rows } = await database.query(`SELECT o.id,o.ordernumber,o.status,o.customer_name,e.id AS shipment_id,e.carrier,e.tracking_number,e.shipment_status,e.customer_note,e.created_at
        FROM public.orders o LEFT JOIN public.order_shipments current_shipment ON current_shipment.order_id=o.id::text LEFT JOIN public.shipment_events e ON e.id=current_shipment.event_id
        WHERE ($1::text IS NULL OR o.ordernumber ILIKE $1 OR o.customer_name ILIKE $1) AND ${allowed.clause}
        ORDER BY o.updatedat DESC NULLS LAST,o.id LIMIT $${limit} OFFSET $${offset}`, params)
      const orders: FulfillmentOrder[] = rows.slice(0, 25).map(row => ({ id: String(row.id), orderNumber: String(row.ordernumber), orderStatus: String(row.status), customerName: row.customer_name || null, shipment: row.shipment_id ? shipment(row) : null }))
      return { orders, page, hasMore: rows.length > 25, pageSize: 25, scope: person.allAccess ? 'all_orders' : 'assigned_orders' }
    } catch (error) { return failure(error) }
  }
  async function saveShipment(raw: unknown) {
    const person = await actor(), parsed = shipmentInputSchema.safeParse(raw)
    if (!parsed.success) throw new FulfillmentError('Enter the carrier, tracking number, recorded shipment status and latest saved version.')
    const input = parsed.data, payloadHash = hash(input), allowed = scope(person)
    return transaction(async client => {
      await lockActor(client, person)
      const { rows } = await client.query(`SELECT o.id,o.ordernumber,o.status,o.userid,o.customer_name,o.customer_email,o.invoice_token
        FROM public.orders o WHERE o.id::text=$1 AND ${allowed.clause} FOR UPDATE OF o`, [input.orderId, ...allowed.params])
      const order = rows[0]
      if (!order) throw new FulfillmentError('This order is not available to your account.', 404)
      const previous = await client.query('SELECT id,order_id,actor_id,payload_hash,carrier,tracking_number,shipment_status,customer_note,created_at FROM public.shipment_events WHERE id=$1', [input.eventId])
      if (previous.rows[0]) {
        const saved = previous.rows[0]
        if (saved.order_id !== input.orderId || saved.actor_id !== person.id || saved.payload_hash !== payloadHash) throw new FulfillmentError('This request ID was already used for a different shipment action.', 409, 'REQUEST_CONFLICT')
        return { saved: true, duplicate: true, unchanged: false, shipment: shipment(saved) }
      }
      if (order.status === 'cancelled') throw new FulfillmentError('This order is cancelled. Review it before adding shipment updates.', 409)
      const current = (await client.query('SELECT e.id,e.carrier,e.tracking_number,e.shipment_status,e.customer_note,e.created_at FROM public.order_shipments s JOIN public.shipment_events e ON e.id=s.event_id WHERE s.order_id=$1', [input.orderId])).rows[0]
      if ((current?.id ?? null) !== input.expectedEventId) throw new FulfillmentError('The shipment changed after you opened it. Refresh and review the latest update.', 409, 'SHIPMENT_STALE')
      if (current && current.carrier === input.carrier && current.tracking_number === input.trackingNumber && current.shipment_status === input.shipmentStatus && current.customer_note === input.customerNote) return { saved: true, duplicate: false, unchanged: true, shipment: shipment(current) }
      const at = now().toISOString()
      const event = (await client.query(`INSERT INTO public.shipment_events(id,order_id,actor_id,actor_name,actor_role,payload_hash,carrier,tracking_number,shipment_status,customer_note,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,carrier,tracking_number,shipment_status,customer_note,created_at`, [input.eventId, input.orderId, person.id, person.name, person.role, payloadHash, input.carrier, input.trackingNumber, input.shipmentStatus, input.customerNote, at])).rows[0]
      await client.query('INSERT INTO public.order_shipments(order_id,event_id,updated_at) VALUES($1,$2,$3) ON CONFLICT(order_id) DO UPDATE SET event_id=EXCLUDED.event_id,updated_at=EXCLUDED.updated_at', [input.orderId, input.eventId, at])
      await client.query(`INSERT INTO public.record_activity(id,actor_id,actor_name,actor_role,record_type,record_id,action,outcome,source_status,note)
        VALUES($1,$2,$3,$4,'order',$5,'tracking_saved',$6,$7,'Manual shipment update saved with its notification job in the same transaction. No carrier scan or payment status was inferred.')`, [input.eventId, person.id, person.name, person.role, input.orderId, input.shipmentStatus, order.status])
      const settings = (await client.query('SELECT automatic_email FROM public.fulfillment_settings WHERE id=1 FOR SHARE')).rows[0]
      if (!settings) throw new FulfillmentError('Fulfillment settings have not been initialized.', 503)
      const config = mailConfig(), recipient = String(order.customer_email ?? '').trim()
      const orderUrl = order.userid && order.userid !== 'guest' ? `${config.origin}/customer/dashboard` : typeof order.invoice_token === 'string' && order.invoice_token ? `${config.origin}/invoice/${encodeURIComponent(order.ordernumber)}?t=${encodeURIComponent(order.invoice_token)}` : null
      const snapshot: ShipmentEmailSnapshot = { version: 1, recipient, from: config.sender || '', customerName: String(order.customer_name || ''), orderNumber: String(order.ordernumber), carrier: input.carrier, trackingNumber: input.trackingNumber, statusLabel: SHIPMENT_STATUS_LABELS[input.shipmentStatus], customerNote: input.customerNote, recordedAt: at, orderUrl, trackingUrl: shipmentTrackingUrl(input.carrier, input.trackingNumber) }
      const emailStatus: ShipmentEmailStatus = !validEmail(recipient) ? 'failed' : settings.automatic_email ? (config.ready ? 'queued' : 'failed') : 'held'
      const code = !validEmail(recipient) ? 'recipient_missing' : emailStatus === 'failed' ? 'configuration_required' : emailStatus === 'held' ? 'automatic_mode_off' : null
      await client.query("UPDATE public.shipment_email_outbox SET status='cancelled',last_code='superseded',updated_at=$2 WHERE order_id=$1 AND status IN ('held','queued','retry_pending')", [input.orderId, at])
      await client.query('INSERT INTO public.shipment_email_outbox(id,event_id,order_id,snapshot,status,last_code,created_at,updated_at,available_at) VALUES($1,$2,$3,$4,$5,$6,$7,$7,$7)', [randomUUID(), input.eventId, input.orderId, JSON.stringify(snapshot), emailStatus, code, at])
      return { saved: true, duplicate: false, unchanged: false, shipment: shipment(event), emailStatus }
    })
  }
  async function adminOverview() {
    await actor(true)
    try {
      const [settings, totals, jobs] = await Promise.all([
        database.query('SELECT automatic_email,updated_at FROM public.fulfillment_settings WHERE id=1'),
        database.query('SELECT status,count(*)::int AS count FROM public.shipment_email_outbox GROUP BY status'),
        database.query('SELECT j.id,j.event_id,j.order_id,o.ordernumber,j.status,j.attempts,j.provider_id,j.last_code,j.created_at,j.updated_at FROM public.shipment_email_outbox j JOIN public.orders o ON o.id::text=j.order_id ORDER BY j.created_at DESC,j.id DESC LIMIT 50'),
      ])
      if (!settings.rows[0]) throw new FulfillmentError('Fulfillment settings are not initialized.', 503)
      return { automaticEmail: settings.rows[0].automatic_email === true, configuration: mailConfig(), totals: totals.rows, jobs: jobs.rows, jobLimit: 50, note: 'Accepted means the email provider acknowledged the message; it does not prove inbox delivery. Unknown sends require review and are not automatically repeated. Held updates are not released when Auto mode is enabled.' }
    } catch (error) { return failure(error) }
  }
  async function setAutomaticEmail(enabled: boolean) {
    const person = await actor(true)
    if (typeof enabled !== 'boolean') throw new FulfillmentError('Choose whether automatic shipment email is enabled.')
    if (enabled && !mailConfig().ready) throw new FulfillmentError('Configure the Resend sending key, a custom sender, public HTTPS URL and CRON_SECRET before enabling shipment email.', 503, 'EMAIL_CONFIGURATION_REQUIRED')
    return transaction(async client => {
      await lockActor(client, person)
      const current = (await client.query('SELECT automatic_email FROM public.fulfillment_settings WHERE id=1 FOR UPDATE')).rows[0]
      if (!current) throw new FulfillmentError('Fulfillment settings are not initialized.', 503)
      if (current.automatic_email !== enabled) {
        await client.query('UPDATE public.fulfillment_settings SET automatic_email=$1,updated_at=$2 WHERE id=1', [enabled, now().toISOString()])
        await client.query('INSERT INTO public.fulfillment_settings_events(id,actor_id,actor_name,actor_role,automatic_email) VALUES($1,$2,$3,$4,$5)', [randomUUID(), person.id, person.name, person.role, enabled])
      }
      return { automaticEmail: enabled }
    })
  }
  /** Internal worker: exposed only by an authenticated save's after() callback
   * and the CRON_SECRET-protected route. It never generates message content. */
  async function processOutbox(maxJobs = 10, eventId?: string) {
    const limit = Number.isSafeInteger(maxJobs) ? Math.max(1, Math.min(10, maxJobs)) : 10
    const results: Array<{ id: string; status: ShipmentEmailStatus }> = []
    await database.query("UPDATE public.shipment_email_outbox SET status='needs_review',last_code='lease_expired_result_unknown',updated_at=$1 WHERE status='sending' AND lease_until<$1", [now().toISOString()])
    for (let index = 0; index < limit; index++) {
      const claimed = await transaction(async client => {
        const settings = (await client.query('SELECT automatic_email FROM public.fulfillment_settings WHERE id=1 FOR SHARE')).rows[0]
        if (settings?.automatic_email !== true) return null
        const at = now(), timestamp = at.toISOString()
        const job = (await client.query("SELECT * FROM public.shipment_email_outbox WHERE status IN ('queued','retry_pending') AND available_at<=$1 AND ($2::text IS NULL OR event_id::text=$2) ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED", [timestamp, eventId || null])).rows[0]
        if (!job) return null
        const snapshot = (typeof job.snapshot === 'string' ? JSON.parse(job.snapshot) : job.snapshot) as ShipmentEmailSnapshot
        const order = (await client.query('SELECT o.customer_email,o.status,s.event_id FROM public.orders o JOIN public.order_shipments s ON s.order_id=o.id::text WHERE o.id::text=$1', [job.order_id])).rows[0]
        if (!order || order.event_id !== job.event_id || order.status === 'cancelled' || String(order.customer_email ?? '').trim() !== snapshot.recipient) {
          await client.query("UPDATE public.shipment_email_outbox SET status='cancelled',last_code='order_or_recipient_changed',updated_at=$2 WHERE id=$1", [job.id, timestamp])
          return { skip: true as const, id: String(job.id) }
        }
        // Retry only definitive non-delivery results. Unknown outcomes never
        // re-enter this queue, including after the provider's 24-hour key window.
        if (Number(job.attempts) >= 3) {
          await client.query("UPDATE public.shipment_email_outbox SET status='failed',last_code='retry_limit',updated_at=$2 WHERE id=$1", [job.id, timestamp])
          return { skip: true as const, id: String(job.id) }
        }
        const claimId = randomUUID(), attempts = Number(job.attempts) + 1
        await client.query("UPDATE public.shipment_email_outbox SET status='sending',attempts=$2,claim_id=$3,lease_until=$4,first_attempt_at=coalesce(first_attempt_at,$5),updated_at=$5 WHERE id=$1", [job.id, attempts, claimId, new Date(at.getTime() + 5 * 60 * 1000).toISOString(), timestamp])
        return { skip: false as const, id: String(job.id), claimId, attempts, snapshot, eventId: String(job.event_id) }
      })
      if (!claimed) break
      if (claimed.skip) continue
      let result: MailResult
      try { result = await (deps.send || sendShipmentEmail)(claimed.snapshot, `shipment-update/${claimed.eventId}`) } catch { result = { ok: false, deliveryState: 'unknown' } }
      const status: ShipmentEmailStatus = result.ok ? 'accepted' : !result.deliveryState || result.deliveryState === 'unknown' ? 'needs_review' : result.retryable && claimed.attempts < 3 ? 'retry_pending' : 'failed'
      const at = now(), next = new Date(at.getTime() + 60_000 * (2 ** claimed.attempts)).toISOString()
      await database.query('UPDATE public.shipment_email_outbox SET status=$3,provider_id=$4,last_code=$5,available_at=$6,lease_until=NULL,updated_at=$7 WHERE id=$1 AND claim_id=$2', [claimed.id, claimed.claimId, status, result.ok ? result.providerId || null : null, result.ok ? 'provider_accepted' : status === 'needs_review' ? 'provider_result_unknown' : result.deliveryState === 'not_attempted' ? 'not_attempted' : 'provider_rejected', next, at.toISOString()])
      results.push({ id: claimed.id, status })
    }
    return { checkedAt: now().toISOString(), processed: results.length, results, maxJobs: limit }
  }
  return { readOrder, listOrders, saveShipment, adminOverview, setAutomaticEmail, processOutbox }
}

const service = createFulfillmentService({ database: pool, admin: getAdminSession, staff: getStaffSession })
export const { readOrder: getFulfillmentOrder, listOrders: listFulfillmentOrders, saveShipment, adminOverview: getFulfillmentOverview, setAutomaticEmail, processOutbox: processShipmentOutbox } = service

/** The customer identity comes from Better Auth; supplied email is never used. */
export async function getCustomerShipmentHistory(userId: string, orderIds: string[]) {
  if (!userId || userId === 'guest' || !orderIds.length) return new Map<string, Shipment[]>()
  const { rows } = await pool.query(`WITH ranked AS (
    SELECT e.id,e.order_id,e.carrier,e.tracking_number,e.shipment_status,e.customer_note,e.created_at,e.sequence,
      row_number() OVER(PARTITION BY e.order_id ORDER BY e.sequence DESC) AS position
    FROM public.shipment_events e JOIN public.orders o ON o.id::text=e.order_id
    WHERE o.userid=$1 AND o.userid<>'guest' AND o.id::text=ANY($2::text[])
  ) SELECT id,order_id,carrier,tracking_number,shipment_status,customer_note,created_at FROM ranked WHERE position<=20 ORDER BY sequence DESC`, [userId, orderIds.slice(0, 100)])
  const grouped = new Map<string, Shipment[]>()
  for (const row of rows) { const id = String(row.order_id); grouped.set(id, [...(grouped.get(id) || []), shipment(row)]) }
  return grouped
}

/** Call only after the existing private invoice token/admin/assignment guard. */
export async function getAuthorizedInvoiceShipmentHistory(orderId: string): Promise<Shipment[]> {
  const { rows } = await pool.query('SELECT id,carrier,tracking_number,shipment_status,customer_note,created_at FROM public.shipment_events WHERE order_id=$1 ORDER BY sequence DESC LIMIT 20', [orderId])
  return rows.map(shipment)
}
