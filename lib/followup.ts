import "server-only"
import { randomUUID } from "crypto"
import type { PoolClient } from "pg"
import { pool } from "@/lib/db"
import { parseStatusHistory, type StatusHistoryEntry } from "@/lib/order-status"
import { activityActorFromAdminSession, writeSavedAction, type ActivityActor } from "@/lib/record-activity"
import type { AdminSession } from "@/lib/admin-auth"
import { scheduleWorkRouting } from "@/lib/work-routing-schedule"

export const QUOTE_STATUSES = ["new", "contacted", "quoted", "won", "lost"] as const
export const ORDER_STATUSES = [
  "pending",
  "reserved_pending_fitment",
  "confirmed",
  "paid",
  "shipped",
  "delivered",
  "cancelled",
] as const

export type QuoteStatus = (typeof QUOTE_STATUSES)[number]
export type OrderStatus = (typeof ORDER_STATUSES)[number]

export interface QuoteLead {
  id: number
  fullName: string
  phone: string
  email: string
  partType: string
  make: string | null
  model: string | null
  year: string | null
  partOption: string | null
  state: string | null
  zip: string | null
  notes: string | null
  source: string | null
  pageUrl: string | null
  productName: string | null
  productUrl: string | null
  status: string
  quoteAmount: number | null
  internalNotes: string | null
  createdAt: string
  updatedAt: string
}

export interface OrderLine {
  productId: string
  name: string
  make: string
  unitPrice: number
  quantity: number
  lineTotal: number
  url: string
}

export interface CustomerOrder {
  id: string
  orderNumber: string
  status: string
  customerName: string | null
  customerEmail: string | null
  customerPhone: string | null
  shippingAddress: string | null
  customerNotes: string | null
  internalNotes: string | null
  items: OrderLine[]
  subtotal: number
  tax: number
  shippingCost: number
  totalAmount: number
  paymentGateway: string | null
  stripeSessionId: string | null
  emailVerifiedAt: string | null
  emailVerifyToken: string | null
  invoiceToken: string | null
  checkoutDetails: Record<string, unknown> | null
  customerStatusNote: string | null
  statusHistory: StatusHistoryEntry[]
  createdAt: string
  updatedAt: string
}

const toNumber = (v: unknown) => (v === null || v === undefined ? 0 : Number(v))
const toIso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v))

function mapLead(r: Record<string, unknown>): QuoteLead {
  return {
    id: Number(r.id),
    fullName: String(r.full_name),
    phone: String(r.phone),
    email: String(r.email ?? ""),
    partType: String(r.part_type),
    make: (r.make as string) ?? null,
    model: (r.model as string) ?? null,
    year: (r.year as string) ?? null,
    partOption: (r.part_option as string) ?? null,
    state: (r.state as string) ?? null,
    zip: (r.zip as string) ?? null,
    notes: (r.notes as string) ?? null,
    source: (r.source as string) ?? null,
    pageUrl: (r.page_url as string) ?? null,
    productName: (r.product_name as string) ?? null,
    productUrl: (r.product_url as string) ?? null,
    status: String(r.status),
    quoteAmount: r.quote_amount === null || r.quote_amount === undefined ? null : Number(r.quote_amount),
    internalNotes: (r.internal_notes as string) ?? null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  }
}

function mapOrder(r: Record<string, unknown>): CustomerOrder {
  return {
    id: String(r.id),
    orderNumber: String(r.ordernumber),
    status: String(r.status),
    customerName: (r.customer_name as string) ?? null,
    customerEmail: (r.customer_email as string) ?? null,
    customerPhone: (r.customer_phone as string) ?? null,
    shippingAddress: (r.shippingaddress as string) ?? null,
    customerNotes: (r.customer_notes as string) ?? null,
    internalNotes: (r.internal_notes as string) ?? null,
    items: Array.isArray(r.items) ? (r.items as OrderLine[]) : [],
    subtotal: toNumber(r.subtotal),
    tax: toNumber(r.tax),
    shippingCost: toNumber(r.shippingcost),
    totalAmount: toNumber(r.totalamount),
    paymentGateway: (r.payment_gateway as string) ?? null,
    stripeSessionId: (r.stripe_session_id as string) ?? null,
    emailVerifiedAt: r.email_verified_at ? toIso(r.email_verified_at) : null,
    emailVerifyToken: (r.email_verify_token as string) ?? null,
    invoiceToken: (r.invoice_token as string) ?? null,
    checkoutDetails: (r.checkout_details as Record<string, unknown>) ?? null,
    customerStatusNote: (r.customer_status_note as string) ?? null,
    statusHistory: parseStatusHistory(r.status_history),
    createdAt: toIso(r.createdat),
    updatedAt: toIso(r.updatedat),
  }
}

export interface NewQuoteInput {
  fullName: string
  phone: string
  email: string
  partType: string
  make: string
  model?: string
  year?: string
  partOption?: string
  state?: string
  zip?: string
  notes?: string
  source: string
  pageUrl?: string
  productName?: string
  productUrl?: string
  userId?: string
}

let leadProductColumnsReady: Promise<void> | null = null

export async function ensureLeadProductColumns(): Promise<void> {
  leadProductColumnsReady ??= pool.query(
    `ALTER TABLE public.leads
       ADD COLUMN IF NOT EXISTS product_name text,
       ADD COLUMN IF NOT EXISTS product_url text,
       ADD COLUMN IF NOT EXISTS user_id text`,
  ).then(() => undefined).catch((error) => {
    leadProductColumnsReady = null
    throw error
  })
  return leadProductColumnsReady
}

export async function createQuoteLead(input: NewQuoteInput): Promise<QuoteLead> {
  // Additive compatibility migration: never rewrites existing quote data.
  await ensureLeadProductColumns()
  const { rows } = await pool.query(
    `INSERT INTO public.leads
       (user_id, full_name, phone, email, part_type, make, model, year, part_option, state, zip, notes, source, page_url, product_name, product_url)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     RETURNING *`,
    [
      input.userId || null,
      input.fullName,
      input.phone,
      input.email,
      input.partType,
      input.make,
      input.model || null,
      input.year || null,
      input.partOption || null,
      input.state || null,
      input.zip || null,
      input.notes || null,
      input.source,
      input.pageUrl || null,
      input.productName || null,
      input.productUrl || null,
    ],
  )
  const lead = mapLead(rows[0])
  scheduleWorkRouting({ recordType: "quote", recordId: String(lead.id) })
  return lead
}

export interface NewOrderInput {
  userId?: string
  customerName: string
  customerEmail: string
  customerPhone: string
  shippingAddress: string
  customerNotes?: string
  items: OrderLine[]
  subtotal: number
  tax: number
  shippingCost: number
  totalAmount: number
  paymentGateway?: string
  status?: OrderStatus
  checkoutDetails?: Record<string, unknown>
}

function makeOrderNumber() {
  const date = new Date().toISOString().slice(2, 10).replace(/-/g, "")
  const suffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase()
  return `AUA-${date}-${suffix}`
}

let orderInvoiceColumnsReady: Promise<void> | null = null

export async function ensureOrderInvoiceColumns(): Promise<void> {
  orderInvoiceColumnsReady ??= (async () => {
    await pool.query(
      `ALTER TABLE public.orders
         ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
         ADD COLUMN IF NOT EXISTS email_verify_token text,
         ADD COLUMN IF NOT EXISTS invoice_token text,
         ADD COLUMN IF NOT EXISTS checkout_details jsonb,
         ADD COLUMN IF NOT EXISTS customer_status_note text,
         ADD COLUMN IF NOT EXISTS status_history jsonb DEFAULT '[]'::jsonb`,
    )
    await pool.query(
      `UPDATE public.orders
          SET email_verify_token = coalesce(email_verify_token, replace(gen_random_uuid()::text, '-', '')),
              invoice_token = coalesce(invoice_token, replace(gen_random_uuid()::text, '-', ''))
        WHERE email_verify_token IS NULL OR invoice_token IS NULL`,
    )
  })().catch((error) => {
    orderInvoiceColumnsReady = null
    throw error
  })
  return orderInvoiceColumnsReady
}

export async function createOrder(input: NewOrderInput): Promise<CustomerOrder> {
  await ensureOrderInvoiceColumns()
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const id = randomUUID()
    const emailVerifyToken = randomUUID().replace(/-/g, "")
    const invoiceToken = randomUUID().replace(/-/g, "")
    const { rows } = await client.query(
      `INSERT INTO public.orders
         (id, userid, ordernumber, status, totalamount, subtotal, tax, shippingcost,
          shippingaddress, items, customer_name, customer_email, customer_phone, customer_notes, payment_gateway,
          email_verify_token, invoice_token, checkout_details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16,$17,$18::jsonb)
       RETURNING *`,
      [
        id,
        input.userId || "guest",
        makeOrderNumber(),
        input.status ?? "pending",
        input.totalAmount,
        input.subtotal,
        input.tax,
        input.shippingCost,
        input.shippingAddress,
        JSON.stringify(input.items),
        input.customerName,
        input.customerEmail,
        input.customerPhone,
        input.customerNotes || null,
        input.paymentGateway || null,
        emailVerifyToken,
        invoiceToken,
        JSON.stringify(input.checkoutDetails ?? {}),
      ],
    )
    for (const line of input.items) {
      await client.query(
        `INSERT INTO public.order_items (id, orderid, productid, quantity, unitprice, linetotal)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [randomUUID(), id, line.productId, line.quantity, line.unitPrice, line.lineTotal],
      )
    }
    await client.query("COMMIT")
    const order = mapOrder(rows[0])
    scheduleWorkRouting({ recordType: "order", recordId: order.id })
    return order
  } catch (err) {
    await client.query("ROLLBACK")
    throw err
  } finally {
    client.release()
  }
}

/**
 * Records the Stripe Checkout Session id on a pending order so the
 * confirmation step can look the order back up by session id.
 */
export async function attachStripeSession(orderId: string, sessionId: string): Promise<void> {
  await pool.query(`UPDATE public.orders SET stripe_session_id = $2, updatedat = now() WHERE id = $1`, [
    orderId,
    sessionId,
  ])
}

export async function getOrderByStripeSession(sessionId: string): Promise<CustomerOrder | null> {
  const { rows } = await pool.query(`SELECT * FROM public.orders WHERE stripe_session_id = $1`, [sessionId])
  return rows[0] ? mapOrder(rows[0]) : null
}

/**
 * Marks an order paid after Stripe confirms the Checkout Session succeeded.
 * Returns null when it was already paid, so the browser confirmation, the
 * webhook and the daily reconcile can race without sending emails twice.
 */
export async function markOrderPaid(orderId: string): Promise<CustomerOrder | null> {
  await ensureOrderInvoiceColumns()
  const { rows } = await pool.query(
    `UPDATE public.orders
        SET status = 'paid',
            email_verified_at = coalesce(email_verified_at, now()),
            updatedat = now()
      WHERE id = $1 AND status <> 'paid'
      RETURNING *`,
    [orderId],
  )
  return rows[0] ? mapOrder(rows[0]) : null
}

export async function getOrderByVerifyToken(token: string): Promise<CustomerOrder | null> {
  if (!token) return null
  await ensureOrderInvoiceColumns()
  const { rows } = await pool.query(`SELECT * FROM public.orders WHERE email_verify_token = $1 LIMIT 1`, [token])
  return rows[0] ? mapOrder(rows[0]) : null
}

export async function verifyOrderEmail(token: string): Promise<{ order: CustomerOrder; newlyVerified: boolean } | null> {
  if (!token) return null
  await ensureOrderInvoiceColumns()
  const { rows: verified } = await pool.query(
    `UPDATE public.orders
        SET email_verified_at = now(), updatedat = now()
      WHERE email_verify_token = $1 AND email_verified_at IS NULL
      RETURNING *`,
    [token],
  )
  if (verified[0]) return { order: mapOrder(verified[0]), newlyVerified: true }
  const existing = await getOrderByVerifyToken(token)
  return existing ? { order: existing, newlyVerified: false } : null
}

export async function getOrderByInvoiceToken(orderNumber: string, token: string): Promise<CustomerOrder | null> {
  if (!orderNumber || !token) return null
  await ensureOrderInvoiceColumns()
  const { rows } = await pool.query(
    `SELECT * FROM public.orders WHERE ordernumber = $1 AND invoice_token = $2 LIMIT 1`,
    [orderNumber, token],
  )
  return rows[0] ? mapOrder(rows[0]) : null
}

/** Card orders still pending after their Stripe session was created, for the daily reconcile. */
export async function listUnconfirmedStripeSessions(olderThanMinutes: number, withinDays: number): Promise<string[]> {
  const { rows } = await pool.query(
    `SELECT stripe_session_id FROM public.orders
      WHERE status = 'pending' AND stripe_session_id IS NOT NULL
        AND createdat < now() - make_interval(mins => $1)
        AND createdat > now() - make_interval(days => $2)
      ORDER BY createdat`,
    [olderThanMinutes, withinDays],
  )
  return rows.map((r) => String(r.stripe_session_id))
}

export async function listQuoteLeads(status?: string, search?: string, limit = 300): Promise<QuoteLead[]> {
  const { rows } = await pool.query(
    `SELECT * FROM public.leads
     WHERE ($1::text IS NULL OR status = $1)
       AND ($2::text IS NULL OR full_name ILIKE $2 OR phone ILIKE $2 OR email ILIKE $2
            OR make ILIKE $2 OR model ILIKE $2 OR year ILIKE $2 OR part_type ILIKE $2
            OR part_option ILIKE $2 OR source ILIKE $2 OR product_name ILIKE $2
            OR product_url ILIKE $2 OR page_url ILIKE $2)
     ORDER BY created_at DESC
     LIMIT $3`,
    [status || null, search ? `%${search}%` : null, limit],
  )
  return rows.map(mapLead)
}

export async function listOrders(status?: string, search?: string, limit = 300): Promise<CustomerOrder[]> {
  await ensureOrderInvoiceColumns()
  const { rows } = await pool.query(
    `SELECT * FROM public.orders
     WHERE ($1::text IS NULL OR status = $1)
       AND ($2::text IS NULL OR ordernumber ILIKE $2 OR customer_name ILIKE $2
            OR customer_phone ILIKE $2 OR customer_email ILIKE $2 OR items::text ILIKE $2)
     ORDER BY createdat DESC
     LIMIT $3`,
    [status || null, search ? `%${search}%` : null, limit],
  )
  return rows.map(mapOrder)
}

export async function getOrderById(id: string): Promise<CustomerOrder | null> {
  const { rows } = await pool.query(`SELECT * FROM public.orders WHERE id = $1`, [id])
  return rows[0] ? mapOrder(rows[0]) : null
}

export async function getQuoteLeadById(id: number): Promise<QuoteLead | null> {
  const { rows } = await pool.query(`SELECT * FROM public.leads WHERE id = $1`, [id])
  return rows[0] ? mapLead(rows[0]) : null
}

export async function countByStatus(table: "leads" | "orders"): Promise<Record<string, number>> {
  const sql =
    table === "leads"
      ? `SELECT status, count(*)::int AS n FROM public.leads GROUP BY status`
      : `SELECT status, count(*)::int AS n FROM public.orders GROUP BY status`
  const { rows } = await pool.query(sql)
  return Object.fromEntries(rows.map((r) => [r.status, r.n]))
}

export class FollowupSaveError extends Error {
  constructor(message: string, readonly status = 503, readonly code = "FOLLOWUP_SAVE_FAILED") {
    super(message)
    this.name = "FollowupSaveError"
  }
}

/** Callers pass the verified server session, never browser-supplied actor fields. */
type FollowupAdminSession = Pick<AdminSession, 'email'> & Partial<AdminSession>
function followupAdminActor(session: FollowupAdminSession): ActivityActor {
  const email = typeof session?.email === "string" ? session.email.trim().toLowerCase() : ""
  if (!email || email.length > 320 || /[\u0000-\u001f]/.test(email)) throw new FollowupSaveError("Administrator sign-in is required.", 401, "UNAUTHORIZED")
  const actor = activityActorFromAdminSession(session)
  if (!actor) throw new FollowupSaveError("Administrator sign-in is required.", 401, "UNAUTHORIZED")
  return actor
}

async function auditedFollowupSave<T>(save: (client: PoolClient) => Promise<T>): Promise<T> {
  let client: PoolClient | undefined
  let commitStarted = false
  let failed = true
  try {
    client = await pool.connect()
    await client.query("BEGIN")
    const result = await save(client)
    commitStarted = true
    await client.query("COMMIT")
    failed = false
    return result
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => undefined)
    if (commitStarted) throw new FollowupSaveError("The saved result could not be confirmed. Refresh the record and activity history before trying again.", 503, "FOLLOWUP_SAVE_UNCERTAIN")
    if (error instanceof FollowupSaveError) throw error
    const missingSchema = error && typeof error === "object" && "code" in error && ["42P01", "42703"].includes(String(error.code))
    if (missingSchema) throw new FollowupSaveError("Follow-up storage is not ready. Apply the reviewed record-activity migration and ensure the existing order/lead schema is current. No follow-up change was saved.", 503, "FOLLOWUP_SCHEMA_UNAVAILABLE")
    throw new FollowupSaveError("The follow-up change could not be saved. No follow-up change was committed. Refresh the record before trying again.")
  } finally {
    // Discard failed connections so an uncertain transaction is never reused.
    client?.release(failed)
  }
}

export async function updateQuoteLead(
  id: number,
  patch: { status: QuoteStatus; internalNotes?: string; quoteAmount?: number | null },
  session: FollowupAdminSession,
) {
  const actor = followupAdminActor(session)
  if (!Number.isSafeInteger(id) || id < 1 || !QUOTE_STATUSES.includes(patch.status)) throw new FollowupSaveError("Invalid quote request or status.", 400, "INVALID_FOLLOWUP")
  if ((patch.internalNotes !== undefined && (typeof patch.internalNotes !== "string" || patch.internalNotes.length > 5000)) ||
    (patch.quoteAmount !== undefined && patch.quoteAmount !== null && (!Number.isFinite(patch.quoteAmount) || patch.quoteAmount < 0 || patch.quoteAmount > 99999999))) {
    throw new FollowupSaveError("Invalid quote amount or notes.", 400, "INVALID_FOLLOWUP")
  }
  return auditedFollowupSave(async client => {
    const { rows } = await client.query("SELECT status, internal_notes, quote_amount FROM public.leads WHERE id=$1 FOR UPDATE", [id])
    const previous = rows[0]
    if (!previous) throw new FollowupSaveError("The quote request no longer exists. No follow-up change was saved.", 404, "FOLLOWUP_NOT_FOUND")
    const internalNotes = patch.internalNotes === undefined ? previous.internal_notes : patch.internalNotes || null
    const quoteAmount = patch.quoteAmount === undefined ? previous.quote_amount : patch.quoteAmount
    const updated = await client.query(
      `UPDATE public.leads SET status = $2, internal_notes = $3, quote_amount = $4, updated_at = now() WHERE id = $1 RETURNING id`,
      [id, patch.status, internalNotes, quoteAmount],
    )
    if (!updated.rows[0]) throw new FollowupSaveError("The quote request could not be saved. Refresh the record before trying again.", 409, "FOLLOWUP_NOT_SAVED")
    await writeSavedAction(client, actor, "quote", String(id), patch.status)
    return { previousStatus: String(previous.status), status: patch.status, statusChanged: previous.status !== patch.status }
  })
}

export async function updateOrder(
  id: string,
  patch: { status: OrderStatus; internalNotes?: string; customerNote?: string },
  session: FollowupAdminSession,
) {
  const actor = followupAdminActor(session)
  if (!/^[\w-]{1,64}$/.test(id) || !ORDER_STATUSES.includes(patch.status)) throw new FollowupSaveError("Invalid order or status.", 400, "INVALID_FOLLOWUP")
  if ((patch.internalNotes !== undefined && (typeof patch.internalNotes !== "string" || patch.internalNotes.length > 5000)) || (patch.customerNote !== undefined && typeof patch.customerNote !== "string")) throw new FollowupSaveError("Invalid order notes.", 400, "INVALID_FOLLOWUP")
  const customerNote = patch.customerNote?.trim().slice(0, 1000) || null
  // The existing order schema must be migrated before this mutation. Runtime
  // DDL and broad token backfills must not run outside the audited transaction.
  return auditedFollowupSave(async client => {
    const { rows } = await client.query("SELECT status, internal_notes, customer_status_note FROM public.orders WHERE id=$1 FOR UPDATE", [id])
    const previous = rows[0]
    if (!previous) throw new FollowupSaveError("The order no longer exists. No follow-up change was saved.", 404, "FOLLOWUP_NOT_FOUND")
    const previousStatus = String(previous.status)
    const previousNote = previous.customer_status_note ? String(previous.customer_status_note) : null
    const recordHistory = previousStatus !== patch.status || (customerNote !== null && customerNote !== previousNote)
    const internalNotes = patch.internalNotes === undefined ? previous.internal_notes : patch.internalNotes || null
    const historyEntry = JSON.stringify({ status: patch.status, note: customerNote, at: new Date().toISOString() })
    const updated = recordHistory
      ? await client.query(
        `UPDATE public.orders
            SET status = $2,
                internal_notes = $3,
                customer_status_note = coalesce($4, customer_status_note),
                status_history = coalesce(status_history, '[]'::jsonb) || jsonb_build_array($5::jsonb),
                updatedat = now()
          WHERE id = $1 RETURNING id`,
        [id, patch.status, internalNotes, customerNote, historyEntry],
      )
      : await client.query(
        `UPDATE public.orders SET status = $2, internal_notes = $3, updatedat = now() WHERE id = $1 RETURNING id`,
        [id, patch.status, internalNotes],
      )
    if (!updated.rows[0]) throw new FollowupSaveError("The order could not be saved. Refresh the record before trying again.", 409, "FOLLOWUP_NOT_SAVED")
    await writeSavedAction(client, actor, "order", id, patch.status)
    return { previousStatus, status: patch.status, statusChanged: previousStatus !== patch.status, historyRecorded: recordHistory }
  })
}

/** Admin-only callers must authenticate before invoking this lookup. */
export async function getOrderByNumber(orderNumber: string): Promise<CustomerOrder | null> {
  await ensureOrderInvoiceColumns()
  const { rows } = await pool.query("SELECT * FROM public.orders WHERE ordernumber = $1 LIMIT 1", [orderNumber])
  return rows[0] ? mapOrder(rows[0]) : null
}
