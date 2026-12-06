'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, ArrowUpRight, ClipboardList, FilePenLine, Plus, RefreshCw } from 'lucide-react'
import { AssistantPanel } from '@/components/admin/assistant-panel'
import { RecordWorkPanel } from '@/components/admin/record-work-panel'
import { ShipmentForm } from '@/components/admin/shipment-form'
import {
  OPERATIONS_CATEGORY_LABELS, operationsCents, type OperationsCase, type OperationsLedgerEntry, type OperationsOrder,
  type OperationsPurchaseOrder, type OperationsSupplier, type OrderOperationsDetail,
} from '@/lib/order-operations-policy'
import type { StaffRole } from '@/lib/staff-auth'
import { canEditOperationsField, caseColumns, purchaseOrderColumns, recordCellTarget, staffName } from './columns'
import { ORDER_RECORD_TABS, orderRecordHref, parseRecordQuery, recordLocationQuery, type OrderRecordLocation } from './filters'
import { CaseForm, FinancialEntryForm, OrderProfileForm, PurchaseOrderForm, SupplierForm, type FinancialEditor, type FormContext } from './forms'
import { isOperationsReceipt } from './order-desk'
import { useReviewedOperation } from './reviewed-operation'
import { buttonClass, DataTable, DetailFields, displayValue, friendly, Loading, money, Notice, OperationsRequestError, operationsRequest, primaryButtonClass, StatusBadge, tabKeyNavigation, when, type DeskColumn } from './shared'

type Editor = { kind: 'order' } | { kind: 'supplier'; supplier: OperationsSupplier | null } | { kind: 'po'; po: OperationsPurchaseOrder | null } | { kind: 'case'; caseRecord: OperationsCase | null } | FinancialEditor
type ActiveEditor = Editor & { focusField?: string }
function positive(value: string) { try { return operationsCents(value) > BigInt(0) } catch { return false } }
function productLink(item: OperationsOrder['items'][number]) {
  const path = 'productPath' in item && typeof item.productPath === 'string' ? item.productPath : null
  return path && /^\/(?:admin\/products|staff\/catalog)\/[a-z0-9-]+\/[a-z0-9-]+$/.test(path) ? path : null
}
export function isOperationsDetail(value: unknown, orderId: string): value is OrderOperationsDetail {
  if (!value || typeof value !== 'object') return false
  const data = value as OrderOperationsDetail
  return data.order?.id === orderId && Array.isArray(data.order.items) && Array.isArray(data.order.allowedActions)
    && ['suppliers', 'purchaseOrders', 'cases', 'ledger', 'events', 'staff'].every(key => Array.isArray(data[key as keyof OrderOperationsDetail]))
    && Boolean(data.actor && data.permissions && data.limits && data.truncated) && typeof data.checkedAt === 'string'
}

/** URL intent opens only an exact returned entity and its permitted existing form. */
export function requestedRecordEditor(detail: OrderOperationsDetail, location: OrderRecordLocation): ActiveEditor | null {
  if (!location.edit) return null
  const row = location.edit === 'order' ? detail.order
    : location.edit === 'po' ? detail.purchaseOrders.find(item => item.id === location.poId)
      : location.edit === 'case' ? detail.cases.find(item => item.id === location.caseId)
        : detail.suppliers.find(item => item.id === location.supplierId)
  if (!row || !canEditOperationsField(location.edit, location.field, detail.permissions, row)) return null
  const focusField = location.field
  return location.edit === 'order' ? { kind: 'order', focusField }
    : location.edit === 'po' ? { kind: 'po', po: row as OperationsPurchaseOrder, focusField }
      : location.edit === 'case' ? { kind: 'case', caseRecord: row as OperationsCase, focusField }
        : { kind: 'supplier', supplier: row as OperationsSupplier, focusField }
}

function Section({ id, title, description, action, children }: { id: string; title: string; description?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return <section id={`record-panel-${id}`} role="tabpanel" aria-labelledby={`record-tab-${id}`} tabIndex={0} className="scroll-mt-6 space-y-4 rounded-2xl border border-border bg-card p-4 focus-visible:outline-2 focus-visible:outline-primary sm:p-6"><header className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-bold">{title}</h2>{description ? <p className="mt-2 max-w-4xl text-sm leading-6 text-muted-foreground">{description}</p> : null}</div>{action}</header>{children}</section>
}
function LimitNote({ truncated, limit, label }: { truncated: boolean; limit: number; label: string }) {
  return <p className="text-[11px] leading-5 text-muted-foreground">{truncated ? `More ${label} exist. This detail includes up to ${limit}; use the platform index for the complete permitted search.` : `This detail is limited to ${limit} ${label} per request.`}</p>
}

export function OrderOperationsRecord({ mode, staffRole, orderId }: { mode: 'admin' | 'staff'; staffRole?: StaffRole; orderId: string }) {
  const router = useRouter()
  const query = useSearchParams()
  const queryKey = query.toString()
  const [snapshot, setDetail] = useState<OrderOperationsDetail | null>(null)
  const detail = snapshot?.order.id === orderId ? snapshot : null
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<ActiveEditor | null>(null)
  const [location, setLocation] = useState<OrderRecordLocation>(parseRecordQuery(query) ?? { section: 'overview' })
  const [selectionError, setSelectionError] = useState('')
  const [selectedUnit, setSelectedUnit] = useState<number | null>(null)
  const sequence = useRef(0)
  const request = useRef<AbortController | null>(null)
  const navigationLocked = useRef(false)
  const activeLocation = useRef(location)
  const consumedEdit = useRef('')
  const base = mode === 'admin' ? '/admin/order-operations' : '/staff/operations'

  const load = useCallback(async () => {
    const current = ++sequence.current
    request.current?.abort()
    const controller = new AbortController(); request.current = controller
    setLoading(true); setError('')
    try {
      const data = await operationsRequest(`/api/order-operations?${new URLSearchParams({ orderId })}`, { signal: controller.signal })
      if (!isOperationsDetail(data, orderId)) throw new Error('The exact order record could not be verified. No editable data was substituted.')
      if (sequence.current === current && !controller.signal.aborted) setDetail(data)
    } catch (cause) {
      if (sequence.current === current && !controller.signal.aborted) {
        if (cause instanceof OperationsRequestError && [401, 403, 404].includes(cause.status)) setDetail(null)
        setError(cause instanceof Error ? cause.message : 'The order record is unavailable.')
      }
    } finally { if (sequence.current === current && !controller.signal.aborted) setLoading(false) }
  }, [orderId])

  useEffect(() => { setEditor(null); setSelectedUnit(null); consumedEdit.current = ''; void load(); return () => request.current?.abort() }, [load])

  function finishEditing() {
    const { edit: _edit, field: _field, ...next } = location
    void _edit; void _field
    setEditor(null); consumedEdit.current = ''; setLocation(next)
    router.replace(orderRecordHref(base, orderId, next), { scroll: false })
  }

  const mutation = useReviewedOperation({
    endpoint: '/api/order-operations', validateReceipt: isOperationsReceipt,
    onSaved: async result => { setNotice(`${result.message}${result.duplicate ? ' This confirms the original request; no duplicate was created.' : ''}`); finishEditing(); await load() },
    onReload: async () => { finishEditing(); await load() },
  })
  useEffect(() => { activeLocation.current = location; navigationLocked.current = Boolean(editor) || mutation.pending }, [location, editor, mutation.pending])

  useEffect(() => {
    function syncLocation() {
      const next = parseRecordQuery(new URLSearchParams(queryKey), window.location.hash)
      if (!next) { setSelectionError('This record link contains an invalid or repeated selection. No editor was opened. Choose a record tab to continue.'); return }
      if (navigationLocked.current && recordLocationQuery(next) !== recordLocationQuery(activeLocation.current)) {
        setNotice('Finish or cancel the open form before changing the record tab. Unsaved values have been preserved.')
        router.replace(orderRecordHref(base, orderId, activeLocation.current), { scroll: false }); return
      }
      setSelectionError(''); setLocation(next)
    }
    syncLocation()
    window.addEventListener('hashchange', syncLocation)
    return () => window.removeEventListener('hashchange', syncLocation)
  }, [queryKey, router, base, orderId])

  useEffect(() => {
    if (!location.edit || !detail || loading || error || editor || mutation.pending) return
    const key = recordLocationQuery(location)
    if (consumedEdit.current === key) return
    consumedEdit.current = key
    const requested = requestedRecordEditor(detail, location)
    if (requested) setEditor(requested)
    else setSelectionError('The requested field is read only for your account, or the exact record was not returned in this permitted response. No editable record was substituted.')
  }, [location, detail, loading, error, editor, mutation.pending])

  const blocked = loading || Boolean(error) || mutation.pending
  const order = detail?.order
  const permissions = detail?.permissions
  const canOpenEditor = !blocked && !editor
  const context: FormContext | null = detail ? { actor: detail.actor, permissions: detail.permissions, staff: detail.staff, suppliers: detail.suppliers, order: detail.order, purchaseOrders: detail.purchaseOrders } : null
  function open(next: ActiveEditor) { if (canOpenEditor) { setNotice(''); mutation.clearReceipt(); setEditor(next) } }
  function navigate(next: OrderRecordLocation) {
    if (editor || mutation.pending) return
    setSelectionError(''); consumedEdit.current = ''; setLocation(next)
    router.push(orderRecordHref(base, orderId, next), { scroll: false })
  }
  const hasCustomerWorkAccess = mode === 'admin' || staffRole === 'sales_agent' || staffRole === 'support_team'
  const formProps = context ? { context, disabled: blocked, onReview: mutation.prepare, onCancel: finishEditing, focusField: editor?.focusField } : null
  const selectedPo = location.poId ? detail?.purchaseOrders.find(item => item.id === location.poId) : undefined
  const selectedCase = location.caseId ? detail?.cases.find(item => item.id === location.caseId) : undefined
  const selectedSupplier = location.supplierId ? detail?.suppliers.find(item => item.id === location.supplierId) : undefined
  const selectedEntry = location.entryId ? detail?.ledger.find(item => item.id === location.entryId) : undefined
  const financialColumns: DeskColumn<OperationsLedgerEntry>[] = [
    { key: 'occurredOn', label: 'Action date', value: row => row.occurredOn }, { key: 'reference', label: 'Evidence reference', value: row => row.reference },
    { key: 'category', label: 'Ledger category', value: row => OPERATIONS_CATEGORY_LABELS[row.category] }, { key: 'amount', label: 'Recorded amount', value: row => money(row.amount) },
    { key: 'direction', label: 'Entry state', value: row => row.reversedById ? 'Reversed by a later entry' : row.direction === 'reversal' ? 'Correction reversal' : 'Posted' },
    { key: 'purchaseOrderId', label: 'Related PO', value: row => row.purchaseOrderId }, { key: 'caseId', label: 'Related case', value: row => row.caseId },
    { key: 'actor', label: 'Recorded by', value: row => row.actorName }, { key: 'createdAt', label: 'Server recorded time', value: row => row.createdAt, render: row => when(row.createdAt) },
    { key: 'note', label: 'Evidence note', value: row => row.note },
    { key: 'reversal', label: 'Correction', interactive: true, value: row => row.reversedById ?? row.reversesId, render: row => row.reversedById ? <button type="button" disabled={blocked || Boolean(editor)} onClick={() => navigate({ section: 'financials', entryId: row.reversedById! })} className={buttonClass}>Open preserved reversal</button> : row.direction === 'reversal' && row.reversesId ? <button type="button" disabled={blocked || Boolean(editor)} onClick={() => navigate({ section: 'financials', entryId: row.reversesId! })} className={buttonClass}>Open original entry</button> : permissions?.canReverseLedger && row.allowedActions.includes('reverse_entry') ? <button type="button" disabled={!canOpenEditor} onClick={() => open({ kind: 'reverse', entry: row })} className={buttonClass}>Review reversal</button> : <button type="button" disabled={blocked || Boolean(editor)} onClick={() => navigate({ section: 'financials', entryId: row.id })} className={buttonClass}>Open read-only entry</button> },
  ]

  return <div className="mx-auto w-full min-w-0 max-w-[1600px] space-y-6 p-4 sm:p-6 lg:p-8">
    <div className="flex flex-wrap items-center justify-between gap-3"><Link href={base} className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"><ArrowLeft className="size-4" aria-hidden="true" />Back to order desk</Link><button type="button" disabled={loading || Boolean(editor) || mutation.pending} onClick={() => void load()} className={buttonClass}><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh saved record</button></div>
    {error ? <Notice error>{error}{detail ? <p className="mt-2">The following values are from the last verified snapshot at {when(detail.checkedAt)}. Editing is disabled until the current record can be checked.</p> : null}<button type="button" className={`${buttonClass} mt-3`} disabled={loading || Boolean(editor) || mutation.pending} onClick={() => void load()}>Retry exact order</button></Notice> : null}
    {loading && !detail ? <Loading>Loading the exact order, responsibilities and recorded activity…</Loading> : null}
    {detail && order && permissions ? <>
      <header className="rounded-2xl border border-border bg-card p-5 sm:p-7"><div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">AUAPW · Unified order record</p><h1 className="mt-3 break-words text-3xl font-bold tracking-tight">{order.orderNumber}</h1><p className="mt-2 text-sm text-muted-foreground">{order.customerName || 'Customer name not available in this view'} · Created {when(order.createdAt)}</p></div><div className="flex flex-wrap items-center gap-2"><StatusBadge value={order.status} /><span className="rounded-full border border-border px-3 py-1 text-xs">{detail.actor.allAccess ? 'All access' : 'Assigned work only'}</span>{permissions.canEditOrder && order.allowedActions.includes('save_order') ? <button type="button" disabled={!canOpenEditor} onClick={() => open({ kind: 'order' })} className={primaryButtonClass}><FilePenLine className="size-4" aria-hidden="true" />Edit order profile</button> : null}</div></div>
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
          ['Source order total', money(order.sourceTotal)], ['Recorded selling price', money(order.sellingPrice)], ['Final gross profit', detail.financials ? detail.financials.finalGp === null ? 'Purchase cost needed' : money(detail.financials.finalGp) : permissions.canViewFinancials ? 'Unavailable' : 'Restricted'], ['Operations version', String(order.version)],
        ].map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-muted/20 p-4"><p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums">{value}</p></div>)}</div>
        <p className="mt-4 text-xs leading-5 text-muted-foreground">Checked {when(detail.checkedAt)} · Acting as {detail.actor.name}, {friendly(detail.actor.role)}. Source order status, recorded invoice status, case outcomes and provider payment results remain distinct.</p>
      </header>

      <nav role="tablist" aria-label="Order record sections" onKeyDown={tabKeyNavigation} className="flex flex-wrap gap-2 rounded-xl border border-border bg-muted/20 p-2">{ORDER_RECORD_TABS.map(tab => <button key={tab.key} type="button" role="tab" id={`record-tab-${tab.key}`} aria-controls={`record-panel-${tab.key}`} aria-selected={location.section === tab.key} tabIndex={location.section === tab.key ? 0 : -1} disabled={Boolean(editor) || mutation.pending} onClick={() => navigate({ section: tab.key })} className={`${buttonClass} ${location.section === tab.key ? 'border-primary bg-primary text-primary-foreground hover:bg-primary/90' : ''}`}>{tab.label}</button>)}</nav>
      {ORDER_RECORD_TABS.filter(tab => tab.key !== location.section).map(tab => <div key={tab.key} hidden role="tabpanel" id={`record-panel-${tab.key}`} aria-labelledby={`record-tab-${tab.key}`} />)}
      {editor ? <p role="status" className="text-sm text-muted-foreground">Record tabs are paused while this form is open. Cancel editing or complete the reviewed save to continue.</p> : null}
      {selectionError ? <Notice error>{selectionError}</Notice> : null}
      {location.poId && !selectedPo ? <Notice>The exact purchase order {location.poId} was not returned in this permitted response. It may be outside the response limit or your current access. No other PO has been selected.</Notice> : null}
      {location.caseId && !selectedCase ? <Notice>The exact case {location.caseId} was not returned in this permitted response. It may be outside the response limit or your current access. No other case has been selected.</Notice> : null}
      {location.supplierId && !selectedSupplier ? <Notice>The exact supplier {location.supplierId} was not returned in the permitted supplier options. No other supplier has been selected.</Notice> : null}
      {location.entryId && !selectedEntry ? <Notice>The exact ledger entry {location.entryId} was not returned in this permitted response. No other entry has been selected.</Notice> : null}
      {notice ? <Notice>{notice}</Notice> : mutation.receiptView}
      {editor && context ? <>
        {editor.kind === 'order' ? <OrderProfileForm {...formProps!} order={order} /> : editor.kind === 'supplier' ? <SupplierForm {...formProps!} supplier={editor.supplier} /> : editor.kind === 'po' ? <PurchaseOrderForm {...formProps!} order={order} purchaseOrder={editor.po} /> : editor.kind === 'case' ? <CaseForm {...formProps!} order={order} caseRecord={editor.caseRecord} /> : <FinancialEntryForm {...formProps!} order={order} editor={editor} />}
      </> : null}

      {location.section === 'overview' ? <Section id="overview" title="Customer, delivery and exact units" description="Source customer, checkout, identifiers and source status are read only here. Confirm vehicle fitment and unit evidence before making a new promise." action={mode === 'admin' ? <Link href={`/admin/orders?recordId=${encodeURIComponent(order.id)}`} className={buttonClass}>Open source order<ArrowUpRight className="size-4" aria-hidden="true" /></Link> : undefined}>
        <DetailFields items={[{ label: 'Order ID · read only', value: order.id }, { label: 'Order reference · read only', value: order.orderNumber }, { label: 'Customer', value: order.customerName || 'Not available in this view' }, { label: 'Email', value: order.customerEmail || 'Not available in this view' }, { label: 'Phone', value: order.customerPhone || 'Not available in this view' }, { label: 'Shipping address', value: order.shippingAddress || 'Not recorded' }, { label: 'Billing address', value: order.billingAddress || 'Not available in this view' }, { label: 'Address type', value: order.addressType ? friendly(order.addressType) : 'Not recorded' }, { label: 'Liftgate requirement', value: displayValue(order.liftgateRequired) }, { label: 'Source order state', value: <StatusBadge value={order.status} /> }, { label: 'Selling-price basis', value: friendly(order.sellingPriceSource) }]} />
        <DataTable label="Exact recorded order parts" rows={order.items.map((item, index) => ({ ...item, line: index }))} columns={[
          { key: 'name', label: 'Recorded part', value: item => item.name }, { key: 'productId', label: 'Recorded product ID', value: item => item.productId },
          { key: 'quantity', label: 'Recorded quantity', value: item => item.quantity }, { key: 'unitPrice', label: 'Recorded unit price', value: item => money(item.unitPrice) },
        ]} rowKey={item => String(item.line)} cellAction={item => ({ onOpen: () => setSelectedUnit(item.line), label: `Open recorded line ${item.line + 1} for ${order.orderNumber}`, readOnly: true })} selectedRow={selectedUnit === null ? undefined : String(selectedUnit)} disabled={blocked || Boolean(editor)} empty="No order line items were returned." />
        {selectedUnit !== null && order.items[selectedUnit] ? <section aria-label="Exact recorded unit" className="space-y-4 rounded-xl border border-primary/20 bg-primary/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Recorded unit · line {selectedUnit + 1}</h3><button type="button" className={buttonClass} onClick={() => setSelectedUnit(null)}>Close unit details</button></div><p className="text-sm text-muted-foreground">The recorded order line is read only. Editing a current catalog product does not change this historical order line.</p><DetailFields items={[{ label: 'Part', value: order.items[selectedUnit].name }, { label: 'Recorded product ID', value: order.items[selectedUnit].productId }, { label: 'Quantity', value: order.items[selectedUnit].quantity }, { label: 'Recorded unit price', value: money(order.items[selectedUnit].unitPrice) }]} />{productLink(order.items[selectedUnit]) ? <Link href={productLink(order.items[selectedUnit])!} className={buttonClass}>Open verified internal product<ArrowUpRight className="size-4" aria-hidden="true" /></Link> : <p className="text-sm text-muted-foreground">No verified internal product link was recorded for this line.</p>}</section> : null}
        {order.itemsOmitted ? <Notice>{order.itemsOmitted} additional line items are outside this record response limit. Review the source order before making decisions about omitted units.</Notice> : null}
      </Section> : null}

      {location.section === 'responsibilities' ? <Section id="responsibilities" title="Team responsibilities and recorded promises">
        <DetailFields items={[{ label: 'Sales agent', value: staffName(order.salesOwnerId, detail.staff) }, { label: 'Invoice entry agent', value: staffName(order.invoiceAuthorId, detail.staff) }, { label: 'Handling agent', value: staffName(order.handlerId, detail.staff) }, { label: 'Buyer', value: staffName(order.buyerId, detail.staff) }, { label: 'Finance owner', value: staffName(order.financeOwnerId, detail.staff) }, { label: 'Recorded sale date', value: order.saleDate || 'Not recorded' }, { label: 'Recorded invoice status', value: <StatusBadge value={order.invoiceStatus} /> }, { label: 'Promised mileage', value: order.promisedMileage === null ? 'Not recorded' : `${order.promisedMileage.toLocaleString()} miles` }, { label: 'Warranty terms promised', value: order.warrantyTerms || 'Not recorded — verify the written order terms' }, { label: 'Unit identifiers / evidence', value: order.promiseNotes || 'No promise evidence available in this view' }, { label: 'Operations last updated', value: when(order.updatedAt) }]} />
      </Section> : null}

      {location.section === 'purchase-orders' ? <Section id="purchase-orders" title="Buying and purchase orders" description="Supplier instructions, yard charges, refunds received and responsible buyer remain attached to this exact order." action={permissions.canViewPurchaseOrders ? <div className="flex flex-wrap gap-2">{permissions.canManageSuppliers ? <button type="button" disabled={!canOpenEditor} onClick={() => open({ kind: 'supplier', supplier: null })} className={buttonClass}><Plus className="size-4" aria-hidden="true" />Add supplier</button> : null}{permissions.canManagePurchaseOrders ? <button type="button" disabled={!canOpenEditor} onClick={() => open({ kind: 'po', po: null })} className={primaryButtonClass}><Plus className="size-4" aria-hidden="true" />Create PO</button> : null}</div> : undefined}>
        {permissions.canViewSuppliers && selectedSupplier ? <section aria-label="Exact supplier details" className="space-y-4 rounded-xl border border-primary/30 bg-primary/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Supplier · {selectedSupplier.name}</h3><div className="flex gap-2">{canEditOperationsField('supplier', undefined, permissions, selectedSupplier) ? <button type="button" disabled={!canOpenEditor} onClick={() => navigate({ section: 'purchase-orders', supplierId: selectedSupplier.id, edit: 'supplier' })} className={primaryButtonClass}>Edit supplier details</button> : null}<button type="button" disabled={Boolean(editor) || mutation.pending} onClick={() => navigate({ section: 'purchase-orders' })} className={buttonClass}>Close supplier details</button></div></div><p className="text-sm text-muted-foreground">Read-only saved supplier view. Supplier IDs, versions and recorded times cannot be edited.</p><DetailFields items={[{ label: 'Supplier ID · read only', value: selectedSupplier.id }, { label: 'Status', value: <StatusBadge value={selectedSupplier.status} /> }, { label: 'DNC reason', value: selectedSupplier.restrictionReason || 'None recorded' }, { label: 'Buying owner', value: staffName(selectedSupplier.ownerId, detail.staff) }, { label: 'Phone', value: selectedSupplier.phone || '—' }, { label: 'Email', value: selectedSupplier.email || '—' }, { label: 'Address', value: selectedSupplier.address || '—' }, { label: 'Notes', value: selectedSupplier.notes || 'None recorded' }, { label: 'Version · read only', value: selectedSupplier.version }, { label: 'Created · read only', value: when(selectedSupplier.createdAt) }, { label: 'Updated · read only', value: when(selectedSupplier.updatedAt) }]} /></section> : null}
        {location.poId ? <div className="space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Exact purchase order · {selectedPo?.reference || location.poId}</h3><button type="button" disabled={Boolean(editor) || mutation.pending} onClick={() => navigate({ section: 'purchase-orders' })} className={buttonClass}>Show all POs for this order</button></div>{selectedPo ? <DetailFields items={purchaseOrderColumns(detail.staff).map(column => ({ label: `${column.label}${recordCellTarget('po', column.key, selectedPo, permissions).readOnly ? ' · read only' : ''}`, value: column.render ? column.render(selectedPo) : displayValue(column.value(selectedPo)) }))} /> : null}</div> : null}
        {permissions.canViewPurchaseOrders ? <><DataTable label="Purchase orders for this order" rows={location.poId ? selectedPo ? [selectedPo] : [] : detail.purchaseOrders} columns={[...purchaseOrderColumns(detail.staff), { key: 'actions', label: 'Permitted actions', interactive: true, value: row => row.allowedActions.join(', '), render: po => <div className="flex min-w-48 flex-col gap-2">{permissions.canManagePurchaseOrders && po.allowedActions.includes('save_po') ? <button type="button" disabled={!canOpenEditor} onClick={() => open({ kind: 'po', po })} className={buttonClass}>Review PO changes</button> : null}{permissions.canRecordPurchases && po.allowedActions.includes('record_po_payment') ? <><button type="button" disabled={!canOpenEditor || po.supplierStatus === 'dnc' || po.status === 'cancelled'} onClick={() => open({ kind: 'po_payment', po, paymentKind: 'charge' })} className={buttonClass}>Record existing charge</button><button type="button" disabled={!canOpenEditor || !positive(po.chargedAmount)} onClick={() => open({ kind: 'po_payment', po, paymentKind: 'refund' })} className={buttonClass}>Record refund received</button></> : null}{po.supplierStatus === 'dnc' ? <p className="text-xs text-destructive">DNC yard · new purchasing blocked</p> : null}</div> }]} rowKey={po => po.id} selectedRow={location.poId} cellAction={(row, column) => { const target = recordCellTarget('po', column.key, row, permissions); return { onOpen: () => navigate(target), readOnly: target.readOnly, label: `${target.edit ? 'Edit' : 'Open'} ${column.label} for purchase order ${row.reference || row.id}` } }} empty="No permitted purchase orders are recorded for this order." exportName={`auapw-${order.orderNumber}-purchase-orders.csv`} disabled={blocked || Boolean(editor)} /><LimitNote label="purchase orders" limit={detail.limits.purchaseOrders} truncated={detail.truncated.purchaseOrders} /><LimitNote label="supplier options" limit={detail.limits.suppliers} truncated={detail.truncated.suppliers} /></> : <Notice>Purchase-order and supplier details are restricted for this account. The buyer and finance owner are shown in the responsibility section.</Notice>}
      </Section> : null}

      {location.section === 'cases' ? <Section id="cases" title="Customer cases, supplier recoveries and credit" description="Each issue has its own owner, promised date, evidence and balance. Partial settlements preserve the remaining amount." action={permissions.canManageCases && permissions.allowedCaseTypes.length ? <button type="button" disabled={!canOpenEditor} onClick={() => open({ kind: 'case', caseRecord: null })} className={primaryButtonClass}><Plus className="size-4" aria-hidden="true" />Open a case</button> : undefined}>
        {location.caseId ? <div className="space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">Exact case · {selectedCase?.title || location.caseId}</h3><button type="button" disabled={Boolean(editor) || mutation.pending} onClick={() => navigate({ section: 'cases' })} className={buttonClass}>Show all cases for this order</button></div>{selectedCase ? <DetailFields items={caseColumns(detail.staff).map(column => ({ label: `${column.label}${recordCellTarget('case', column.key, selectedCase, permissions).readOnly ? ' · read only' : ''}`, value: column.render ? column.render(selectedCase) : displayValue(column.value(selectedCase)) }))} /> : null}</div> : null}
        <DataTable label="Cases attached to this order" rows={location.caseId ? selectedCase ? [selectedCase] : [] : detail.cases} columns={[...caseColumns(detail.staff), { key: 'actions', label: 'Permitted actions', interactive: true, value: row => row.allowedActions.join(', '), render: item => <div className="flex min-w-52 flex-col gap-2">{permissions.canManageCases && item.allowedActions.includes('save_case') ? <button type="button" disabled={!canOpenEditor} onClick={() => open({ kind: 'case', caseRecord: item })} className={buttonClass}>Review case changes</button> : null}{permissions.canRecordSettlements && item.allowedActions.includes('record_case_entry') ? <><button type="button" disabled={!canOpenEditor || !positive(item.balanceAmount)} onClick={() => open({ kind: 'case_entry', caseRecord: item, entryKind: 'settlement' })} className={buttonClass}>{item.kind === 'store_credit' ? 'Record credit redemption' : 'Record existing settlement'}</button><button type="button" disabled={!canOpenEditor || !positive(item.balanceAmount)} onClick={() => open({ kind: 'case_entry', caseRecord: item, entryKind: 'write_off' })} className={buttonClass}>Record unrecovered balance</button></> : null}</div> }]} rowKey={item => item.id} selectedRow={location.caseId} cellAction={(row, column) => { const target = recordCellTarget('case', column.key, row, permissions); return { onOpen: () => navigate(target), readOnly: target.readOnly, label: `${target.edit ? 'Edit' : 'Open'} ${column.label} for case ${row.title}` } }} empty="No permitted cases have been recorded for this order." exportName={`auapw-${order.orderNumber}-cases.csv`} disabled={blocked || Boolean(editor)} />
        <LimitNote label="cases" limit={detail.limits.cases} truncated={detail.truncated.cases} />
        <p className="text-xs leading-5 text-muted-foreground">Store credit balance is available credit, not money refunded. Closing an unrecovered case balance and recording an additional financial loss are separate ledger categories.</p>
      </Section> : null}

      {location.section === 'financials' ? <Section id="financials" title="Exact recorded ledger and gross profit" description="Amounts are recorded in USD. The ledger represents evidenced history; it does not execute card charges, bank payments or provider refunds." action={permissions.canPostLedger && order.allowedActions.includes('post_ledger') ? <button type="button" disabled={!canOpenEditor} onClick={() => open({ kind: 'ledger' })} className={primaryButtonClass}><Plus className="size-4" aria-hidden="true" />Record separate ledger entry</button> : undefined}>
        {detail.financials ? <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
            ['Selling price', detail.financials.sellingPrice], ['Purchase cost', detail.financials.costPrice], ['Own shipping', detail.financials.ownShipping], ['Additional shipping', detail.financials.additionalShipping], ['Total buy', detail.financials.totalBuy], ['Gross profit before cases', detail.financials.gp], ['Customer refund / dispute loss', detail.financials.customerRefundDispute], ['Return shipment', detail.financials.returnShipment], ['Replacement buy', detail.financials.replacementBuy], ['Replacement shipment', detail.financials.replacementShipment], ['Supplier refund received', detail.financials.yardRefund], ['Final gross profit', detail.financials.finalGp], ['Additional loss', detail.financials.writeOff], ['After additional loss', detail.financials.afterWriteOff],
          ].map(([label, value]) => <div key={label} className={`rounded-xl border p-3 ${label?.includes('profit') || label === 'After additional loss' ? 'border-primary/30 bg-primary/5' : 'border-border'}`}><p className="text-[11px] font-semibold text-muted-foreground">{label}</p><p className="mt-2 text-lg font-semibold tabular-nums">{value === null ? 'Not calculated' : money(value)}</p></div>)}</div><p className="text-sm leading-6 text-muted-foreground">{detail.financials.note}</p>{!detail.financials.hasRecordedCosts ? <Notice>Purchase costs have not been recorded. Gross profit is not calculated from an assumed zero cost.</Notice> : null}
        </> : <Notice>{permissions.canViewFinancials ? 'A verified financial breakdown was not returned for this order.' : 'Full-order cost and gross-profit totals are restricted for your role. Any ledger rows below are the records permitted by the server.'}</Notice>}
        <p className="text-sm text-muted-foreground">Financial totals are read-only calculations from recorded entries and selling price. Existing ledger amounts, IDs and audit fields cannot be overwritten; a permitted correction records a separate reversal.</p>
        {location.entryId || location.poId || location.caseId ? <div className="space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold">{location.entryId ? `Exact immutable ledger entry · ${location.entryId}` : location.poId ? `Ledger evidence for PO · ${location.poId}` : `Ledger evidence for case · ${location.caseId}`}</h3><button type="button" disabled={Boolean(editor) || mutation.pending} onClick={() => navigate({ section: 'financials' })} className={buttonClass}>Show all permitted ledger entries</button></div>{selectedEntry ? <DetailFields items={[{ label: 'Entry ID · read only', value: selectedEntry.id }, ...financialColumns.filter(column => !column.interactive).map(column => ({ label: `${column.label} · read only`, value: column.render ? column.render(selectedEntry) : displayValue(column.value(selectedEntry)) }))]} /> : null}</div> : null}
        <DataTable label="Immutable recorded financial entries" rows={detail.ledger.filter(entry => (!location.entryId || entry.id === location.entryId) && (!location.poId || entry.purchaseOrderId === location.poId) && (!location.caseId || entry.caseId === location.caseId))} columns={financialColumns} rowKey={entry => entry.id} selectedRow={location.entryId} cellAction={(entry, column) => ({ onOpen: () => navigate(column.key === 'purchaseOrderId' && entry.purchaseOrderId && permissions.canViewPurchaseOrders ? { section: 'purchase-orders', poId: entry.purchaseOrderId } : column.key === 'caseId' && entry.caseId ? { section: 'cases', caseId: entry.caseId } : { section: 'financials', entryId: entry.id }), label: `Open ${column.label} evidence for ledger entry ${entry.id}`, readOnly: true })} empty="No permitted financial entries were returned for this order." exportName={`auapw-${order.orderNumber}-ledger.csv`} disabled={blocked || Boolean(editor)} />
        <LimitNote label="ledger entries" limit={detail.limits.ledger} truncated={detail.truncated.ledger} />
      </Section> : null}

      {location.section === 'activity' ? <Section id="activity" title="Who changed what, and when" description="Server-recorded actions preserve the individual account, affected record and changed fields. These read-only events describe saved operations actions. Event identifiers, recorded times and saved versions cannot be edited.">
        <DetailFields items={[{ label: 'Order ID · read only', value: order.id }, { label: 'Operations version · read only', value: order.version }, { label: 'Source created time · read only', value: when(order.createdAt) }, { label: 'Operations updated time · read only', value: when(order.updatedAt) }]} />
        {detail.events.length ? <ol className="space-y-0">{detail.events.map((event, index) => <li key={event.id} className="relative flex gap-4 pb-6 last:pb-0"><div className="relative flex w-6 shrink-0 justify-center"><span className="mt-1 size-3 rounded-full border-2 border-primary bg-background" />{index < detail.events.length - 1 ? <span className="absolute bottom-0 top-5 w-px bg-border" /> : null}</div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold">{event.actorName} <span className="font-normal text-muted-foreground">· {friendly(event.actorRole)}</span></p><time dateTime={event.createdAt} className="text-xs text-muted-foreground">{when(event.createdAt)}</time></div><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{event.summary}</p><p className="mt-2 text-[11px] leading-5 text-muted-foreground">{friendly(event.action)} · {friendly(event.entityType)} · {event.entityId}{event.changedFields.length ? ` · Fields: ${event.changedFields.map(friendly).join(', ')}` : ''}</p></div></li>)}</ol> : <p className="text-sm text-muted-foreground">No operations audit events have been returned for this order.</p>}
        <LimitNote label="activity events" limit={detail.limits.events} truncated={detail.truncated.events} />
      </Section> : null}

      {location.section === 'tracking' ? <Section id="tracking" title="Shipment tracking and observed work" description="Keep shipment updates, source order status and internal reported outcomes separate.">
        {hasCustomerWorkAccess ? <><ShipmentForm orderId={order.id} orderNumber={order.orderNumber} /><RecordWorkPanel recordType="order" recordId={order.id} /></> : <Notice>Customer shipment publishing and source-order work reports remain with the assigned sales or support account. Buying and finance actions are recorded in this order’s operations timeline.</Notice>}
      </Section> : null}
      {location.section === 'order-ai' ? <Section id="order-ai" title="AI assistance for this exact order" description="Ask for a grounded next-step review using the current record and its evidence. The prompt is editable before sending.">
        <div className="mb-3 flex items-start gap-2 text-xs leading-5 text-muted-foreground"><ClipboardList className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />A suggestion is not an approved refund, supplier payment or customer message. Verify the exact saved record before acting.</div>
        <AssistantPanel layout="full" staffRole={mode === 'staff' ? staffRole : undefined} contextPrompt={`Open the exact current AUAPW order operations record with order ID ${order.id} and order number ${order.orderNumber}. Use fresh permitted source tools. Review the customer/unit evidence, separate sales/invoice/handling/buying/finance responsibilities, POs, open cases, promised dates, recorded balances and recent audit activity. State missing data, scope and checked timestamps. Suggest the next individual team actions, and distinguish recorded ledger events from actual provider transactions. Do not send messages, change promises or execute monetary actions.`} />
      </Section> : null}
    </> : null}
    {mutation.dialog}
  </div>
}
