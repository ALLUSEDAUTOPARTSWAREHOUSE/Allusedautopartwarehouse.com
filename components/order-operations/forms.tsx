'use client'

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  OPERATIONS_CASE_STATUSES, OPERATIONS_CATEGORY_LABELS, OPERATIONS_INVOICE_STATUSES, OPERATIONS_LEDGER_CATEGORIES, OPERATIONS_PO_STATUSES,
  operationsCents, operationsMutationSchema,
  type OperationsActor, type OperationsCase, type OperationsCaseType, type OperationsLedgerEntry, type OperationsOrder,
  type OperationsPermissions, type OperationsPurchaseOrder, type OperationsStaffOption, type OperationsSupplier,
} from '@/lib/order-operations-policy'
import { buttonClass, displayValue, fieldClass, friendly, money, Notice, primaryButtonClass } from './shared'
import { staffName } from './columns'
import type { OperationReview, ReviewField } from './reviewed-operation'

export type FormContext = {
  actor: OperationsActor; permissions: OperationsPermissions; staff: OperationsStaffOption[];
  suppliers: OperationsSupplier[]; order?: OperationsOrder; purchaseOrders?: OperationsPurchaseOrder[]
}
type FormProps = { context: FormContext; disabled: boolean; onReview: (review: OperationReview) => void; onCancel: () => void; focusField?: string }

const LABELS: Record<string, string> = {
  salesOwnerId: 'Sales agent', invoiceAuthorId: 'Invoice entry agent', handlerId: 'Handling agent', buyerId: 'Buyer', financeOwnerId: 'Finance owner',
  warrantyTerms: 'Promised warranty terms', promisedMileage: 'Promised mileage', promiseNotes: 'Unit / promise evidence', saleDate: 'Sale date', invoiceStatus: 'Invoice status', sellingPrice: 'Recorded selling price',
  name: 'Supplier name', email: 'Email', phone: 'Phone', address: 'Address', notes: 'Notes', status: 'Status', restrictionReason: 'DNC reason', ownerId: 'Buying owner',
  supplierId: 'Supplier', reference: 'Evidence / reference', description: 'Part / purchase description', expectedAmount: 'Expected amount', expectedOn: 'Expected date',
  kind: 'Action kind', title: 'Case title', assignedToId: 'Case owner', purchaseOrderId: 'Purchase order', reason: 'Reason', promisedOn: 'Promised date', dueOn: 'Follow-up due',
  amount: 'Recorded amount', occurredOn: 'Action date', note: 'Evidence note', category: 'Ledger category', costCategory: 'Purchase category', entryId: 'Entry being reversed',
}
const STAFF_FIELDS = new Set(['salesOwnerId', 'invoiceAuthorId', 'handlerId', 'buyerId', 'financeOwnerId', 'ownerId', 'assignedToId'])
const MONEY_FIELDS = new Set(['sellingPrice', 'expectedAmount', 'amount'])

function reviewValue(key: string, value: unknown, context: FormContext) {
  if (key === 'sellingPrice' && value === null) return `Use the source order total (${money(context.order?.sourceTotal)})`
  if (value === null || value === '') return STAFF_FIELDS.has(key) ? 'Unassigned' : 'Clear / not recorded'
  if (typeof value !== 'string' && typeof value !== 'number') return displayValue(value)
  if (STAFF_FIELDS.has(key)) return `${staffName(String(value), context.staff)} · ${value}`
  if (key === 'supplierId') return `${context.suppliers.find(item => item.id === value)?.name ?? 'Supplier'} · ${value}`
  if (key === 'purchaseOrderId') return `${context.purchaseOrders?.find(item => item.id === value)?.reference || 'Purchase order'} · ${value}`
  if (MONEY_FIELDS.has(key)) return money(String(value))
  if (key === 'category' || key === 'costCategory') return OPERATIONS_CATEGORY_LABELS[value as keyof typeof OPERATIONS_CATEGORY_LABELS] ?? String(value)
  return key === 'status' || key === 'kind' || key === 'invoiceStatus' ? friendly(String(value)) : String(value)
}

function prepareReview(input: unknown, context: FormContext, onReview: FormProps['onReview'], setError: (value: string) => void, title: string, description: string) {
  const parsed = operationsMutationSchema.safeParse(input)
  if (!parsed.success) { setError(parsed.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).slice(0, 5).join(' ')); return false }
  const mutation = parsed.data
  const fields: ReviewField[] = context.order ? [{ label: 'Exact order', value: `${context.order.orderNumber} · ${context.order.id}` }] : []
  if ('purchaseOrderId' in mutation && mutation.purchaseOrderId) fields.push({ label: 'Purchase order', value: reviewValue('purchaseOrderId', mutation.purchaseOrderId, context) })
  if ('caseId' in mutation && mutation.caseId) fields.push({ label: 'Exact case', value: mutation.caseId })
  if ('supplierId' in mutation && mutation.supplierId) fields.push({ label: 'Exact supplier', value: reviewValue('supplierId', mutation.supplierId, context) })
  const values = 'changes' in mutation ? mutation.changes : Object.fromEntries(Object.entries(mutation).filter(([key]) => !['requestId', 'expectedVersion', 'action', 'orderId', 'purchaseOrderId', 'caseId'].includes(key)))
  for (const [key, value] of Object.entries(values)) fields.push({ label: LABELS[key] ?? friendly(key), value: reviewValue(key, value, context) })
  setError('')
  onReview({ title, description, fields, payload: mutation as unknown as Record<string, unknown>, financial: ['post_ledger', 'record_po_payment', 'record_case_entry', 'reverse_entry'].includes(mutation.action) })
  return true
}

function changed<T extends Record<string, unknown>>(values: T, original?: Partial<T>): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([key, value]) => !original || original[key] !== value)) as Partial<T>
}
function FormShell({ title, description, children, disabled, error, onSubmit, onCancel, focusField }: {
  title: string; description: string; children: ReactNode; disabled: boolean; error: string; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void; focusField?: string
}) {
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const field = focusField ? form.current?.elements.namedItem(focusField) : null
    if (field && 'focus' in field && typeof field.focus === 'function') field.focus()
    else form.current?.focus()
    form.current?.scrollIntoView({ block: 'nearest', behavior: 'auto' })
  }, [focusField, title])
  return <section id="operations-editor" aria-label={title} className="rounded-2xl border border-primary/30 bg-card p-5 shadow-sm sm:p-6">
    <header className="mb-5"><h2 className="text-lg font-bold">{title}</h2><p className="mt-2 max-w-4xl text-sm leading-6 text-muted-foreground">{description}</p></header>
    {error ? <div className="mb-4"><Notice error>{error}</Notice></div> : null}
    <form ref={form} tabIndex={-1} onSubmit={onSubmit} aria-label={title}><fieldset disabled={disabled} className="space-y-4 disabled:opacity-60"><legend className="sr-only">{title} fields</legend>{children}<p className="text-xs text-muted-foreground">Opening or editing fields does not save. Review the exact changes, then confirm the recorded action.</p><div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4"><button type="button" onClick={onCancel} className={buttonClass}>Cancel editing</button><button type="submit" className={primaryButtonClass}>Review exact changes</button></div></fieldset></form>
  </section>
}
function TextField({ label, name, value, onChange, required = false, max = 160, type = 'text' }: { label: string; name: string; value: string; onChange: (value: string) => void; required?: boolean; max?: number; type?: string }) {
  return <label className="block text-sm font-medium">{label}<input name={name} type={type} value={value} onChange={event => onChange(event.target.value)} required={required} maxLength={max} className={fieldClass} /></label>
}
function NotesField({ label, name, value, onChange, required = false }: { label: string; name: string; value: string; onChange: (value: string) => void; required?: boolean }) {
  return <label className="block text-sm font-medium">{label}<textarea name={name} value={value} onChange={event => onChange(event.target.value)} required={required} maxLength={4000} rows={3} className={fieldClass} /></label>
}
function AmountField({ label, name, value, onChange, required = true }: { label: string; name: string; value: string; onChange: (value: string) => void; required?: boolean }) {
  return <label className="block text-sm font-medium">{label} <span className="font-normal text-muted-foreground">(USD)</span><input name={name} value={value} onChange={event => onChange(event.target.value)} inputMode="decimal" pattern="(?:0|[1-9][0-9]{0,7})(?:\.[0-9]{1,2})?" maxLength={11} required={required} placeholder="0.00" className={fieldClass} /></label>
}
function OwnerField({ label, name, value, onChange, staff, roles }: { label: string; name: string; value: string; onChange: (value: string) => void; staff: OperationsStaffOption[]; roles: string[] }) {
  const eligible = staff.filter(person => roles.includes(person.role))
  return <label className="block text-sm font-medium">{label}<select name={name} value={value} onChange={event => onChange(event.target.value)} className={fieldClass}><option value="">Unassigned</option>{value && !eligible.some(person => person.id === value) ? <option value={value}>Current account · {value}</option> : null}{eligible.map(person => <option key={person.id} value={person.id}>{person.name} · {friendly(person.role)}</option>)}</select></label>
}

export function OrderProfileForm(props: FormProps & { order: OperationsOrder }) {
  const { order, context } = props
  const [form, setForm] = useState({ salesOwnerId: order.salesOwnerId ?? '', invoiceAuthorId: order.invoiceAuthorId ?? '', handlerId: order.handlerId ?? '', buyerId: order.buyerId ?? '', financeOwnerId: order.financeOwnerId ?? '', warrantyTerms: order.warrantyTerms, promisedMileage: order.promisedMileage === null ? '' : String(order.promisedMileage), promiseNotes: order.promiseNotes, saleDate: order.saleDate ?? '', invoiceStatus: order.invoiceStatus, sellingPrice: order.sellingPriceSource === 'recorded_override' ? order.sellingPrice ?? '' : '' })
  const [error, setError] = useState('')
  const set = (key: keyof typeof form, value: string) => setForm(current => ({ ...current, [key]: value }))
  const permissions = context.permissions
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values: Record<string, unknown> = {}, original: Record<string, unknown> = {}
    if (permissions.canAssign) for (const key of ['salesOwnerId', 'invoiceAuthorId', 'handlerId', 'buyerId', 'financeOwnerId'] as const) { values[key] = form[key] || null; original[key] = order[key] }
    if (permissions.canEditPromises) {
      for (const key of ['warrantyTerms', 'promisedMileage', 'promiseNotes'] as const) { values[key] = key === 'promisedMileage' ? form[key] === '' ? null : Number(form[key]) : form[key]; original[key] = order[key] }
      values.saleDate = form.saleDate || null; original.saleDate = order.saleDate
    }
    if (permissions.canEditInvoice) {
      values.invoiceStatus = form.invoiceStatus; original.invoiceStatus = order.invoiceStatus
      values.sellingPrice = form.sellingPrice || null; original.sellingPrice = order.sellingPriceSource === 'recorded_override' ? order.sellingPrice : null
    }
    prepareReview({ action: 'save_order', requestId: crypto.randomUUID(), orderId: order.id, expectedVersion: order.version, changes: changed(values, original) }, context, props.onReview, setError, 'Review order responsibilities and promises', 'This updates the internal operations profile. Source checkout status and payment-provider records are unchanged.')
  }
  return <FormShell {...props} error={error} title="Edit order responsibilities and promises" description="Keep the person who sold, entered the invoice, handles service, buys the part and owns finance distinct. Record only promises supported by the actual order." onSubmit={submit}>
    {permissions.canAssign ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{([
      ['salesOwnerId', 'Sales agent', ['sales_agent']], ['invoiceAuthorId', 'Invoice entry agent', ['sales_agent', 'finance_team']], ['handlerId', 'Handling agent', ['support_team']], ['buyerId', 'Buyer', ['buying_team']], ['financeOwnerId', 'Finance owner', ['finance_team']],
    ] as const).map(([key, label, roles]) => <OwnerField key={key} name={key} label={label} value={form[key]} onChange={value => set(key, value)} staff={context.staff} roles={[...roles]} />)}</div> : <p className="text-sm text-muted-foreground">Only an administrator with assignment access can change team responsibilities.</p>}
    {permissions.canEditPromises ? <div className="grid gap-4 sm:grid-cols-2"><NotesField label="Promised warranty terms" name="warrantyTerms" value={form.warrantyTerms} onChange={value => set('warrantyTerms', value)} /><NotesField label="Unit identifiers and promise evidence" name="promiseNotes" value={form.promiseNotes} onChange={value => set('promiseNotes', value)} /><label className="block text-sm font-medium">Promised mileage <span className="font-normal text-muted-foreground">(leave blank if unknown)</span><input name="promisedMileage" type="number" min={0} max={3000000} step={1} value={form.promisedMileage} onChange={event => set('promisedMileage', event.target.value)} className={fieldClass} /></label></div> : null}
    {permissions.canEditPromises ? <TextField label="Recorded sale date" name="saleDate" type="date" value={form.saleDate} onChange={value => set('saleDate', value)} /> : null}
    {permissions.canEditInvoice ? <div className="grid gap-4 sm:grid-cols-3"><label className="block text-sm font-medium">Recorded invoice status<select name="invoiceStatus" value={form.invoiceStatus} onChange={event => set('invoiceStatus', event.target.value)} className={fieldClass}>{OPERATIONS_INVOICE_STATUSES.map(status => <option key={status} value={status}>{friendly(status)}</option>)}</select></label><AmountField label="Selling price override" name="sellingPrice" value={form.sellingPrice} onChange={value => set('sellingPrice', value)} required={false} /><p className="text-xs text-muted-foreground sm:col-span-3">A blank selling price uses the source order total. An operations override does not charge the customer or rewrite the checkout price.</p></div> : null}
  </FormShell>
}

export function SupplierForm(props: FormProps & { supplier: OperationsSupplier | null }) {
  const { supplier, context } = props
  const [form, setForm] = useState({ name: supplier?.name ?? '', email: supplier?.email ?? '', phone: supplier?.phone ?? '', address: supplier?.address ?? '', notes: supplier?.notes ?? '', status: supplier?.status ?? 'active', restrictionReason: supplier?.restrictionReason ?? '', ownerId: supplier?.ownerId ?? '' })
  const [error, setError] = useState('')
  const set = (key: keyof typeof form, value: string) => setForm(current => ({ ...current, [key]: value }))
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values: Record<string, unknown> = { name: form.name, email: form.email, phone: form.phone, address: form.address, notes: form.notes }
    if (context.permissions.canManageRestrictions) { values.status = form.status; values.restrictionReason = form.restrictionReason; if (form.status === 'dnc' && form.restrictionReason.trim().length < 5) { setError('Explain the supplier restriction before marking this yard DNC.'); return } }
    if (context.permissions.canAssign) values.ownerId = form.ownerId || null
    prepareReview({ action: 'save_supplier', requestId: crypto.randomUUID(), supplierId: supplier?.id ?? null, expectedVersion: supplier?.version ?? 0, changes: changed(values, supplier as unknown as Record<string, unknown> | undefined) }, context, props.onReview, setError, supplier ? 'Review supplier changes' : 'Review new supplier', 'Supplier details stay inside the operations portal. A DNC restriction prevents new purchasing activity until an authorized user removes it.')
  }
  return <FormShell {...props} error={error} title={supplier ? `Edit supplier · ${supplier.name}` : 'Add a supplier / yard'} description="Create a real supplier record with contact details and buying ownership. No email, purchase order or payment is sent by this form." onSubmit={submit}>
    <div className="grid gap-4 sm:grid-cols-2"><TextField label="Supplier / yard name" name="name" value={form.name} onChange={value => set('name', value)} required max={180} /><TextField label="Email" name="email" type="email" value={form.email} onChange={value => set('email', value)} max={200} /><TextField label="Phone" name="phone" type="tel" value={form.phone} onChange={value => set('phone', value)} max={50} />{context.permissions.canAssign ? <OwnerField label="Buying owner" name="ownerId" value={form.ownerId} onChange={value => set('ownerId', value)} staff={context.staff} roles={['buying_team']} /> : null}<NotesField label="Supplier address" name="address" value={form.address} onChange={value => set('address', value)} /><NotesField label="Supplier notes" name="notes" value={form.notes} onChange={value => set('notes', value)} /></div>
    {context.permissions.canManageRestrictions ? <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-2"><label className="block text-sm font-medium">Purchasing status<select name="supplierStatus" value={form.status} onChange={event => set('status', event.target.value)} className={fieldClass}><option value="active">Active supplier</option><option value="dnc">DNC — purchasing blocked</option></select></label><NotesField label="Restriction / release reason" name="restrictionReason" value={form.restrictionReason} onChange={value => set('restrictionReason', value)} required={form.status === 'dnc'} /></div> : <p className="text-sm text-muted-foreground">Changing DNC restrictions requires authorized buying or administrator access. The server checks supplier restrictions on purchasing actions.</p>}
  </FormShell>
}

export function PurchaseOrderForm(props: FormProps & { order: OperationsOrder; purchaseOrder: OperationsPurchaseOrder | null }) {
  const { purchaseOrder: po, context, order } = props
  const [form, setForm] = useState({ supplierId: po?.supplierId ?? '', buyerId: po?.buyerId ?? '', status: po?.status ?? 'draft', reference: po?.reference ?? '', description: po?.description ?? '', expectedAmount: po?.expectedAmount ?? '', expectedOn: po?.expectedOn ?? '', notes: po?.notes ?? '' })
  const [error, setError] = useState('')
  const set = (key: keyof typeof form, value: string) => setForm(current => ({ ...current, [key]: value }))
  const supplier = context.suppliers.find(item => item.id === form.supplierId)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supplier) { setError('Choose a returned supplier record. Refresh the order if the yard is missing.'); return }
    if (supplier.status === 'dnc' && (!po || form.status !== 'cancelled')) { setError('This supplier is marked DNC. New purchasing is blocked. An existing purchase order can be reviewed for cancellation.'); return }
    const values: Record<string, unknown> = { supplierId: form.supplierId, status: form.status, reference: form.reference, description: form.description, expectedAmount: form.expectedAmount, expectedOn: form.expectedOn || null, notes: form.notes }
    if (context.permissions.canAssign) values.buyerId = form.buyerId || null
    prepareReview({ action: 'save_po', requestId: crypto.randomUUID(), orderId: order.id, purchaseOrderId: po?.id ?? null, expectedVersion: po?.version ?? 0, changes: changed(values, po as unknown as Record<string, unknown> | undefined) }, context, props.onReview, setError, po ? 'Review purchase order changes' : 'Review new purchase order', 'This records purchase-order instructions and status. It does not contact the yard or pay the supplier. Record actual charges separately with their evidence reference.')
  }
  return <FormShell {...props} error={error} title={po ? 'Edit purchase order' : 'Create purchase order'} description={`Attach the exact supplier purchase to ${order.orderNumber}. Expected amount and expected date are planning values until a payment is recorded.`} onSubmit={submit}>
    {supplier?.status === 'dnc' ? <Notice error>This yard is DNC. New purchasing and new charges are blocked.</Notice> : null}
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"><label className="block text-sm font-medium">Supplier / yard<select name="supplierId" required value={form.supplierId} onChange={event => set('supplierId', event.target.value)} className={fieldClass}><option value="">Choose an active supplier</option>{context.suppliers.map(item => <option key={item.id} value={item.id} disabled={item.status === 'dnc' && item.id !== po?.supplierId}>{item.name}{item.status === 'dnc' ? ' · DNC' : ''}</option>)}</select></label><TextField label="PO reference" name="reference" value={form.reference} onChange={value => set('reference', value)} /><label className="block text-sm font-medium">PO status<select name="poStatus" value={form.status} onChange={event => set('status', event.target.value)} className={fieldClass}>{OPERATIONS_PO_STATUSES.map(status => <option key={status} value={status}>{friendly(status)}</option>)}</select></label><AmountField label="Expected purchase amount" name="expectedAmount" value={form.expectedAmount} onChange={value => set('expectedAmount', value)} /><TextField label="Expected date" name="expectedOn" type="date" value={form.expectedOn} onChange={value => set('expectedOn', value)} />{context.permissions.canAssign ? <OwnerField label="Buyer" name="buyerId" value={form.buyerId} onChange={value => set('buyerId', value)} staff={context.staff} roles={['buying_team']} /> : null}</div>
    <div className="grid gap-4 sm:grid-cols-2"><NotesField label="Exact part / purchase description" name="description" value={form.description} onChange={value => set('description', value)} /><NotesField label="Buying notes" name="notes" value={form.notes} onChange={value => set('notes', value)} /></div>
    {!context.suppliers.length ? <Notice>No permitted supplier records were returned. Add a supplier or ask the administrator to assign a yard before creating this PO.</Notice> : null}
  </FormShell>
}

function caseOwnerRoles(kind: OperationsCaseType) {
  return kind === 'support' ? ['sales_agent', 'support_team'] : kind === 'supplier_recovery' ? ['buying_team', 'finance_team'] : kind === 'store_credit' ? ['finance_team'] : ['support_team', 'finance_team']
}
export function CaseForm(props: FormProps & { order: OperationsOrder; caseRecord: OperationsCase | null; initialKind?: OperationsCaseType }) {
  const { caseRecord: record, context, order } = props
  const allowedKinds = context.permissions.allowedCaseTypes
  const [form, setForm] = useState({ kind: record?.kind ?? props.initialKind ?? allowedKinds[0] ?? 'support', title: record?.title ?? '', status: record?.status ?? 'open', assignedToId: record?.assignedToId ?? '', supplierId: record?.supplierId ?? '', purchaseOrderId: record?.purchaseOrderId ?? '', reason: record?.reason ?? '', notes: record?.notes ?? '', expectedAmount: record?.expectedAmount ?? '', promisedOn: record?.promisedOn ?? '', dueOn: record?.dueOn ?? '' })
  const [error, setError] = useState('')
  const set = (key: keyof typeof form, value: string) => setForm(current => ({ ...current, [key]: value }))
  const canEditAmount = form.kind !== 'support' && context.permissions.canEditCaseAmounts && (context.actor.allAccess || context.actor.role === 'finance_team' || form.kind === 'supplier_recovery')
  const editableStatuses = OPERATIONS_CASE_STATUSES.filter(status => !['partially_settled', 'settled'].includes(status) && !(form.kind === 'support' && status === 'approved') && (context.permissions.canApproveCases || ['open', 'in_progress', 'awaiting_customer', 'awaiting_supplier'].includes(status) || (form.kind === 'support' && ['resolved', 'cancelled'].includes(status))))
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (form.kind === 'supplier_recovery' && !form.supplierId) { setError('Choose the exact supplier whose recovery is being tracked.'); return }
    const values: Record<string, unknown> = { title: form.title, status: form.status, reason: form.reason, notes: form.notes, dueOn: form.dueOn || null }
    if (!record) values.kind = form.kind
    if (context.permissions.canAssign) values.assignedToId = form.assignedToId || null
    if (canEditAmount) { values.expectedAmount = form.expectedAmount || '0.00'; values.promisedOn = form.promisedOn || null; values.supplierId = form.supplierId || null; values.purchaseOrderId = form.purchaseOrderId || null }
    else if (!record && form.kind === 'support') values.expectedAmount = '0.00'
    prepareReview({ action: 'save_case', requestId: crypto.randomUUID(), orderId: order.id, caseId: record?.id ?? null, expectedVersion: record?.version ?? 0, changes: changed(values, record as unknown as Record<string, unknown> | undefined) }, context, props.onReview, setError, record ? 'Review case changes' : 'Review new order case', 'This records a case, ownership, promised date and follow-up. Refunds, recoveries and credit redemptions require a separate evidenced ledger entry; no money is sent.')
  }
  return <FormShell {...props} error={error} title={record ? `Edit ${friendly(record.kind)} case` : 'Open an order case'} description="Track each customer issue or supplier recovery separately. A promised date is a recorded commitment; a settlement requires actual evidence." onSubmit={submit}>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"><label className="block text-sm font-medium">Case platform<select name="caseKind" value={form.kind} disabled={Boolean(record)} onChange={event => setForm(current => ({ ...current, kind: event.target.value as OperationsCaseType, assignedToId: '', supplierId: '', purchaseOrderId: '', expectedAmount: '', promisedOn: '' }))} className={fieldClass}>{(record ? [record.kind] : allowedKinds).map(kind => <option key={kind} value={kind}>{friendly(kind)}</option>)}</select></label><TextField label="Case title" name="title" value={form.title} onChange={value => set('title', value)} required max={180} /><label className="block text-sm font-medium">Progress status<select name="caseStatus" value={form.status} onChange={event => set('status', event.target.value)} className={fieldClass}>{!editableStatuses.includes(form.status) ? <option value={form.status}>{friendly(form.status)} · current recorded state</option> : null}{editableStatuses.map(status => <option key={status} value={status}>{friendly(status)}</option>)}</select></label>{context.permissions.canAssign ? <OwnerField label="Case owner" name="assignedToId" value={form.assignedToId} onChange={value => set('assignedToId', value)} staff={context.staff} roles={caseOwnerRoles(form.kind)} /> : null}<TextField label="Follow-up due date" name="dueOn" type="date" value={form.dueOn} onChange={value => set('dueOn', value)} />{canEditAmount ? <><AmountField label={form.kind === 'store_credit' ? 'Credit amount' : 'Expected / approved amount'} name="expectedAmount" value={form.expectedAmount} onChange={value => set('expectedAmount', value)} /><TextField label="Promised date" name="promisedOn" type="date" value={form.promisedOn} onChange={value => set('promisedOn', value)} /><label className="block text-sm font-medium">Related supplier<select name="supplierId" value={form.supplierId} onChange={event => setForm(current => ({ ...current, supplierId: event.target.value, purchaseOrderId: '' }))} className={fieldClass}><option value="">No supplier link</option>{context.suppliers.map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}{supplier.status === 'dnc' ? ' · DNC' : ''}</option>)}</select></label><label className="block text-sm font-medium">Related purchase order<select name="purchaseOrderId" value={form.purchaseOrderId} onChange={event => { const po = context.purchaseOrders?.find(item => item.id === event.target.value); setForm(current => ({ ...current, purchaseOrderId: event.target.value, supplierId: po?.supplierId ?? current.supplierId })) }} className={fieldClass}><option value="">No PO link</option>{context.purchaseOrders?.filter(po => !form.supplierId || po.supplierId === form.supplierId).map(po => <option key={po.id} value={po.id}>{po.reference || po.id} · {po.supplierName}</option>)}</select></label></> : null}</div>
    <div className="grid gap-4 sm:grid-cols-2"><NotesField label="Recorded reason" name="reason" value={form.reason} onChange={value => set('reason', value)} /><NotesField label="Notes and evidence" name="notes" value={form.notes} onChange={value => set('notes', value)} /></div>
    <p className="text-xs leading-5 text-muted-foreground">Settlement status and outstanding balance are calculated from recorded entries. Store credit is available credit; it is not a cash refund. Restricted financial fields are enforced by your current role.</p>
  </FormShell>
}

export type FinancialEditor = { kind: 'ledger' } | { kind: 'po_payment'; po: OperationsPurchaseOrder; paymentKind: 'charge' | 'refund' } | { kind: 'case_entry'; caseRecord: OperationsCase; entryKind: 'settlement' | 'write_off' } | { kind: 'reverse'; entry: OperationsLedgerEntry }
export function FinancialEntryForm(props: FormProps & { order: OperationsOrder; editor: FinancialEditor }) {
  const { context, editor, order } = props
  const [form, setForm] = useState({ amount: '', occurredOn: new Date().toISOString().slice(0, 10), reference: '', note: '', category: 'cost_price', costCategory: 'cost_price' })
  const [error, setError] = useState('')
  const set = (key: keyof typeof form, value: string) => setForm(current => ({ ...current, [key]: value }))
  const title = editor.kind === 'ledger' ? 'Record an evidenced ledger entry' : editor.kind === 'reverse' ? 'Reverse a recorded ledger entry' : editor.kind === 'po_payment' ? editor.paymentKind === 'charge' ? 'Record an existing supplier charge' : 'Record a supplier refund received' : editor.entryKind === 'write_off' ? 'Record an unrecovered case balance' : editor.caseRecord.kind === 'store_credit' ? 'Record existing store credit redemption' : 'Record an existing case settlement'
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const envelope = { requestId: crypto.randomUUID(), occurredOn: form.occurredOn, reference: form.reference, note: form.note }
    let payload: unknown
    if (editor.kind === 'ledger') payload = { ...envelope, action: 'post_ledger', orderId: order.id, expectedVersion: order.version, category: form.category, amount: form.amount }
    else if (editor.kind === 'reverse') payload = { ...envelope, action: 'reverse_entry', orderId: order.id, expectedVersion: order.version, entryId: editor.entry.id }
    else if (editor.kind === 'po_payment') {
      if (editor.paymentKind === 'charge' && (editor.po.supplierStatus === 'dnc' || editor.po.status === 'cancelled')) { setError('New supplier charges are blocked for a DNC supplier or cancelled purchase order.'); return }
      if (editor.paymentKind === 'refund') {
        try { if (operationsCents(form.amount) > operationsCents(editor.po.chargedAmount) - operationsCents(editor.po.refundedAmount)) { setError('The refund exceeds the recorded charge balance. Refresh this PO before recording a larger refund.'); return } } catch { setError('Enter a valid amount with at most two decimal places.'); return }
      }
      payload = { ...envelope, action: 'record_po_payment', purchaseOrderId: editor.po.id, expectedVersion: editor.po.version, kind: editor.paymentKind, ...(editor.paymentKind === 'charge' ? { costCategory: form.costCategory } : {}), amount: form.amount }
    } else {
      try { if (operationsCents(form.amount) > operationsCents(editor.caseRecord.balanceAmount)) { setError('The entry exceeds the current outstanding / available credit balance. Refresh the case if its balance changed.'); return } } catch { setError('Enter a valid amount with at most two decimal places.'); return }
      payload = { ...envelope, action: 'record_case_entry', caseId: editor.caseRecord.id, expectedVersion: editor.caseRecord.version, kind: editor.entryKind, amount: form.amount }
    }
    prepareReview(payload, context, props.onReview, setError, title, 'Record only an action supported by an existing payment, refund, credit or correction reference. This portal ledger does not execute the financial transaction.')
  }
  return <FormShell {...props} error={error} title={title} description="The ledger is an audit of recorded actions. Keep the original provider or supplier evidence reference. Every correction is a new reversal entry; the original remains visible." onSubmit={submit}>
    <Notice>{editor.kind === 'ledger' ? 'PO payments and case settlements already create their corresponding ledger entry. Use a direct entry only for a separate action, so the same amount is not counted twice.' : editor.kind === 'reverse' ? `Reversing ${OPERATIONS_CATEGORY_LABELS[editor.entry.category]} · ${money(editor.entry.amount)} · ${editor.entry.reference}. This does not undo a provider transaction.` : editor.kind === 'case_entry' ? `${editor.caseRecord.title} · Current ${editor.caseRecord.kind === 'store_credit' ? 'available credit' : 'outstanding balance'} ${money(editor.caseRecord.balanceAmount)}. Partial entries retain the remaining balance.` : `${editor.po.supplierName} · PO ${editor.po.reference || editor.po.id}. The recorded entry updates this PO and its order ledger together.`}</Notice>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {editor.kind === 'ledger' ? <label className="block text-sm font-medium">Ledger category<select name="category" value={form.category} onChange={event => set('category', event.target.value)} className={fieldClass}>{OPERATIONS_LEDGER_CATEGORIES.map(category => <option key={category} value={category}>{OPERATIONS_CATEGORY_LABELS[category]}</option>)}</select></label> : null}
      {editor.kind === 'po_payment' && editor.paymentKind === 'charge' ? <label className="block text-sm font-medium">Purchase category<select name="costCategory" value={form.costCategory} onChange={event => set('costCategory', event.target.value)} className={fieldClass}>{(['cost_price', 'own_shipping', 'additional_shipping', 'replacement_buy', 'replacement_shipment'] as const).map(category => <option key={category} value={category}>{OPERATIONS_CATEGORY_LABELS[category]}</option>)}</select></label> : null}
      {editor.kind !== 'reverse' ? <AmountField label="Actual recorded amount" name="amount" value={form.amount} onChange={value => set('amount', value)} /> : null}
      <TextField label="Date the action occurred" name="occurredOn" type="date" value={form.occurredOn} onChange={value => set('occurredOn', value)} required />
      <TextField label="Provider / supplier evidence reference" name="reference" value={form.reference} onChange={value => set('reference', value)} required />
    </div>
    <NotesField label={editor.kind === 'reverse' ? 'Reason for correction' : 'Evidence or transaction note'} name="note" value={form.note} onChange={value => set('note', value)} required={editor.kind === 'reverse'} />
  </FormShell>
}
