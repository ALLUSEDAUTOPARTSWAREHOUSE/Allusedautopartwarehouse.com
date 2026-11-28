'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ClipboardList, LayoutGrid, Plus, RefreshCw, Search, Settings2, Users } from 'lucide-react'
import { AssistantPanel } from '@/components/admin/assistant-panel'
import { OPERATIONS_CASE_STATUSES, OPERATIONS_PO_STATUSES, type OperationsCase, type OperationsCaseType, type OperationsOrder, type OperationsPurchaseOrder, type OperationsReceipt, type OperationsSupplier, type OrderOperationsIndex } from '@/lib/order-operations-policy'
import type { StaffRole } from '@/lib/staff-auth'
import { canEditOperationsField, caseColumns, orderColumns, purchaseOrderColumns, recordCellTarget, supplierCellField, supplierColumns, staffName } from './columns'
import { DEFAULT_DESK_FILTERS, ORDER_DESK_TABS, deskPageQuery, orderRecordHref, parseDeskQuery, type OrderDeskFilters, type OrderDeskTab } from './filters'
import { SupplierForm } from './forms'
import { useReviewedOperation } from './reviewed-operation'
import { buttonClass, DataTable, DetailFields, fieldClass, friendly, Loading, money, Notice, OperationsRequestError, operationsRequest, primaryButtonClass, StatusBadge, tabKeyNavigation, when } from './shared'

const CASE_TABS: Partial<Record<OrderDeskTab, OperationsCaseType>> = { customer_refunds: 'customer_refund', supplier_refunds: 'supplier_recovery', disputes: 'dispute', support: 'support', store_credit: 'store_credit' }
export function deskApiQuery(filters: OrderDeskFilters) {
  const view = filters.tab === 'dnc' ? 'suppliers' : CASE_TABS[filters.tab] ? 'cases' : filters.tab
  const query = new URLSearchParams({ view, q: filters.q, page: String(filters.page) })
  const caseType = CASE_TABS[filters.tab]
  if (caseType) query.set('caseType', caseType)
  if (filters.status && filters.status !== 'all') query.set('status', filters.status)
  if (filters.month) query.set('month', filters.month)
  if (filters.ownerId) query.set('ownerId', filters.ownerId)
  return query.toString()
}

export function isOperationsReceipt(value: unknown): value is OperationsReceipt {
  if (!value || typeof value !== 'object') return false
  const data = value as OperationsReceipt
  return data.success === true && typeof data.requestId === 'string' && typeof data.action === 'string'
    && typeof data.entityId === 'string' && Number.isInteger(data.version) && typeof data.duplicate === 'boolean' && typeof data.message === 'string'
}

export function isOperationsIndex(value: unknown): value is OrderOperationsIndex {
  if (!value || typeof value !== 'object') return false
  const data = value as OrderOperationsIndex
  if (data.available !== true || !['orders', 'purchase_orders', 'cases', 'suppliers', 'reports'].includes(data.view)
    || !Array.isArray(data.items) || !Array.isArray(data.staff) || !data.actor || !data.permissions || !data.summary || !data.pagination
    || !Number.isInteger(data.pagination.total) || !Number.isInteger(data.pagination.page) || !Number.isInteger(data.pagination.pageSize)
    || typeof data.checkedAt !== 'string' || typeof data.scope !== 'string' || !data.financialsByOrderId || typeof data.financialsByOrderId !== 'object') return false
  return data.items.every(item => item && typeof item.id === 'string' && typeof item.version === 'number' && Array.isArray(item.allowedActions)
    && (data.view !== 'orders' || ('items' in item && Array.isArray(item.items))))
}

export function OrderDesk({ mode, staffRole, initialFilters = DEFAULT_DESK_FILTERS }: { mode: 'admin' | 'staff'; staffRole?: StaffRole; initialFilters?: OrderDeskFilters }) {
  const router = useRouter()
  const firstFilters = { ...initialFilters, status: initialFilters.tab === 'dnc' && !initialFilters.status ? 'dnc' : initialFilters.status }
  const initialQuery = deskPageQuery(firstFilters)
  const [filters, setFilters] = useState<OrderDeskFilters>(firstFilters)
  const [draft, setDraft] = useState<OrderDeskFilters>(firstFilters)
  const [snapshot, setSnapshot] = useState<OrderOperationsIndex | null>(null)
  const [snapshotFilters, setSnapshotFilters] = useState<OrderDeskFilters | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [supplierEditor, setSupplierEditor] = useState<OperationsSupplier | null | undefined>(undefined)
  const [supplierField, setSupplierField] = useState<string | undefined>(undefined)
  const [editingSupplier, setEditingSupplier] = useState(false)
  const requestSequence = useRef(0)
  const currentRequest = useRef<AbortController | null>(null)
  const reading = useRef(false)
  const activeFilters = useRef(filters)
  const navigationLocked = useRef(false)
  const base = mode === 'admin' ? '/admin/order-operations' : '/staff/operations'

  const load = useCallback(async (next: OrderDeskFilters, background = false) => {
    const sequence = ++requestSequence.current
    currentRequest.current?.abort()
    const controller = new AbortController()
    currentRequest.current = controller; reading.current = true
    if (background) setRefreshing(true)
    else setLoading(true)
    setError('')
    try {
      const data = await operationsRequest(`/api/order-operations?${deskApiQuery(next)}`, { signal: controller.signal })
      if (!isOperationsIndex(data)) throw new Error('The order-desk response is incomplete. Records and totals could not be verified.')
      const expectedView = new URLSearchParams(deskApiQuery(next)).get('view')
      if (data.view !== expectedView || data.pagination.page !== next.page) throw new Error('The returned view did not match the requested page. Reload this view.')
      if (sequence === requestSequence.current && !controller.signal.aborted) { setSnapshot(data); setSnapshotFilters({ ...next }) }
    } catch (cause) {
      if (sequence === requestSequence.current && !controller.signal.aborted) {
        if (cause instanceof OperationsRequestError && [401, 403, 404].includes(cause.status)) { setSnapshot(null); setSnapshotFilters(null) }
        setError(cause instanceof Error ? cause.message : 'Operations records are unavailable.')
      }
    } finally {
      if (sequence === requestSequence.current && !controller.signal.aborted) { reading.current = false; setLoading(false); setRefreshing(false) }
    }
  }, [])

  const mutation = useReviewedOperation({
    endpoint: '/api/order-operations', validateReceipt: isOperationsReceipt,
    onSaved: async result => { setNotice(`${result.message}${result.duplicate ? ' The original request was already recorded; no duplicate was created.' : ''}`); setSupplierEditor(undefined); await load(filters) },
    onReload: async () => { setSupplierEditor(undefined); await load(filters) },
  })
  useEffect(() => { activeFilters.current = filters; navigationLocked.current = supplierEditor !== undefined || mutation.pending }, [filters, supplierEditor, mutation.pending])

  useEffect(() => {
    if (navigationLocked.current && initialQuery !== deskPageQuery(activeFilters.current)) {
      setNotice('Finish or cancel the open supplier record before changing the desk view.')
      router.replace(`${base}?${deskPageQuery(activeFilters.current)}`, { scroll: false })
      return
    }
    const next = parseDeskQuery(Object.fromEntries(new URLSearchParams(initialQuery))) ?? DEFAULT_DESK_FILTERS
    setFilters(next); setDraft(next); void load(next)
    return () => currentRequest.current?.abort()
  }, [initialQuery, load, base, router])

  useEffect(() => {
    if (supplierEditor !== undefined || mutation.pending) return
    const refresh = () => { if (document.visibilityState === 'visible' && !reading.current) void load(filters, true) }
    const timer = setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [filters, load, mutation.pending, supplierEditor])

  function apply(next: OrderDeskFilters) {
    if (supplierEditor !== undefined || mutation.pending) return
    setFilters(next); setDraft(next); setNotice(''); void load(next)
    router.push(`${base}?${deskPageQuery(next)}`, { scroll: false })
  }
  function changeTab(tab: OrderDeskTab) { apply({ ...filters, tab, status: tab === 'dnc' ? 'dnc' : '', page: 1 }) }
  const current = snapshot && snapshotFilters?.tab === filters.tab ? snapshot : null
  const tabLabel = ORDER_DESK_TABS.find(tab => tab.key === filters.tab)?.label ?? 'Order desk'
  const formOpen = supplierEditor !== undefined || mutation.pending
  const canReadView = !snapshot ? true : filters.tab === 'purchase_orders' ? snapshot.permissions.canViewPurchaseOrders : filters.tab === 'dnc' ? snapshot.permissions.canViewSuppliers : filters.tab === 'reports' ? snapshot.permissions.canViewFinancials : true
  const statusChoices = filters.tab === 'purchase_orders' ? [...OPERATIONS_PO_STATUSES] : CASE_TABS[filters.tab] ? [...OPERATIONS_CASE_STATUSES] : ['pending', 'reserved_pending_fitment', 'confirmed', 'paid', 'shipped', 'delivered', 'cancelled']
  function openSupplier(supplier: OperationsSupplier, key: string) {
    if (!current || loading || error || formOpen) return
    const field = supplierCellField(key)
    setSupplierEditor(supplier); setSupplierField(field)
    setEditingSupplier(Boolean(field && canEditOperationsField('supplier', field, current.permissions, supplier)))
  }

  return <div className="mx-auto w-full min-w-0 max-w-[1800px] space-y-6 p-4 sm:p-6 lg:p-8">
    <header className="flex flex-wrap items-start justify-between gap-5"><div className="max-w-3xl"><p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-primary"><LayoutGrid className="size-4" aria-hidden="true" />AUAPW · Operations workspace</p><h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">Order desk</h1><p className="mt-3 text-sm leading-6 text-muted-foreground">Every order, buying responsibility, customer case and recorded financial action in one internal workspace. Open an order to see its full story and act within your current access.</p></div><div className="flex flex-wrap gap-2">{mode === 'admin' ? <><Link href="/admin/work-routing" className={buttonClass}><Settings2 className="size-4" aria-hidden="true" />Availability & routing</Link><Link href="/admin/team" className={buttonClass}><Users className="size-4" aria-hidden="true" />Users & access</Link></> : <Link href="/staff/knowledge" className={buttonClass}>Parts knowledge</Link>}<button type="button" disabled={loading || refreshing || formOpen} onClick={() => void load(filters)} className={buttonClass}><RefreshCw className={`size-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />Refresh</button></div></header>

    {snapshot ? <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
        { label: 'Permitted orders', count: snapshot.summary.orders, description: 'Source order records' },
        { label: 'Purchase orders', count: snapshot.summary.purchaseOrders, description: 'Recorded buying work' },
        { label: 'Open cases', count: snapshot.summary.openCases, description: 'Customer and supplier follow-up' },
        { label: 'DNC suppliers', count: snapshot.summary.dncSuppliers, description: 'Purchasing restrictions' },
      ].map(item => <section key={item.label} className="rounded-xl border border-border bg-card p-4"><p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{item.label}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{item.count.toLocaleString()}</p><p className="mt-1 text-xs text-muted-foreground">{item.description}</p></section>)}</div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 px-4 py-3 text-xs leading-5"><p><span className="font-semibold">{snapshot.actor.name} · {friendly(snapshot.actor.role)} · {snapshot.actor.allAccess ? 'All access' : 'Limited access'}</span><br />{snapshot.scope}</p><p className="text-muted-foreground">Checked {when(snapshot.checkedAt)}<br />{formOpen ? 'Automatic refresh paused while editing.' : refreshing ? 'Checking for assigned work…' : 'Checks for new assigned work every 15 seconds while visible.'}</p></div>
    </> : <p className="text-xs text-muted-foreground">Your current account permissions are checked by the server for every view and action.</p>}

    <nav role="tablist" aria-label="Order desk platforms" onKeyDown={tabKeyNavigation} className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-muted/20 p-2">{ORDER_DESK_TABS.map(tab => {
      const restricted = snapshot && (tab.key === 'purchase_orders' && !snapshot.permissions.canViewPurchaseOrders || tab.key === 'dnc' && !snapshot.permissions.canViewSuppliers || tab.key === 'reports' && !snapshot.permissions.canViewFinancials)
      return <button key={tab.key} type="button" role="tab" id={`desk-tab-${tab.key}`} aria-controls="desk-tab-panel" aria-selected={filters.tab === tab.key} tabIndex={filters.tab === tab.key ? 0 : -1} disabled={formOpen} onClick={() => changeTab(tab.key)} className={`min-h-10 rounded-lg px-3 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${filters.tab === tab.key ? 'bg-primary text-primary-foreground shadow-sm' : 'hover:bg-muted'}`}>{tab.label}{restricted ? <span className="ml-1 text-[10px] opacity-70">· restricted</span> : null}</button>
    })}</nav>

    <section className="rounded-xl border border-border bg-card p-4">
      <form aria-label="Filter order desk" onSubmit={event => { event.preventDefault(); apply({ ...draft, tab: filters.tab, page: 1 }) }}>
        <fieldset disabled={loading || formOpen} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(16rem,1.7fr)_1fr_1fr_1fr_auto]"><legend className="sr-only">Search and filter permitted records</legend>
          <label className="text-sm font-medium">Search records<div className="relative"><Search className="pointer-events-none absolute left-3 top-4 size-4 text-muted-foreground" aria-hidden="true" /><input name="q" value={draft.q} onChange={event => setDraft(current => ({ ...current, q: event.target.value }))} maxLength={160} placeholder="Order, customer, part or reference" className={`${fieldClass} pl-9`} /></div></label>
          {filters.tab === 'dnc' ? <label className="text-sm font-medium">Supplier status<select name="status" value={draft.status || 'dnc'} onChange={event => setDraft(current => ({ ...current, status: event.target.value }))} className={fieldClass}><option value="dnc">DNC yards only</option><option value="active">Active suppliers only</option><option value="all">All permitted suppliers</option></select></label> : <label className="text-sm font-medium">Record status<input name="status" list="order-desk-statuses" value={draft.status} onChange={event => setDraft(current => ({ ...current, status: event.target.value }))} placeholder="Any permitted status" maxLength={40} pattern="[a-z_]*" className={fieldClass} /><datalist id="order-desk-statuses">{statusChoices.map(status => <option key={status} value={status}>{friendly(status)}</option>)}</datalist></label>}
          <label className="text-sm font-medium">Month<input name="month" type="month" value={draft.month} onChange={event => setDraft(current => ({ ...current, month: event.target.value }))} className={fieldClass} /></label>
          <label className="text-sm font-medium">Owner<select name="ownerId" value={draft.ownerId} onChange={event => setDraft(current => ({ ...current, ownerId: event.target.value }))} className={fieldClass}><option value="">All permitted owners</option>{draft.ownerId && !snapshot?.staff.some(person => person.id === draft.ownerId) ? <option value={draft.ownerId}>Selected owner · {draft.ownerId}</option> : null}{snapshot?.staff.map(person => <option key={person.id} value={person.id}>{person.name} · {friendly(person.role)}</option>)}</select></label>
          <div className="flex items-end gap-2"><button type="submit" className={primaryButtonClass}>Apply</button><button type="button" className={buttonClass} onClick={() => apply({ ...DEFAULT_DESK_FILTERS, tab: filters.tab, status: filters.tab === 'dnc' ? 'dnc' : '' })}>Clear</button></div>
        </fieldset>
      </form><p className="mt-3 text-[11px] leading-5 text-muted-foreground">Filters are applied on the server across permitted records. Exports contain only the currently displayed page. No payment-card, expiry or security-code fields are part of this workspace.</p>
    </section>

    {notice ? <Notice>{notice}</Notice> : mutation.receiptView}
    {error ? <Notice error>{error}{current ? <p className="mt-2">The table below is the last verified snapshot from {when(current.checkedAt)}. Export and editing are disabled until a refresh succeeds.</p> : null}<button type="button" className={`${buttonClass} mt-3`} disabled={loading || formOpen} onClick={() => void load(filters)}>Retry this view</button></Notice> : null}
    {!canReadView ? <Notice>This platform is restricted for your current account. Use your assigned order and case views, or ask an administrator to review your access. Individual staff sign in at <Link href="/staff/login" className="font-medium underline">the staff login</Link>.</Notice> : null}
    {loading && !current ? <Loading>Loading {tabLabel.toLowerCase()} from the saved operations records…</Loading> : null}
    {loading && current ? <Loading>Checking the current view. The displayed rows are the previous verified snapshot.</Loading> : null}

    {current && canReadView ? <section id="desk-tab-panel" role="tabpanel" aria-labelledby={`desk-tab-${filters.tab}`} className="space-y-5">
      {filters.tab === 'dnc' && current.permissions.canManageSuppliers ? <div className="flex justify-end"><button type="button" disabled={loading || Boolean(error) || formOpen} onClick={() => { setSupplierEditor(null); setSupplierField(undefined); setEditingSupplier(true) }} className={primaryButtonClass}><Plus className="size-4" aria-hidden="true" />Add supplier / yard</button></div> : null}
      {supplierEditor !== undefined ? <div>
        {editingSupplier && current.permissions.canManageSuppliers && (!supplierEditor || supplierEditor.allowedActions.includes('save_supplier')) ? <SupplierForm key={supplierEditor?.id ?? 'new-supplier'} focusField={supplierField} supplier={supplierEditor} context={{ actor: current.actor, permissions: current.permissions, staff: current.staff, suppliers: current.items as OperationsSupplier[] }} disabled={mutation.pending || Boolean(error)} onReview={mutation.prepare} onCancel={() => setSupplierEditor(undefined)} />
          : supplierEditor ? <section className="rounded-xl border border-border bg-card p-5"><h2 className="mb-2 text-lg font-semibold">{supplierEditor.name}</h2><p className="mb-5 text-sm text-muted-foreground">Read-only supplier record. Identifiers, recorded times and versions cannot be edited.</p><DetailFields items={[{ label: 'Supplier ID · read only', value: supplierEditor.id }, { label: 'Version · read only', value: supplierEditor.version }, { label: 'Created · read only', value: when(supplierEditor.createdAt) },{ label: 'Status', value: <StatusBadge value={supplierEditor.status} /> }, { label: 'DNC reason', value: supplierEditor.restrictionReason || 'None recorded' }, { label: 'Buying owner', value: staffName(supplierEditor.ownerId, current.staff) }, { label: 'Phone', value: supplierEditor.phone || '—' }, { label: 'Email', value: supplierEditor.email || '—' }, { label: 'Address', value: supplierEditor.address || '—' }, { label: 'Notes', value: supplierEditor.notes || 'None recorded' }, { label: 'Updated', value: when(supplierEditor.updatedAt) }]} /><div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => setSupplierEditor(undefined)} className={buttonClass}>Close supplier record</button>{canEditOperationsField('supplier', undefined, current.permissions, supplierEditor) ? <button type="button" disabled={loading || Boolean(error)} onClick={() => { setEditingSupplier(true); setSupplierField(undefined) }} className={primaryButtonClass}>Edit permitted supplier fields</button> : null}</div></section> : null}
      </div> : null}
      {filters.tab === 'orders' ? <DataTable label="Order worksheet" rows={current.items as OperationsOrder[]} columns={orderColumns(current.staff, current.financialsByOrderId, current.permissions.canViewFinancials)} rowKey={row => row.id} rowHref={row => orderRecordHref(base, row.id)} cellAction={(row, column) => { const target = recordCellTarget('order', column.key, row, current.permissions); return { href: orderRecordHref(base, row.id, target), readOnly: target.readOnly, label: `${target.edit ? 'Edit' : 'Open'} ${column.label} for order ${row.orderNumber}` } }} empty="No permitted orders match these filters." exportName={`auapw-orders-page-${current.pagination.page}.csv`} disabled={loading || Boolean(error) || formOpen} /> : null}
      {filters.tab === 'purchase_orders' ? <DataTable label="Buying and purchase orders" rows={current.items as OperationsPurchaseOrder[]} columns={purchaseOrderColumns(current.staff)} rowKey={row => row.id} rowHref={row => orderRecordHref(base, row.orderId, { section: 'purchase-orders', poId: row.id })} cellAction={(row, column) => { const target = recordCellTarget('po', column.key, row, current.permissions); return { href: orderRecordHref(base, row.orderId, target), readOnly: target.readOnly, label: `${target.edit ? 'Edit' : 'Open'} ${column.label} for purchase order ${row.reference || row.id}` } }} empty="No permitted purchase orders match these filters." exportName={`auapw-purchase-orders-page-${current.pagination.page}.csv`} disabled={loading || Boolean(error) || formOpen} /> : null}
      {CASE_TABS[filters.tab] ? <><p className="text-xs leading-5 text-muted-foreground">{filters.tab === 'store_credit' ? 'Balance means available recorded credit. Redemption entries do not send a cash refund.' : 'Settlement and remaining balance come from evidenced entries. A case status alone does not confirm that money was sent or received.'}</p><DataTable label={tabLabel} rows={current.items as OperationsCase[]} columns={caseColumns(current.staff)} rowKey={row => row.id} rowHref={row => orderRecordHref(base, row.orderId, { section: 'cases', caseId: row.id })} cellAction={(row, column) => { const target = recordCellTarget('case', column.key, row, current.permissions); return { href: orderRecordHref(base, row.orderId, target), readOnly: target.readOnly, label: `${target.edit ? 'Edit' : 'Open'} ${column.label} for case ${row.title}` } }} empty={`No permitted ${tabLabel.toLowerCase()} match these filters.`} exportName={`auapw-${filters.tab}-page-${current.pagination.page}.csv`} disabled={loading || Boolean(error) || formOpen} /></> : null}
      {filters.tab === 'dnc' ? <DataTable label={filters.status === 'dnc' ? 'Do-not-contact supplier register' : 'Supplier and yard register'} rows={current.items as OperationsSupplier[]} columns={supplierColumns(current.staff, openSupplier)} cellAction={(row, column) => { const field = supplierCellField(column.key); const editable = Boolean(field && canEditOperationsField('supplier', field, current.permissions, row)); return { onOpen: () => openSupplier(row, column.key), label: `${editable ? 'Edit' : 'Open'} ${column.label} for supplier ${row.name}`, readOnly: !editable } }} rowKey={row => row.id} empty="No permitted suppliers match these filters. An empty result does not import any historical yard list." exportName={`auapw-suppliers-page-${current.pagination.page}.csv`} disabled={loading || Boolean(error) || formOpen} /> : null}
      {filters.tab === 'reports' ? current.report ? <section className="space-y-4 rounded-xl border border-border bg-card p-5"><header><h2 className="text-lg font-semibold">Recorded operations report</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{current.report.note}</p></header><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[
        ['Orders in scope', current.report.orders.toLocaleString()], ['Orders with recorded costs', current.report.ordersWithRecordedCosts.toLocaleString()], ['Recorded selling price', money(current.report.sellingPrice)], ['Recorded total buy', money(current.report.totalBuy)], ['Final gross profit', money(current.report.finalGp)], ['After additional loss', money(current.report.afterWriteOff)], ['Customer refund balance', money(current.report.customerRefundBalance)], ['Supplier recovery balance', money(current.report.supplierRecoveryBalance)], ['Available store credit', money(current.report.storeCreditBalance)],
      ].map(([label, value]) => <div key={label} className="rounded-lg border border-border p-4"><p className="text-xs font-medium text-muted-foreground">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums">{value}</p></div>)}</div><p className="text-xs text-muted-foreground">Checked {when(current.checkedAt)} · {current.report.currency} · {current.scope}</p></section> : <Notice>A verified financial report was not returned. No zero totals have been substituted.</Notice> : null}
      {filters.tab !== 'reports' ? <nav aria-label="Order desk pages" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3"><p className="text-xs text-muted-foreground">Page {current.pagination.page} · {current.pagination.total.toLocaleString()} matching permitted records · up to {current.pagination.pageSize} per page</p><div className="flex gap-2"><button type="button" className={buttonClass} disabled={loading || formOpen || current.pagination.page <= 1} onClick={() => apply({ ...filters, page: current.pagination.page - 1 })}>Previous</button><button type="button" className={buttonClass} disabled={loading || formOpen || !current.pagination.hasMore} onClick={() => apply({ ...filters, page: current.pagination.page + 1 })}>Next</button></div></nav> : null}
    </section> : null}

    <section aria-label="Order desk AI assistant" className="border-t border-border pt-6"><div className="mb-3 flex items-center gap-2 text-sm font-semibold"><ClipboardList className="size-4 text-primary" aria-hidden="true" />Use recorded evidence for the next step</div><AssistantPanel layout="full" staffRole={mode === 'staff' ? staffRole : undefined} contextPrompt={`Review my permitted AUAPW order operations workspace. Use the current order-operations tools to check the ${tabLabel} view${filters.month ? ` for ${filters.month}` : ''}${filters.q ? ` matching ${filters.q}` : ''}. Report exact record references, owners, source timestamps, unresolved balances and missing evidence. Financial entries are recorded history; do not claim a provider refund, payment, message or deployment was executed.`} /></section>
    {mutation.dialog}
  </div>
}
