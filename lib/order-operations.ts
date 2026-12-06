import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession, type AdminSession } from '@/lib/admin-auth'
import { getStaffSession, type StaffSession } from '@/lib/staff-auth'
import { requirePortalEmployee, verifyPortalEmployee, PortalAccessError, type PortalEmployee } from '@/lib/portal-employee'
import {
  operationsAmount, operationsCents, operationsMutationSchema, operationsOrderIdSchema, operationsQuerySchema,
  type OperationsAction, type OperationsActor, type OperationsCase, type OperationsCaseType, type OperationsEntryCategory,
  type OperationsFinancials, type OperationsLedgerEntry, type OperationsOrder,
  type OperationsPermissions, type OperationsPurchaseOrder, type OperationsQuery, type OperationsReceipt, type OperationsReport,
  type OperationsStaffOption, type OperationsSupplier, type OrderOperationsDetail, type OrderOperationsIndex,
} from '@/lib/order-operations-policy'

type Row = Record<string, unknown>
type Query = Pick<PoolClient, 'query'>
type Dependencies = { database: Pick<Pool, 'query' | 'connect'>; admin: () => Promise<AdminSession | null>; staff: () => Promise<StaffSession | null>; now?: () => Date }
export class OrderOperationsError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_OPERATIONS_REQUEST') { super(message); this.name = 'OrderOperationsError' }
}
const text = (value: unknown) => typeof value === 'string' ? value : value == null ? '' : String(value)
const nullable = (value: unknown) => value == null || value === '' ? null : String(value)
const iso = (value: unknown) => value instanceof Date ? value.toISOString() : String(value ?? '')
const date = (value: unknown) => value == null ? null : iso(value).slice(0, 10)
const cents = (value: unknown) => BigInt(String(value ?? '0'))
const literalSearch = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`
const financeKinds = ['customer_refund', 'supplier_recovery', 'dispute', 'store_credit']
const errorCode = (error: unknown) => error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
function json(value: unknown): unknown { if (typeof value === 'string') { try { return JSON.parse(value) } catch { return null } } return value }
function object(value: unknown): Row { const parsed = json(value); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Row : {} }
function fail(error: unknown): never {
  if (error instanceof OrderOperationsError || error instanceof PortalAccessError) throw error
  const code = errorCode(error)
  if (['42P01', '42703'].includes(code)) throw new OrderOperationsError('Order operations storage is not ready. Apply the reviewed order operations migration.', 503, 'OPERATIONS_STORAGE_UNAVAILABLE')
  if (code === '23505') throw new OrderOperationsError('This evidence reference or correction has already been recorded. Reload the order before recording another entry.', 409, 'OPERATIONS_DUPLICATE')
  if (['40001', '40P01'].includes(code)) throw new OrderOperationsError('This record changed during the save. Reload and review its latest version.', 409, 'OPERATIONS_STALE')
  throw new OrderOperationsError('Order operations could not be verified. Refresh after the connection is restored.', 503, 'OPERATIONS_UNAVAILABLE')
}
function requireVersion(actual: unknown, expected: number) {
  if (Number(actual ?? 0) !== expected) throw new OrderOperationsError('This record changed after you opened it. Reload and review its current version.', 409, 'OPERATIONS_STALE')
}
const forbid = () => { throw new OrderOperationsError('Your current assignment does not permit this action.', 403, 'FORBIDDEN') }
const notFound = () => { throw new OrderOperationsError('This record is not available in your assigned workspace.', 404, 'OPERATIONS_NOT_FOUND') }

/** All ownership predicates are applied in SQL before sorting, pagination or aggregates. */
const ORDER_SCOPE = `($1::boolean OR
  ($3='sales_agent' AND (p.sales_owner_id=$2 OR EXISTS(SELECT 1 FROM public.followup_assignments fa WHERE fa.record_type='order' AND fa.record_id=o.id::text AND fa.staff_id=$2) OR EXISTS(SELECT 1 FROM public.order_ops_cases sc WHERE sc.order_id=o.id AND sc.assigned_staff_id=$2 AND sc.kind='support'))) OR
  ($3='support_team' AND (p.handler_id=$2 OR EXISTS(SELECT 1 FROM public.followup_assignments fa WHERE fa.record_type='order' AND fa.record_id=o.id::text AND fa.staff_id=$2) OR EXISTS(SELECT 1 FROM public.order_ops_cases sc WHERE sc.order_id=o.id AND sc.assigned_staff_id=$2 AND sc.kind IN ('support','customer_refund','dispute')))) OR
  ($3='buying_team' AND (p.buyer_id=$2 OR EXISTS(SELECT 1 FROM public.order_ops_purchase_orders bp WHERE bp.order_id=o.id AND bp.buyer_id=$2) OR EXISTS(SELECT 1 FROM public.order_ops_cases bc WHERE bc.order_id=o.id AND bc.assigned_staff_id=$2 AND bc.kind='supplier_recovery'))) OR
  ($3='finance_team' AND (p.finance_owner_id=$2 OR EXISTS(SELECT 1 FROM public.order_ops_cases fc WHERE fc.order_id=o.id AND fc.assigned_staff_id=$2 AND fc.kind<>'support'))))`
const PO_SCOPE = `($1::boolean OR ($3='buying_team' AND (po.buyer_id=$2 OR p.buyer_id=$2)) OR ($3='finance_team' AND ${ORDER_SCOPE}))`
const CASE_SCOPE = `($1::boolean OR (c.assigned_staff_id=$2 AND (($3='sales_agent' AND c.kind='support') OR ($3='support_team' AND c.kind IN ('support','customer_refund','dispute')) OR ($3='buying_team' AND c.kind='supplier_recovery') OR ($3='finance_team' AND c.kind<>'support'))) OR ($3='finance_team' AND c.kind<>'support' AND p.finance_owner_id=$2))`
const SUPPLIER_SCOPE = `($1::boolean OR ($3='buying_team' AND (s.owner_staff_id=$2 OR EXISTS(SELECT 1 FROM public.order_ops_purchase_orders sp LEFT JOIN public.order_ops_orders op ON op.order_id=sp.order_id WHERE sp.supplier_id=s.id AND (sp.buyer_id=$2 OR op.buyer_id=$2)) OR EXISTS(SELECT 1 FROM public.order_ops_cases bc WHERE bc.supplier_id=s.id AND bc.assigned_staff_id=$2 AND bc.kind='supplier_recovery'))) OR
  ($3='finance_team' AND (EXISTS(SELECT 1 FROM public.order_ops_purchase_orders fp JOIN public.orders o ON o.id=fp.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id WHERE fp.supplier_id=s.id AND ${ORDER_SCOPE}) OR EXISTS(SELECT 1 FROM public.order_ops_cases fc WHERE fc.supplier_id=s.id AND fc.assigned_staff_id=$2 AND fc.kind<>'support'))))`
const ORDER_SELECT = `o.id,o.ordernumber,o.status,o.customer_name,o.customer_email,o.customer_phone,o.shippingaddress,o.items,
  o.totalamount::text AS source_total,o.createdat AS source_created_at,o.updatedat AS source_updated_at,
  o.checkout_details->>'addressType' AS address_type,o.checkout_details->>'liftgateRequired' AS liftgate_required,
  o.checkout_details->>'billingSameAsShipping' AS billing_same,o.checkout_details->'billingAddress' AS billing_address,
  p.version,p.sales_owner_id,p.invoice_author_id,p.handler_id,p.buyer_id,p.finance_owner_id,p.warranty_terms,p.promised_mileage,p.promise_notes,p.sale_date,p.invoice_status,p.selling_price_cents,p.updated_at,
  coalesce(p.selling_price_cents,round(o.totalamount::numeric*100)::bigint)::text AS selling_cents,
  EXISTS(SELECT 1 FROM public.followup_assignments fa WHERE fa.record_type='order' AND fa.record_id=o.id::text AND fa.staff_id=$2) AS followup_owned`
const PO_SELECT = `po.*,o.ordernumber,s.name AS supplier_name,s.status AS supplier_status,
  coalesce((SELECT sum(CASE WHEN e.reverses_id IS NULL THEN e.amount_cents ELSE -e.amount_cents END) FROM public.order_ops_entries e WHERE e.po_id=po.id AND e.category<>'yard_refund'),0)::text AS charged_cents,
  coalesce((SELECT sum(CASE WHEN e.reverses_id IS NULL THEN e.amount_cents ELSE -e.amount_cents END) FROM public.order_ops_entries e WHERE e.po_id=po.id AND e.category='yard_refund'),0)::text AS refunded_cents`
const CASE_SELECT = `c.*,o.ordernumber,
  coalesce((SELECT sum(CASE WHEN e.reverses_id IS NULL THEN e.amount_cents ELSE -e.amount_cents END) FROM public.order_ops_entries e WHERE e.case_id=c.id AND e.category<>'case_write_off'),0)::text AS settled_cents,
  coalesce((SELECT sum(CASE WHEN e.reverses_id IS NULL THEN e.amount_cents ELSE -e.amount_cents END) FROM public.order_ops_entries e WHERE e.case_id=c.id AND e.category='case_write_off'),0)::text AS written_off_cents`

export function createOrderOperationsService(deps: Dependencies) {
  const database = deps.database, now = deps.now || (() => new Date())
  async function actor() {
    try {
      const person = await requirePortalEmployee(false, deps)
      await verifyPortalEmployee(database, person)
      if (!person.administrator && !['sales_agent', 'support_team', 'buying_team', 'finance_team'].includes(person.role)) forbid()
      return person
    } catch (error) { return fail(error) }
  }
  function actorDto(person: PortalEmployee): OperationsActor { return { id: person.id, name: person.name, role: person.source === 'owner' ? 'owner' : person.role as OperationsActor['role'], allAccess: person.administrator } }
  function permissions(person: PortalEmployee): OperationsPermissions {
    const all = person.administrator, buyer = person.role === 'buying_team', finance = person.role === 'finance_team', sales = person.role === 'sales_agent'
    return { canViewFinancials: all || finance, canEditOrder: all || finance || sales, canEditPromises: all || sales, canEditInvoice: all || finance, canAssign: all,
      canManageSuppliers: all || buyer, canManageRestrictions: all || buyer, canManagePurchaseOrders: all || buyer, canRecordPurchases: all || finance,
      canManageCases: true, canPostLedger: all || finance, canReverseLedger: all || finance, canViewSuppliers: all || buyer || finance, canViewPurchaseOrders: all || buyer || finance,
      canEditCaseAmounts: all || buyer || finance, canApproveCases: all || finance, canRecordSettlements: all || finance,
      allowedCaseTypes: all ? ['customer_refund', 'supplier_recovery', 'dispute', 'support', 'store_credit'] : buyer ? ['supplier_recovery'] : finance ? ['customer_refund', 'supplier_recovery', 'dispute', 'store_credit'] : ['support'],
    }
  }
  const scopeArgs = (person: PortalEmployee) => [person.administrator, person.id, person.role]
  const orderPath = (id: string, person: PortalEmployee) => `${person.administrator ? '/admin/order-operations' : '/staff/operations'}/${encodeURIComponent(id)}`
  async function staffOptions(person: PortalEmployee, ids: Array<string | null> = []): Promise<OperationsStaffOption[]> {
    const { rows } = await database.query(`SELECT id,name,role FROM public.staff_members WHERE status='active' AND ($1::boolean OR id=ANY($2::text[])) ORDER BY name,id LIMIT 500`, [person.administrator, [...new Set([person.id, ...ids.filter(Boolean)])]])
    return rows.map(row => ({ id: String(row.id), name: String(row.name), role: row.role as OperationsStaffOption['role'] }))
  }
  function orderDto(row: Row, person: PortalEmployee): OperationsOrder {
    const buyer = !person.administrator && person.role === 'buying_team', access = orderPermissions(person, row)
    const originalItems = json(row.items), items: OperationsOrder['items'] = []
    if (Array.isArray(originalItems)) for (const value of originalItems.slice(0, 50)) {
      const item = object(value), quantity = Number(item.quantity)
      if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1000000) continue
      let unitPrice: string | null = null
      if (!buyer && /^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(String(item.unitPrice ?? ''))) unitPrice = operationsAmount(operationsCents(String(item.unitPrice)))
      const canonical = typeof item.url === 'string' ? /^\/brands\/([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9-]*)\/?$/.exec(item.url) : null
      const productPath = canonical ? `${person.administrator ? '/admin/products' : '/staff/catalog'}/${canonical[1]}/${canonical[2]}` : null
      items.push({ productId: text(item.productId).slice(0, 300), name: text(item.name).slice(0, 300), quantity, unitPrice, productPath })
    }
    const billing = object(row.billing_address)
    const billingText = ['name', 'address', 'city', 'state', 'zipCode', 'country'].map(key => text(billing[key]).slice(0, 200)).filter(Boolean).join(', ')
    return { id: String(row.id), orderNumber: text(row.ordernumber), status: text(row.status), customerName: buyer ? null : nullable(row.customer_name), customerEmail: buyer ? null : nullable(row.customer_email), customerPhone: buyer ? null : nullable(row.customer_phone),
      shippingAddress: nullable(row.shippingaddress), billingAddress: buyer ? null : row.billing_same === 'true' ? nullable(row.shippingaddress) : billingText || null,
      addressType: row.address_type === 'commercial' || row.address_type === 'residential' ? row.address_type : null, liftgateRequired: row.liftgate_required === 'true' ? true : row.liftgate_required === 'false' ? false : null,
      items, itemsOmitted: Array.isArray(originalItems) ? originalItems.length - items.length : 0,
      sourceTotal: buyer ? null : nullable(row.source_total), sellingPrice: buyer ? null : operationsAmount(cents(row.selling_cents)), sellingPriceSource: row.selling_price_cents == null ? 'source_order_total' : 'recorded_override', currency: 'USD',
      salesOwnerId: nullable(row.sales_owner_id), invoiceAuthorId: nullable(row.invoice_author_id), handlerId: nullable(row.handler_id), buyerId: nullable(row.buyer_id), financeOwnerId: nullable(row.finance_owner_id),
      warrantyTerms: text(row.warranty_terms), promisedMileage: row.promised_mileage == null ? null : Number(row.promised_mileage), promiseNotes: buyer ? '' : text(row.promise_notes), saleDate: date(row.sale_date),
      invoiceStatus: (text(row.invoice_status) || 'not_recorded') as OperationsOrder['invoiceStatus'], version: Number(row.version || 0), createdAt: iso(row.source_created_at), updatedAt: iso(row.updated_at || row.source_updated_at), sourceUrl: orderPath(String(row.id), person),
      allowedActions: [...(access.canEditOrder ? ['save_order' as const] : []), ...(access.canManagePurchaseOrders ? ['save_po' as const] : []), 'save_case', ...(access.canPostLedger ? ['post_ledger' as const, 'reverse_entry' as const] : [])],
    }
  }
  function orderPermissions(person: PortalEmployee, row: Row): OperationsPermissions {
    const result = permissions(person)
    result.canEditPromises = person.administrator || (person.role === 'sales_agent' && (row.sales_owner_id === person.id || row.followup_owned === true))
    result.canEditInvoice = person.administrator || (person.role === 'finance_team' && row.finance_owner_id === person.id)
    result.canEditOrder = result.canEditPromises || result.canEditInvoice
    return result
  }
  function supplierDto(row: Row, person: PortalEmployee): OperationsSupplier {
    const editable = person.administrator || (person.role === 'buying_team' && row.owner_staff_id === person.id)
    return { id: String(row.id), name: text(row.name), email: text(row.email), phone: text(row.phone), address: text(row.address), notes: text(row.notes), status: row.status as OperationsSupplier['status'], restrictionReason: text(row.restriction_reason), ownerId: nullable(row.owner_staff_id), version: Number(row.version), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), allowedActions: editable ? ['save_supplier'] : [] }
  }
  function poDto(row: Row, person: PortalEmployee): OperationsPurchaseOrder {
    const access = permissions(person), charged = cents(row.charged_cents), refunded = cents(row.refunded_cents)
    return { id: String(row.id), orderId: String(row.order_id), orderNumber: text(row.ordernumber), supplierId: String(row.supplier_id), supplierName: text(row.supplier_name), supplierStatus: row.supplier_status as OperationsPurchaseOrder['supplierStatus'], buyerId: nullable(row.buyer_id), status: row.status as OperationsPurchaseOrder['status'], reference: text(row.reference), description: text(row.description), expectedAmount: operationsAmount(cents(row.expected_cents)), chargedAmount: operationsAmount(charged), refundedAmount: operationsAmount(refunded), differenceAmount: operationsAmount(cents(row.expected_cents) - charged + refunded), expectedOn: date(row.expected_on), notes: text(row.notes), version: Number(row.version), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), sourceUrl: orderPath(String(row.order_id), person),
      allowedActions: [...(access.canManagePurchaseOrders && (person.administrator || row.buyer_id === person.id) ? ['save_po' as const] : []), ...(access.canRecordPurchases ? ['record_po_payment' as const] : [])] }
  }
  function caseDto(row: Row, person: PortalEmployee): OperationsCase {
    const settled = cents(row.settled_cents), writtenOff = cents(row.written_off_cents), financial = row.kind !== 'support'
    return { id: String(row.id), orderId: String(row.order_id), orderNumber: text(row.ordernumber), kind: row.kind as OperationsCaseType, title: text(row.title), status: row.status as OperationsCase['status'], assignedToId: nullable(row.assigned_staff_id), supplierId: nullable(row.supplier_id), purchaseOrderId: nullable(row.po_id), reason: text(row.reason), notes: text(row.notes), expectedAmount: operationsAmount(cents(row.expected_cents)), settledAmount: operationsAmount(settled), writtenOffAmount: operationsAmount(writtenOff), balanceAmount: operationsAmount(cents(row.expected_cents) - settled - writtenOff), promisedOn: date(row.promised_on), dueOn: date(row.due_on), version: Number(row.version), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), sourceUrl: orderPath(String(row.order_id), person),
      allowedActions: ['save_case', ...(financial && permissions(person).canRecordSettlements ? ['record_case_entry' as const] : [])] }
  }
  function entryDto(row: Row, person: PortalEmployee): OperationsLedgerEntry {
    return { id: String(row.id), orderId: String(row.order_id), purchaseOrderId: nullable(row.po_id), caseId: nullable(row.case_id), category: row.category as OperationsEntryCategory, amount: operationsAmount(cents(row.amount_cents)), direction: row.reverses_id ? 'reversal' : 'posted', reversesId: nullable(row.reverses_id), reversedById: nullable(row.reversed_by_id), occurredOn: date(row.occurred_on)!, reference: text(row.reference), note: text(row.note), actorName: text(row.actor_name), createdAt: iso(row.created_at), allowedActions: permissions(person).canReverseLedger && !row.reverses_id && !row.reversed_by_id ? ['reverse_entry'] : [] }
  }
  function financials(row: Row, totals: Map<string, bigint>, count: number, hasCost: boolean): OperationsFinancials {
    const amount = (key: string) => totals.get(key) || BigInt(0), selling = cents(row.selling_cents)
    const totalBuy = amount('cost_price') + amount('own_shipping') + amount('additional_shipping'), gp = selling - totalBuy
    const finalGp = gp - amount('customer_refund_dispute') - amount('return_shipment') - amount('replacement_buy') - amount('replacement_shipment') + amount('yard_refund')
    return { currency: 'USD', sellingPrice: operationsAmount(selling), costPrice: operationsAmount(amount('cost_price')), ownShipping: operationsAmount(amount('own_shipping')), additionalShipping: operationsAmount(amount('additional_shipping')), totalBuy: operationsAmount(totalBuy), gp: hasCost ? operationsAmount(gp) : null,
      customerRefundDispute: operationsAmount(amount('customer_refund_dispute')), returnShipment: operationsAmount(amount('return_shipment')), replacementBuy: operationsAmount(amount('replacement_buy')), replacementShipment: operationsAmount(amount('replacement_shipment')), yardRefund: operationsAmount(amount('yard_refund')), finalGp: hasCost ? operationsAmount(finalGp) : null,
      writeOff: operationsAmount(amount('write_off')), afterWriteOff: hasCost ? operationsAmount(finalGp - amount('write_off')) : null, hasRecordedCosts: hasCost, entryCount: count,
      note: 'Recorded-cost margin in USD. Total buy and Final GP follow the verified worksheet formulas. Additional losses are shown separately. Store-credit redemption and closing an unrecovered case balance do not charge profit again. Source order totals can include tax/customer freight; this is not bank settlement or accounting net profit.' }
  }
  async function financialMap(rows: Row[]): Promise<Record<string, OperationsFinancials>> {
    if (!rows.length) return {}
    const result = await database.query(`SELECT order_id,category,sum(CASE WHEN reverses_id IS NULL THEN amount_cents ELSE -amount_cents END)::text AS total_cents,
      sum(CASE WHEN reverses_id IS NULL THEN 1 ELSE -1 END)::int AS active_count,count(*)::int AS entry_count
      FROM public.order_ops_entries WHERE order_id=ANY($1::text[]) GROUP BY order_id,category`, [rows.map(row => String(row.id))])
    return Object.fromEntries(rows.map(row => {
      const entries = result.rows.filter(entry => entry.order_id === row.id), totals = new Map<string, bigint>(entries.map(entry => [String(entry.category), cents(entry.total_cents)]))
      return [String(row.id), financials(row, totals, entries.reduce((sum, entry) => sum + Number(entry.entry_count), 0), entries.some(entry => entry.category === 'cost_price' && Number(entry.active_count) > 0))]
    }))
  }
  async function scopedOrder(query: Query, person: PortalEmployee, id: string): Promise<Row> {
    const { rows } = await query.query(`SELECT ${ORDER_SELECT} FROM public.orders o LEFT JOIN public.order_ops_orders p ON p.order_id=o.id WHERE ${ORDER_SCOPE} AND o.id=$4`, [...scopeArgs(person), id])
    if (!rows[0]) return notFound()
    return rows[0]
  }
  async function getOrderOperationsDetail(id: string): Promise<OrderOperationsDetail> {
    const person = await actor(), parsed = operationsOrderIdSchema.safeParse(id)
    if (!parsed.success) throw new OrderOperationsError('Choose an exact order ID.')
    try {
      const row = await scopedOrder(database, person, id), access = orderPermissions(person, row), args = [...scopeArgs(person), id]
      const [poResult, caseResult, supplierResult, ledgerResult, eventResult, totals] = await Promise.all([
        access.canViewPurchaseOrders ? database.query(`SELECT ${PO_SELECT} FROM public.order_ops_purchase_orders po JOIN public.orders o ON o.id=po.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id JOIN public.order_ops_suppliers s ON s.id=po.supplier_id WHERE ${PO_SCOPE} AND po.order_id=$4 ORDER BY po.created_at DESC,po.id LIMIT 101`, args) : Promise.resolve({ rows: [] }),
        database.query(`SELECT ${CASE_SELECT} FROM public.order_ops_cases c JOIN public.orders o ON o.id=c.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id WHERE ${CASE_SCOPE} AND c.order_id=$4 ORDER BY c.created_at DESC,c.id LIMIT 101`, args),
        access.canViewSuppliers ? database.query(`SELECT s.* FROM public.order_ops_suppliers s WHERE ${SUPPLIER_SCOPE} ORDER BY s.name,s.id LIMIT 201`, scopeArgs(person)) : Promise.resolve({ rows: [] }),
        access.canViewFinancials ? database.query(`SELECT e.*,r.id AS reversed_by_id FROM public.order_ops_entries e LEFT JOIN public.order_ops_entries r ON r.reverses_id=e.id WHERE e.order_id=$1 ORDER BY e.created_at DESC,e.id LIMIT 201`, [id]) : Promise.resolve({ rows: [] }),
        database.query(`SELECT ev.id,ev.entity_type,ev.entity_id,ev.action,ev.actor_name,ev.actor_role,ev.summary,ev.changed_fields,ev.created_at FROM public.order_ops_events ev
          WHERE ev.order_id=$4 AND ($1::boolean OR ev.actor_id=$2 OR (ev.entity_type='case' AND EXISTS(SELECT 1 FROM public.order_ops_cases c WHERE c.id::text=ev.entity_id AND c.assigned_staff_id=$2)) OR (ev.entity_type='purchase_order' AND $3='buying_team' AND EXISTS(SELECT 1 FROM public.order_ops_purchase_orders po WHERE po.id::text=ev.entity_id AND po.buyer_id=$2))) ORDER BY ev.created_at DESC,ev.id LIMIT 101`, args),
        access.canViewFinancials ? financialMap([row]) : Promise.resolve({} as Record<string, OperationsFinancials>),
      ])
      const order = orderDto(row, person), purchaseOrders = poResult.rows.slice(0, 100).map(po => poDto(po, person)), cases = caseResult.rows.slice(0, 100).map(item => caseDto(item, person))
      return { order, purchaseOrders, cases, suppliers: supplierResult.rows.slice(0, 200).map(item => supplierDto(item, person)), ledger: ledgerResult.rows.slice(0, 200).map(item => entryDto(item, person)),
        events: eventResult.rows.slice(0, 100).map(item => ({ id: String(item.id), entityType: String(item.entity_type), entityId: String(item.entity_id), action: String(item.action), actorName: String(item.actor_name), actorRole: String(item.actor_role), summary: String(item.summary), changedFields: Array.isArray(json(item.changed_fields)) ? json(item.changed_fields) as string[] : [], createdAt: iso(item.created_at) })),
        financials: totals[id] || null, staff: await staffOptions(person, [order.salesOwnerId, order.invoiceAuthorId, order.handlerId, order.buyerId, order.financeOwnerId, ...purchaseOrders.map(po => po.buyerId), ...cases.map(item => item.assignedToId)]), actor: actorDto(person), permissions: access, checkedAt: now().toISOString(),
        limits: { purchaseOrders: 100, cases: 100, ledger: 200, events: 100, suppliers: 200 }, truncated: { purchaseOrders: poResult.rows.length > 100, cases: caseResult.rows.length > 100, ledger: ledgerResult.rows.length > 200, events: eventResult.rows.length > 100, suppliers: supplierResult.rows.length > 200 } }
    } catch (error) { return fail(error) }
  }

  function queryArgs(person: PortalEmployee, input: OperationsQuery) { return [...scopeArgs(person), input.q ? literalSearch(input.q) : null, input.status || null, input.month || null, input.ownerId || null, input.caseType || null, 25, (input.page - 1) * 25] }
  const orderFilters = `AND ($4::text IS NULL OR o.ordernumber ILIKE $4 OR (($1::boolean OR $3<>'buying_team') AND (o.customer_name ILIKE $4 OR o.customer_email ILIKE $4)))
    AND ($5::text IS NULL OR o.status=$5) AND ($6::text IS NULL OR to_char(coalesce(p.sale_date,o.createdat::date),'YYYY-MM')=$6)
    AND ($7::text IS NULL OR p.sales_owner_id=$7 OR p.invoice_author_id=$7 OR p.handler_id=$7 OR p.buyer_id=$7 OR p.finance_owner_id=$7
      OR EXISTS(SELECT 1 FROM public.order_ops_cases oc WHERE oc.order_id=o.id AND oc.assigned_staff_id=$7)
      OR EXISTS(SELECT 1 FROM public.order_ops_purchase_orders op WHERE op.order_id=o.id AND op.buyer_id=$7))`
  async function report(person: PortalEmployee, input: OperationsQuery): Promise<OperationsReport> {
    if (!permissions(person).canViewFinancials) forbid()
    const args = queryArgs(person, input).slice(0, 7)
    const { rows } = await database.query(`WITH scoped AS (
      SELECT o.id,coalesce(p.selling_price_cents,round(o.totalamount::numeric*100)::bigint) AS selling_cents
      FROM public.orders o LEFT JOIN public.order_ops_orders p ON p.order_id=o.id WHERE ${ORDER_SCOPE} ${orderFilters}
    ), entries AS (
      SELECT e.order_id,e.category,sum(CASE WHEN e.reverses_id IS NULL THEN e.amount_cents ELSE -e.amount_cents END) AS amount,
        sum(CASE WHEN e.reverses_id IS NULL THEN 1 ELSE -1 END) AS active_count
      FROM public.order_ops_entries e JOIN scoped ON scoped.id=e.order_id GROUP BY e.order_id,e.category
    ), amounts AS (
      SELECT scoped.id,scoped.selling_cents,
        coalesce(sum(entries.amount) FILTER(WHERE entries.category IN ('cost_price','own_shipping','additional_shipping')),0) AS total_buy,
        coalesce(sum(entries.amount) FILTER(WHERE entries.category IN ('customer_refund_dispute','return_shipment','replacement_buy','replacement_shipment')),0) AS adjustments,
        coalesce(sum(entries.amount) FILTER(WHERE entries.category='yard_refund'),0) AS yard_refund,
        coalesce(sum(entries.amount) FILTER(WHERE entries.category='write_off'),0) AS write_off,
        coalesce(sum(entries.active_count) FILTER(WHERE entries.category='cost_price'),0)>0 AS has_cost
      FROM scoped LEFT JOIN entries ON entries.order_id=scoped.id GROUP BY scoped.id,scoped.selling_cents
    ) SELECT count(*)::int AS orders,count(*) FILTER(WHERE has_cost)::int AS complete_orders,
      coalesce(sum(selling_cents),0)::text AS sales,coalesce(sum(total_buy),0)::text AS buys,
      coalesce(sum(selling_cents-total_buy-adjustments+yard_refund) FILTER(WHERE has_cost),0)::text AS final_gp,
      coalesce(sum(selling_cents-total_buy-adjustments+yard_refund-write_off) FILTER(WHERE has_cost),0)::text AS after_write_off FROM amounts`, args)
    const balances = await database.query(`SELECT c.kind,
      sum(c.expected_cents-coalesce((SELECT sum(CASE WHEN e.reverses_id IS NULL THEN e.amount_cents ELSE -e.amount_cents END) FROM public.order_ops_entries e WHERE e.case_id=c.id),0))::text AS remaining
      FROM public.order_ops_cases c JOIN public.orders o ON o.id=c.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id
      WHERE ${ORDER_SCOPE} AND ${CASE_SCOPE} ${orderFilters} AND c.status<>'cancelled' AND c.kind IN ('customer_refund','supplier_recovery','store_credit') GROUP BY c.kind`, args)
    const value = rows[0] || {}, remaining = new Map(balances.rows.map(row => [String(row.kind), cents(row.remaining)]))
    return { orders: Number(value.orders || 0), ordersWithRecordedCosts: Number(value.complete_orders || 0), sellingPrice: operationsAmount(cents(value.sales)), totalBuy: operationsAmount(cents(value.buys)), finalGp: operationsAmount(cents(value.final_gp)), afterWriteOff: operationsAmount(cents(value.after_write_off)),
      customerRefundBalance: operationsAmount(remaining.get('customer_refund') || BigInt(0)), supplierRecoveryBalance: operationsAmount(remaining.get('supplier_recovery') || BigInt(0)), storeCreditBalance: operationsAmount(remaining.get('store_credit') || BigInt(0)), currency: 'USD',
      note: 'Totals cover accessible orders matching the order filters; month uses the recorded sale date or source creation date. Profit totals include only orders with an unreversed purchase-cost entry. All money is internally recorded evidence, not provider execution or reconciled net profit. Case balances exclude cancelled cases.' }
  }
  async function getOrderOperationsIndex(raw: unknown = {}): Promise<OrderOperationsIndex> {
    const person = await actor(), parsed = operationsQuerySchema.safeParse(raw)
    if (!parsed.success) throw new OrderOperationsError(parsed.error.issues[0]?.message || 'Choose a supported operations filter.')
    const input = parsed.data, access = permissions(person)
    if (input.ownerId && !person.administrator && input.ownerId !== person.id) forbid()
    if ((input.view === 'reports' && !access.canViewFinancials) || (input.view === 'suppliers' && !access.canViewSuppliers) || (input.view === 'purchase_orders' && !access.canViewPurchaseOrders)) forbid()
    try {
      const args = queryArgs(person, input)
      let rows: Row[] = [], total = 0, items: OrderOperationsIndex['items'] = [], financialsByOrderId: Record<string, OperationsFinancials> = {}
      if (input.view === 'orders') {
        const where = `FROM public.orders o LEFT JOIN public.order_ops_orders p ON p.order_id=o.id WHERE ${ORDER_SCOPE} ${orderFilters}`
        const [data, count] = await Promise.all([database.query(`SELECT ${ORDER_SELECT} ${where} ORDER BY coalesce(p.updated_at,o.updatedat) DESC,o.id LIMIT $8 OFFSET $9`, [...args.slice(0, 7), 25, (input.page - 1) * 25]), database.query(`SELECT count(*)::int AS total ${where}`, args.slice(0, 7))])
        rows = data.rows; total = Number(count.rows[0]?.total || 0); items = rows.map(row => orderDto(row, person))
        if (access.canViewFinancials) financialsByOrderId = await financialMap(rows)
      } else if (input.view === 'purchase_orders') {
        const where = `FROM public.order_ops_purchase_orders po JOIN public.orders o ON o.id=po.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id JOIN public.order_ops_suppliers s ON s.id=po.supplier_id
          WHERE ${PO_SCOPE} AND ($4::text IS NULL OR o.ordernumber ILIKE $4 OR po.reference ILIKE $4 OR s.name ILIKE $4)
          AND ($5::text IS NULL OR po.status=$5) AND ($6::text IS NULL OR to_char(po.created_at AT TIME ZONE 'UTC','YYYY-MM')=$6) AND ($7::text IS NULL OR po.buyer_id=$7)`
        const [data, count] = await Promise.all([database.query(`SELECT ${PO_SELECT} ${where} ORDER BY po.updated_at DESC,po.id LIMIT $8 OFFSET $9`, [...args.slice(0, 7), 25, (input.page - 1) * 25]), database.query(`SELECT count(*)::int AS total ${where}`, args.slice(0, 7))])
        total = Number(count.rows[0]?.total || 0); items = data.rows.map(row => poDto(row, person))
      } else if (input.view === 'cases') {
        const where = `FROM public.order_ops_cases c JOIN public.orders o ON o.id=c.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id
          WHERE ${CASE_SCOPE} AND ($4::text IS NULL OR o.ordernumber ILIKE $4 OR c.title ILIKE $4)
          AND ($5::text IS NULL OR c.status=$5) AND ($6::text IS NULL OR to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM')=$6) AND ($7::text IS NULL OR c.assigned_staff_id=$7) AND ($8::text IS NULL OR c.kind=$8)`
        const [data, count] = await Promise.all([database.query(`SELECT ${CASE_SELECT} ${where} ORDER BY c.updated_at DESC,c.id LIMIT $9 OFFSET $10`, args), database.query(`SELECT count(*)::int AS total ${where}`, args.slice(0, 8))])
        total = Number(count.rows[0]?.total || 0); items = data.rows.map(row => caseDto(row, person))
      } else if (input.view === 'suppliers') {
        const where = `FROM public.order_ops_suppliers s WHERE ${SUPPLIER_SCOPE} AND ($4::text IS NULL OR s.name ILIKE $4 OR s.email ILIKE $4)
          AND ($5::text IS NULL OR s.status=$5) AND ($6::text IS NULL OR to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM')=$6) AND ($7::text IS NULL OR s.owner_staff_id=$7)`
        const [data, count] = await Promise.all([database.query(`SELECT s.* ${where} ORDER BY s.name,s.id LIMIT $8 OFFSET $9`, [...args.slice(0, 7), 25, (input.page - 1) * 25]), database.query(`SELECT count(*)::int AS total ${where}`, args.slice(0, 7))])
        total = Number(count.rows[0]?.total || 0); items = data.rows.map(row => supplierDto(row, person))
      }
      const [counts, resultReport] = await Promise.all([
        database.query(`SELECT
          (SELECT count(*)::int FROM public.orders o LEFT JOIN public.order_ops_orders p ON p.order_id=o.id WHERE ${ORDER_SCOPE}) AS orders,
          (SELECT count(*)::int FROM public.order_ops_purchase_orders po JOIN public.orders o ON o.id=po.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id WHERE ${PO_SCOPE}) AS purchase_orders,
          (SELECT count(*)::int FROM public.order_ops_cases c JOIN public.orders o ON o.id=c.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id WHERE ${CASE_SCOPE} AND c.status NOT IN ('settled','resolved','cancelled')) AS open_cases,
          (SELECT count(*)::int FROM public.order_ops_suppliers s WHERE ${SUPPLIER_SCOPE} AND s.status='dnc') AS dnc_suppliers`, scopeArgs(person)),
        input.view === 'reports' ? report(person, input) : Promise.resolve(null),
      ])
      const summary = counts.rows[0] || {}
      return { available: true, view: input.view, items, pagination: { page: input.page, pageSize: 25, total, hasMore: input.page * 25 < total }, summary: { orders: Number(summary.orders || 0), purchaseOrders: Number(summary.purchase_orders || 0), openCases: Number(summary.open_cases || 0), dncSuppliers: Number(summary.dnc_suppliers || 0) },
        actor: actorDto(person), permissions: access, staff: await staffOptions(person), checkedAt: now().toISOString(), report: resultReport, financialsByOrderId,
        scope: `${person.administrator ? 'All operational records' : 'Only currently assigned operational records'}. Table and report filters apply to their rows; summary counters cover the complete accessible workspace. Restricted sections contain no records.` }
    } catch (error) { return fail(error) }
  }

  // Mutations append audited evidence inside one transaction; source orders are never overwritten.
  async function eligible(query: Query, id: unknown, roles: string[]) {
    if (id == null) return
    const result = await query.query(`SELECT id,role FROM public.staff_members WHERE id=$1 AND status='active' FOR SHARE`, [id])
    if (!result.rows[0] || !roles.includes(String(result.rows[0].role))) throw new OrderOperationsError('Choose an active team member in the appropriate department.')
  }
  async function supplierRow(query: Query, person: PortalEmployee, id: string, lock = 'SHARE'): Promise<Row> {
    const result = await query.query(`SELECT s.* FROM public.order_ops_suppliers s WHERE ${SUPPLIER_SCOPE} AND s.id=$4 FOR ${lock === 'UPDATE' ? 'UPDATE' : 'SHARE'} OF s`, [...scopeArgs(person), id])
    if (!result.rows[0]) return notFound()
    return result.rows[0]
  }
  async function poRow(query: Query, person: PortalEmployee, id: string): Promise<Row> {
    const result = await query.query(`SELECT ${PO_SELECT} FROM public.order_ops_purchase_orders po JOIN public.orders o ON o.id=po.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id JOIN public.order_ops_suppliers s ON s.id=po.supplier_id WHERE ${PO_SCOPE} AND po.id=$4 FOR UPDATE OF po`, [...scopeArgs(person), id])
    if (!result.rows[0]) return notFound()
    return result.rows[0]
  }
  async function caseRow(query: Query, person: PortalEmployee, id: string): Promise<Row> {
    const result = await query.query(`SELECT ${CASE_SELECT} FROM public.order_ops_cases c JOIN public.orders o ON o.id=c.order_id LEFT JOIN public.order_ops_orders p ON p.order_id=o.id WHERE ${CASE_SCOPE} AND c.id=$4 FOR UPDATE OF c`, [...scopeArgs(person), id])
    if (!result.rows[0]) return notFound()
    return result.rows[0]
  }
  function actionGate(person: PortalEmployee, action: OperationsAction) {
    const access = permissions(person)
    if ((action === 'save_order' && !access.canEditOrder) || (action === 'save_supplier' && !access.canManageSuppliers) || (action === 'save_po' && !access.canManagePurchaseOrders)
      || (action === 'post_ledger' && !access.canPostLedger) || (action === 'record_po_payment' && !access.canRecordPurchases)
      || (action === 'record_case_entry' && !access.canRecordSettlements) || (action === 'reverse_entry' && !access.canReverseLedger)) forbid()
  }
  const caseRoles = (kind: string) => kind === 'support' ? ['sales_agent', 'support_team'] : kind === 'supplier_recovery' ? ['buying_team', 'finance_team'] : kind === 'store_credit' ? ['finance_team'] : ['support_team', 'finance_team']
  const invalid = (message: string): never => { throw new OrderOperationsError(message) }
  async function mutateOrderOperations(raw: unknown): Promise<OperationsReceipt> {
    const person = await actor(), parsed = operationsMutationSchema.safeParse(raw)
    if (!parsed.success) throw new OrderOperationsError(parsed.error.issues[0]?.message || 'Review the operation fields.')
    const input = parsed.data, access = permissions(person)
    actionGate(person, input.action)
    const payloadHash = createHash('sha256').update(JSON.stringify(input)).digest('hex')
    let client: PoolClient | undefined, began = false, committing = false, discard = false
    try {
      client = await database.connect()
      await client.query('BEGIN'); began = true
      await verifyPortalEmployee(client, person, true)
      if (person.source === 'owner') {
        const current = await deps.admin()
        if (!current || current.source === 'staff' || current.email.toLowerCase() !== person.email.toLowerCase()) throw new PortalAccessError('Administrator access changed. Sign in again.')
      }
      await client.query("SELECT pg_advisory_xact_lock(hashtext('order-operations-request:' || $1))", [input.requestId])
      const previous = (await client.query('SELECT actor_id,payload_hash,order_id,supplier_id,receipt_json FROM public.order_ops_requests WHERE id=$1', [input.requestId])).rows[0]
      if (previous) {
        if (previous.actor_id !== person.id || previous.payload_hash !== payloadHash) throw new OrderOperationsError('This request ID already represents a different operation. Reload before making another change.', 409, 'OPERATIONS_REQUEST_CONFLICT')
        if (previous.order_id) await scopedOrder(client, person, String(previous.order_id))
        if (previous.supplier_id && !previous.order_id) await supplierRow(client, person, String(previous.supplier_id))
        const receipt = object(previous.receipt_json) as unknown as OperationsReceipt
        committing = true; await client.query('COMMIT'); began = false
        return { ...receipt, duplicate: true }
      }
      const timestamp = now().toISOString()
      let orderId: string | null = 'orderId' in input ? input.orderId : null
      if (input.action === 'record_po_payment' || input.action === 'record_case_entry') {
        const table = input.action === 'record_po_payment' ? 'order_ops_purchase_orders' : 'order_ops_cases'
        const id = input.action === 'record_po_payment' ? input.purchaseOrderId : input.caseId
        const target = (await client.query(`SELECT order_id FROM public.${table} WHERE id=$1`, [id])).rows[0]
        if (!target) notFound()
        orderId = String(target.order_id)
      }
      let order: Row | null = null
      if (orderId) {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('order-operations:' || $1))", [orderId])
        const source = await client.query('SELECT id FROM public.orders WHERE id=$1 FOR UPDATE', [orderId])
        if (!source.rows[0]) notFound()
        await client.query('SELECT order_id FROM public.order_ops_orders WHERE order_id=$1 FOR UPDATE', [orderId])
        await client.query("SELECT record_id FROM public.followup_assignments WHERE record_type='order' AND record_id=$1 FOR SHARE", [orderId])
        order = await scopedOrder(client, person, orderId)
        await client.query('INSERT INTO public.order_ops_orders(order_id,created_at,updated_at) VALUES($1,$2,$2) ON CONFLICT(order_id) DO NOTHING', [orderId, timestamp])
      }
      let entityType = '', entityId = '', supplierId: string | null = null, version = 0
      let summary = '', changedFields: string[] = [], detail: Row = {}
      async function entry(values: { category: string; amount: bigint; poId?: string | null; caseId?: string | null; reversesId?: string | null; occurredOn: string; reference: string; note: string }) {
        const id = randomUUID()
        await client!.query(`INSERT INTO public.order_ops_entries(id,order_id,po_id,case_id,category,amount_cents,reverses_id,occurred_on,reference,note,actor_id,actor_name,actor_role,created_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, [id, orderId, values.poId || null, values.caseId || null, values.category, String(values.amount), values.reversesId || null, values.occurredOn, values.reference, values.note, person.id, person.name, actorDto(person).role, timestamp])
        return id
      }
      if (input.action === 'save_order') {
        requireVersion(order!.version, input.expectedVersion)
        const fields = input.changes, currentAccess = orderPermissions(person, order!)
        const assignments: Record<string, string[]> = { salesOwnerId: ['sales_agent'], invoiceAuthorId: ['sales_agent', 'finance_team'], handlerId: ['support_team'], buyerId: ['buying_team'], financeOwnerId: ['finance_team'] }
        for (const key of Object.keys(fields)) {
          if (key in assignments) { if (!person.administrator) forbid(); await eligible(client, fields[key as keyof typeof fields], assignments[key]) }
          else if (['invoiceStatus', 'sellingPrice'].includes(key)) { if (!currentAccess.canEditInvoice) forbid() }
          else if (!currentAccess.canEditPromises) forbid()
        }
        const columns: Record<string, string> = { salesOwnerId: 'sales_owner_id', invoiceAuthorId: 'invoice_author_id', handlerId: 'handler_id', buyerId: 'buyer_id', financeOwnerId: 'finance_owner_id', warrantyTerms: 'warranty_terms', promisedMileage: 'promised_mileage', promiseNotes: 'promise_notes', saleDate: 'sale_date', invoiceStatus: 'invoice_status', sellingPrice: 'selling_price_cents' }
        const values: unknown[] = [orderId], sets = Object.entries(fields).map(([key, value]) => { values.push(key === 'sellingPrice' && value !== null ? String(operationsCents(value as string)) : value); return `${columns[key]}=$${values.length}` })
        await client.query(`UPDATE public.order_ops_orders SET ${sets.join(',')} WHERE order_id=$1`, values)
        entityType = 'order'; entityId = orderId!; version = Number(order!.version || 0) + 1; changedFields = Object.keys(fields)
        summary = 'Order responsibilities and recorded agreement updated.'
      } else if (input.action === 'save_supplier') {
        const old = input.supplierId ? await supplierRow(client, person, input.supplierId, 'UPDATE') : null
        if (old && !person.administrator && old.owner_staff_id !== person.id) forbid()
        requireVersion(old?.version, input.expectedVersion)
        const changes = input.changes
        if (!person.administrator && 'ownerId' in changes && changes.ownerId !== person.id) forbid()
        const ownerId = changes.ownerId !== undefined ? changes.ownerId : old ? nullable(old.owner_staff_id) : person.administrator ? null : person.id
        await eligible(client, ownerId, ['buying_team'])
        const name = changes.name ?? text(old?.name), status = changes.status ?? text(old?.status || 'active'), restriction = changes.restrictionReason ?? text(old?.restriction_reason)
        if (!name) invalid('Enter the supplier or yard name.')
        if (old?.status === 'dnc' && status === 'active' && !person.administrator) forbid()
        if (status === 'dnc' && !restriction.trim()) invalid('Record why this supplier is restricted.')
        supplierId = input.supplierId || randomUUID(); version = Number(old?.version || 0) + 1
        const values = [supplierId, name, changes.email ?? text(old?.email), changes.phone ?? text(old?.phone), changes.address ?? text(old?.address), changes.notes ?? text(old?.notes), ownerId, status, restriction, version, timestamp]
        if (!old) await client.query(`INSERT INTO public.order_ops_suppliers(id,name,email,phone,address,notes,owner_staff_id,status,restriction_reason,version,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)`, values)
        else await client.query('UPDATE public.order_ops_suppliers SET name=$2,email=$3,phone=$4,address=$5,notes=$6,owner_staff_id=$7,status=$8,restriction_reason=$9,version=$10,updated_at=$11 WHERE id=$1', values)
        entityType = 'supplier'; entityId = supplierId; changedFields = Object.keys(changes)
        summary = status === 'dnc' ? 'Supplier restriction recorded; new purchases are blocked.' : old?.status === 'dnc' ? 'Administrator removed the supplier restriction.' : 'Supplier directory record saved.'
        detail = { beforeStatus: old?.status || null, afterStatus: status, restrictionReason: restriction }
      } else if (input.action === 'save_po') {
        const old = input.purchaseOrderId ? await poRow(client, person, input.purchaseOrderId) : null
        if (old && old.order_id !== orderId) notFound()
        if (old && !person.administrator && old.buyer_id !== person.id) forbid()
        requireVersion(old?.version, input.expectedVersion)
        const changes = input.changes
        if (!person.administrator && 'buyerId' in changes && changes.buyerId !== person.id) forbid()
        const buyerId = changes.buyerId !== undefined ? changes.buyerId : old ? nullable(old.buyer_id) : person.administrator ? null : person.id
        await eligible(client, buyerId, ['buying_team'])
        supplierId = changes.supplierId || nullable(old?.supplier_id)
        if (!supplierId) invalid('Choose an assigned supplier before creating a purchase order.')
        const supplier = await supplierRow(client, person, supplierId!)
        const status = changes.status || text(old?.status || 'draft'), expected = changes.expectedAmount !== undefined ? operationsCents(changes.expectedAmount) : cents(old?.expected_cents)
        const transitions: Record<string, string[]> = { draft: ['sent', 'cancelled'], sent: ['confirmed', 'cancelled'], confirmed: ['received', 'cancelled'], received: [], cancelled: [] }
        if (!old && status !== 'draft') invalid('Create a purchase order as a draft before recording its subsequent stages.')
        if (old && status !== old.status && !transitions[text(old.status)]?.includes(status)) invalid('This purchase order stage cannot be changed in that direction.')
        if (['cancelled', 'refunded'].includes(text(order!.status)) && (!old || (status !== old.status && status !== 'cancelled'))) invalid('Purchasing cannot advance for a cancelled or refunded source order. Existing evidence and recovery remain available.')
        if (['sent', 'confirmed', 'received'].includes(status) && expected === BigInt(0)) invalid('Record the agreed supplier amount before advancing the purchase order.')
        if (supplier.status === 'dnc' && (!old || supplierId !== old.supplier_id || (status !== old.status && status !== 'cancelled'))) invalid('This supplier is restricted. New purchases and stage advancement are blocked; cancellation and recovery remain available.')
        if (old && supplierId !== old.supplier_id) {
          const history = await client.query('SELECT id FROM public.order_ops_entries WHERE po_id=$1 LIMIT 1', [old.id])
          if (old.status !== 'draft' || history.rows.length) invalid('A supplier can only be changed on a draft with no recorded financial history.')
        }
        entityId = input.purchaseOrderId || randomUUID(); entityType = 'purchase_order'; version = Number(old?.version || 0) + 1
        const values = [entityId, orderId, supplierId, buyerId, status, changes.reference ?? text(old?.reference), changes.description ?? text(old?.description), changes.notes ?? text(old?.notes), String(expected), changes.expectedOn !== undefined ? changes.expectedOn : date(old?.expected_on), version, timestamp]
        if (!old) await client.query('INSERT INTO public.order_ops_purchase_orders(id,order_id,supplier_id,buyer_id,status,reference,description,notes,expected_cents,expected_on,version,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)', values)
        else await client.query('UPDATE public.order_ops_purchase_orders SET supplier_id=$3,buyer_id=$4,status=$5,reference=$6,description=$7,notes=$8,expected_cents=$9,expected_on=$10,version=$11,updated_at=$12 WHERE id=$1 AND order_id=$2', values)
        changedFields = Object.keys(changes); summary = 'Purchase order stage and agreement recorded. No supplier message or payment was sent.'
        detail = { beforeStatus: old?.status || null, afterStatus: status }
      } else if (input.action === 'save_case') {
        const old = input.caseId ? await caseRow(client, person, input.caseId) : null
        if (old && old.order_id !== orderId) notFound()
        requireVersion(old?.version, input.expectedVersion)
        const changes = input.changes, kind = changes.kind || text(old?.kind)
        if (!kind || (!old && !access.allowedCaseTypes.includes(kind as OperationsCaseType))) forbid()
        if (old && kind !== old.kind) invalid('A case type cannot be changed after creation. Open the appropriate separate case.')
        if (!person.administrator && 'assignedToId' in changes && changes.assignedToId !== (old ? nullable(old.assigned_staff_id) : person.id)) forbid()
        const assignedId = changes.assignedToId !== undefined ? changes.assignedToId : old ? nullable(old.assigned_staff_id) : person.administrator ? null : person.id
        await eligible(client, assignedId, caseRoles(kind))
        if (kind !== 'support' && !access.canEditCaseAmounts && ('expectedAmount' in changes || 'promisedOn' in changes)) forbid()
        const expected = changes.expectedAmount !== undefined ? operationsCents(changes.expectedAmount) : cents(old?.expected_cents)
        if (kind === 'support' && expected !== BigInt(0)) invalid('Support cases have no financial balance. Use the appropriate financial case for an approved amount.')
        const settled = cents(old?.settled_cents), writtenOff = cents(old?.written_off_cents), consumed = settled + writtenOff
        if (expected < consumed) invalid('The expected amount cannot be less than its recorded settlements and closed balance.')
        let status = changes.status || text(old?.status || 'open')
        if (['partially_settled', 'settled'].includes(status) && status !== old?.status) invalid('Settlement stages are calculated from recorded entries, not entered manually.')
        if (['approved', 'settled', 'partially_settled'].includes(status) && kind === 'support') invalid('Use support progress or resolved for a support case.')
        if (status === 'approved' && (status !== old?.status || changes.expectedAmount !== undefined) && !access.canApproveCases) forbid()
        if (status === 'approved' && expected === BigInt(0)) invalid('An approved financial case needs an expected amount greater than zero.')
        if (status === 'cancelled' && kind !== 'support' && !access.canApproveCases) forbid()
        if (status === 'cancelled' && consumed !== BigInt(0)) invalid('Reverse or resolve recorded entries before cancelling a financial case.')
        if (status === 'resolved' && kind !== 'support' && expected !== consumed) invalid('A financial case cannot be resolved while it still has an outstanding balance.')
        if (consumed > BigInt(0) && !['cancelled', 'resolved'].includes(status)) status = consumed === expected ? 'settled' : 'partially_settled'
        else if (status === 'settled' && expected > BigInt(0)) status = 'approved'
        const title = changes.title ?? text(old?.title)
        if (!title) invalid('Enter a concise case title.')
        supplierId = changes.supplierId !== undefined ? changes.supplierId : nullable(old?.supplier_id)
        const poId = changes.purchaseOrderId !== undefined ? changes.purchaseOrderId : nullable(old?.po_id)
        if (old && (supplierId !== nullable(old.supplier_id) || poId !== nullable(old.po_id))) {
          const history = await client.query('SELECT id FROM public.order_ops_entries WHERE case_id=$1 LIMIT 1', [old.id])
          if (history.rows.length) invalid('Supplier and purchase-order links cannot change after financial evidence was recorded.')
        }
        if (kind === 'supplier_recovery' && !supplierId) invalid('Choose the supplier whose recovery is being tracked.')
        if (supplierId) await supplierRow(client, person, supplierId)
        if (poId) {
          if (!access.canViewPurchaseOrders) forbid()
          const po = await poRow(client, person, poId)
          if (po.order_id !== orderId || (supplierId && po.supplier_id !== supplierId)) invalid('The purchase order must belong to this order and selected supplier.')
          supplierId = String(po.supplier_id)
        }
        entityId = input.caseId || randomUUID(); entityType = 'case'; version = Number(old?.version || 0) + 1
        const values = [entityId, orderId, supplierId, poId, assignedId, kind, title, status, changes.reason ?? text(old?.reason), changes.notes ?? text(old?.notes), String(expected), changes.promisedOn !== undefined ? changes.promisedOn : date(old?.promised_on), changes.dueOn !== undefined ? changes.dueOn : date(old?.due_on), version, timestamp]
        if (!old) await client.query('INSERT INTO public.order_ops_cases(id,order_id,supplier_id,po_id,assigned_staff_id,kind,title,status,reason,notes,expected_cents,promised_on,due_on,version,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)', values)
        else await client.query('UPDATE public.order_ops_cases SET supplier_id=$3,po_id=$4,assigned_staff_id=$5,kind=$6,title=$7,status=$8,reason=$9,notes=$10,expected_cents=$11,promised_on=$12,due_on=$13,version=$14,updated_at=$15 WHERE id=$1 AND order_id=$2', values)
        changedFields = Object.keys(changes); summary = 'Case responsibility, progress and recorded promises saved. No refund or credit was executed.'
        detail = { beforeStatus: old?.status || null, afterStatus: status }
      } else if (input.action === 'post_ledger') {
        requireVersion(order!.version, input.expectedVersion)
        entityId = await entry({ ...input, amount: operationsCents(input.amount) }); entityType = 'ledger_entry'; version = Number(order!.version || 0) + 1
        changedFields = ['recordedEvidence']; summary = 'Financial evidence recorded once in the order ledger. No payment was executed.'
      } else if (input.action === 'record_po_payment') {
        const po = await poRow(client, person, input.purchaseOrderId)
        requireVersion(po.version, input.expectedVersion)
        supplierId = String(po.supplier_id)
        const supplier = await supplierRow(client, person, supplierId)
        const amount = operationsCents(input.amount), refunded = cents(po.refunded_cents), charged = cents(po.charged_cents)
        if (input.kind === 'charge' && (supplier.status === 'dnc' || ['draft', 'cancelled'].includes(String(po.status)) || ['cancelled', 'refunded'].includes(text(order!.status)))) invalid('New charges require an active source order, unrestricted supplier and a sent, confirmed or received purchase order.')
        if (input.kind === 'refund' && amount > charged - refunded) invalid('The received supplier refund exceeds the recorded net purchase charges. Record or correct the purchase evidence first.')
        const entryId = await entry({ ...input, amount, category: input.kind === 'refund' ? 'yard_refund' : input.costCategory || 'cost_price', poId: String(po.id) })
        version = Number(po.version) + 1; entityId = String(po.id); entityType = 'purchase_order'
        await client.query('UPDATE public.order_ops_purchase_orders SET version=$2,updated_at=$3 WHERE id=$1', [entityId, version, timestamp])
        changedFields = ['recordedEvidence']; summary = input.kind === 'refund' ? 'Received supplier refund evidence recorded; no provider transfer executed.' : 'Supplier charge evidence recorded; no provider transfer executed.'
        detail = { entryId, category: input.kind === 'refund' ? 'yard_refund' : input.costCategory || 'cost_price' }
      } else if (input.action === 'record_case_entry') {
        const item = await caseRow(client, person, input.caseId)
        requireVersion(item.version, input.expectedVersion)
        if (!financeKinds.includes(String(item.kind))) forbid()
        if (!['approved', 'partially_settled'].includes(String(item.status))) invalid('Approve this case before recording a settlement or closing its remaining balance.')
        const amount = operationsCents(input.amount), consumed = cents(item.settled_cents) + cents(item.written_off_cents), expected = cents(item.expected_cents)
        if (amount > expected - consumed) invalid('This entry exceeds the case’s remaining balance.')
        if (input.kind === 'write_off' && input.note.length < 5) invalid('Explain why the unrecovered balance is being closed.')
        supplierId = nullable(item.supplier_id)
        const category = input.kind === 'write_off' ? 'case_write_off' : item.kind === 'supplier_recovery' ? 'yard_refund' : item.kind === 'store_credit' ? 'store_credit_redemption' : 'customer_refund_dispute'
        const poId = category === 'yard_refund' ? nullable(item.po_id) : null
        if (poId) {
          const po = await poRow(client, person, poId)
          if (amount > cents(po.charged_cents) - cents(po.refunded_cents)) invalid('This recovery exceeds the linked purchase order’s recorded unrefunded charges.')
          await client.query('UPDATE public.order_ops_purchase_orders SET version=version+1,updated_at=$2 WHERE id=$1', [poId, timestamp])
        }
        const entryId = await entry({ ...input, amount, category, poId, caseId: String(item.id) })
        const status = consumed + amount === expected ? 'settled' : 'partially_settled'
        entityId = String(item.id); entityType = 'case'; version = Number(item.version) + 1
        await client.query('UPDATE public.order_ops_cases SET status=$2,version=$3,updated_at=$4 WHERE id=$1', [entityId, status, version, timestamp])
        changedFields = ['recordedEvidence', 'status']; summary = input.kind === 'write_off' ? 'Unrecovered case balance closed by recorded evidence; no duplicate expense added.' : 'Settlement evidence recorded and outstanding balance recalculated. No provider payment or credit was executed.'
        detail = { entryId, beforeStatus: item.status, afterStatus: status }
      } else if (input.action === 'reverse_entry') {
        requireVersion(order!.version, input.expectedVersion)
        const old = (await client.query('SELECT e.*,r.id AS reversed_by_id FROM public.order_ops_entries e LEFT JOIN public.order_ops_entries r ON r.reverses_id=e.id WHERE e.id=$1 AND e.order_id=$2 FOR UPDATE OF e', [input.entryId, orderId])).rows[0]
        if (!old) notFound()
        if (old.reverses_id || old.reversed_by_id) invalid('Only an unreversed original entry can be corrected. Reversals cannot themselves be reversed.')
        if (old.po_id) {
          const po = await poRow(client, person, String(old.po_id)), amount = cents(old.amount_cents)
          const charged = cents(po.charged_cents) - (old.category === 'yard_refund' ? BigInt(0) : amount), refunded = cents(po.refunded_cents) - (old.category === 'yard_refund' ? amount : BigInt(0))
          if (refunded > charged) invalid('Reverse the linked refund evidence before reversing the purchase charge it depends on.')
          await client.query('UPDATE public.order_ops_purchase_orders SET version=version+1,updated_at=$2 WHERE id=$1', [po.id, timestamp])
        }
        if (old.case_id) {
          const item = await caseRow(client, person, String(old.case_id)), consumed = cents(item.settled_cents) + cents(item.written_off_cents) - cents(old.amount_cents)
          await client.query('UPDATE public.order_ops_cases SET status=$2,version=version+1,updated_at=$3 WHERE id=$1', [item.id, consumed > BigInt(0) ? 'partially_settled' : 'approved', timestamp])
        }
        entityId = await entry({ ...input, amount: cents(old.amount_cents), category: String(old.category), poId: nullable(old.po_id), caseId: nullable(old.case_id), reversesId: String(old.id) }); entityType = 'ledger_entry'; version = Number(order!.version || 0) + 1
        changedFields = ['reversalEvidence']; summary = 'Correction recorded as an immutable matching reversal; original evidence preserved.'
        detail = { reversesId: old.id }
      }
      if (orderId) await client.query('UPDATE public.order_ops_orders SET version=$2,updated_at=$3 WHERE order_id=$1', [orderId, Number(order!.version || 0) + 1, timestamp])
      const receipt: OperationsReceipt = { success: true, requestId: input.requestId, action: input.action, entityId, orderId, supplierId, version, duplicate: false, message: summary }
      await client.query(`INSERT INTO public.order_ops_events(id,request_id,order_id,supplier_id,entity_type,entity_id,actor_id,actor_name,actor_role,action,summary,changed_fields,detail_json,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,$14)`, [randomUUID(), input.requestId, orderId, supplierId, entityType, entityId, person.id, person.name, actorDto(person).role, input.action, summary, JSON.stringify(changedFields), JSON.stringify({ ...detail, version }), timestamp])
      await client.query('INSERT INTO public.order_ops_requests(id,actor_id,payload_hash,order_id,supplier_id,receipt_json,created_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7)', [input.requestId, person.id, payloadHash, orderId, supplierId, JSON.stringify(receipt), timestamp])
      committing = true; await client.query('COMMIT'); began = false
      return receipt
    } catch (error) {
      if (committing) { discard = true; throw new OrderOperationsError('The save result could not be confirmed. Retry the exact same request; its request ID prevents duplicate entries.', 503, 'OPERATIONS_SAVE_UNCERTAIN') }
      if (began && client) { try { await client.query('ROLLBACK') } catch { discard = true } }
      return fail(error)
    } finally { client?.release(discard) }
  }
  async function requireOrderOperationsAccess() { return actorDto(await actor()) }

  return { requireOrderOperationsAccess, getOrderOperationsDetail, getOrderOperationsIndex, mutateOrderOperations }
}

export const { requireOrderOperationsAccess, getOrderOperationsDetail, getOrderOperationsIndex, mutateOrderOperations } = createOrderOperationsService({ database: pool, admin: getAdminSession, staff: getStaffSession })
