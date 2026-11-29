'use client'

import type { OperationsCase, OperationsFinancials, OperationsOrder, OperationsPermissions, OperationsPurchaseOrder, OperationsStaffOption, OperationsSupplier } from '@/lib/order-operations-policy'
import { displayValue, friendly, money, StatusBadge, when, type DeskColumn } from './shared'
import type { OrderRecordLocation } from './filters'

export function staffName(id: string | null, staff: OperationsStaffOption[]) {
  if (!id) return 'Unassigned'
  return staff.find(person => person.id === id)?.name ?? `Unlisted account · ${id}`
}

export function orderColumns(staff: OperationsStaffOption[], financials: Record<string, OperationsFinancials>, canViewFinancials: boolean): DeskColumn<OperationsOrder>[] {
  const calculated = (row: OperationsOrder, key: keyof OperationsFinancials) => {
    if (!canViewFinancials) return 'Restricted'
    const record = financials[row.id]
    if (!record) return 'Unavailable'
    const value = record[key]
    return typeof value === 'string' || value === null ? money(value, row.currency) : displayValue(value)
  }
  const financial = (key: keyof OperationsFinancials, label: string): DeskColumn<OperationsOrder> => ({ key, label, value: row => calculated(row, key) })
  return [
    { key: 'orderNumber', label: 'Order / exact record', value: row => row.orderNumber, frozen: 'order' },
    { key: 'customerName', label: 'Customer', value: row => row.customerName, frozen: 'customer' },
    { key: 'status', label: 'Source order status', value: row => row.status, render: row => <StatusBadge value={row.status} /> },
    { key: 'items', label: 'Parts / quantities', value: row => row.items.map(item => `${item.quantity} × ${item.name}`).join('\n') },
    { key: 'email', label: 'Customer email', value: row => row.customerEmail },
    { key: 'phone', label: 'Customer phone', value: row => row.customerPhone },
    { key: 'shippingAddress', label: 'Delivery address', value: row => row.shippingAddress },
    { key: 'billingAddress', label: 'Billing address', value: row => row.billingAddress },
    { key: 'addressType', label: 'Delivery address type', value: row => row.addressType },
    { key: 'liftgate', label: 'Liftgate required', value: row => row.liftgateRequired },
    { key: 'saleDate', label: 'Recorded sale date', value: row => row.saleDate },
    { key: 'salesOwner', label: 'Sales agent', value: row => staffName(row.salesOwnerId, staff) },
    { key: 'invoiceAuthor', label: 'Invoice entry agent', value: row => staffName(row.invoiceAuthorId, staff) },
    { key: 'handler', label: 'Handling agent', value: row => staffName(row.handlerId, staff) },
    { key: 'buyer', label: 'Buyer', value: row => staffName(row.buyerId, staff) },
    { key: 'financeOwner', label: 'Finance owner', value: row => staffName(row.financeOwnerId, staff) },
    { key: 'invoiceStatus', label: 'Recorded invoice status', value: row => row.invoiceStatus, render: row => <StatusBadge value={row.invoiceStatus} /> },
    { key: 'warrantyTerms', label: 'Promised warranty terms', value: row => row.warrantyTerms },
    { key: 'promisedMileage', label: 'Promised miles', value: row => row.promisedMileage },
    { key: 'promiseNotes', label: 'Unit / promise evidence', value: row => row.promiseNotes },
    { key: 'sourceTotal', label: 'Source order total', value: row => money(row.sourceTotal, row.currency) },
    { key: 'sellingPrice', label: 'Recorded selling price', value: row => money(row.sellingPrice, row.currency) },
    { key: 'sellingPriceSource', label: 'Selling-price basis', value: row => friendly(row.sellingPriceSource) },
    financial('costPrice', 'Purchase cost'), financial('ownShipping', 'Own shipping'), financial('additionalShipping', 'Additional shipping'),
    financial('totalBuy', 'Total buy'), financial('gp', 'Gross profit before cases'), financial('customerRefundDispute', 'Customer refund / dispute loss'),
    financial('returnShipment', 'Return shipment cost'), financial('replacementBuy', 'Replacement buy'), financial('replacementShipment', 'Replacement shipment'),
    financial('yardRefund', 'Supplier refund received'), financial('finalGp', 'Final gross profit'), financial('writeOff', 'Additional loss'), financial('afterWriteOff', 'After additional loss'),
    { key: 'entryCount', label: 'Posted ledger entries', value: row => canViewFinancials ? financials[row.id]?.entryCount ?? 'Unavailable' : 'Restricted' },
    { key: 'itemsOmitted', label: 'Additional parts outside row limit', value: row => row.itemsOmitted },
    { key: 'createdAt', label: 'Source order created', value: row => row.createdAt, render: row => when(row.createdAt) },
    { key: 'updatedAt', label: 'Operations last updated', value: row => row.updatedAt, render: row => when(row.updatedAt) },
    { key: 'version', label: 'Saved version', value: row => row.version },
  ]
}

export function purchaseOrderColumns(staff: OperationsStaffOption[]): DeskColumn<OperationsPurchaseOrder>[] {
  return [
    { key: 'orderNumber', label: 'Order / exact record', value: row => row.orderNumber, frozen: 'order' },
    { key: 'supplierName', label: 'Supplier / yard', value: row => row.supplierName, frozen: 'customer' },
    { key: 'reference', label: 'PO reference', value: row => row.reference },
    { key: 'id', label: 'Purchase order ID', value: row => row.id },
    { key: 'status', label: 'PO status', value: row => row.status, render: row => <StatusBadge value={row.status} /> },
    { key: 'supplierStatus', label: 'Supplier restriction', value: row => row.supplierStatus, render: row => <StatusBadge value={row.supplierStatus} /> },
    { key: 'buyer', label: 'Buyer', value: row => staffName(row.buyerId, staff) },
    { key: 'description', label: 'Part / purchase description', value: row => row.description },
    { key: 'expectedAmount', label: 'Expected purchase', value: row => money(row.expectedAmount) },
    { key: 'chargedAmount', label: 'Recorded yard charge', value: row => money(row.chargedAmount) },
    { key: 'refundedAmount', label: 'Recorded yard refund', value: row => money(row.refundedAmount) },
    { key: 'differenceAmount', label: 'Expected / charged difference', value: row => money(row.differenceAmount) },
    { key: 'expectedOn', label: 'Expected date', value: row => row.expectedOn },
    { key: 'notes', label: 'Buying notes', value: row => row.notes },
    { key: 'createdAt', label: 'Created', value: row => row.createdAt, render: row => when(row.createdAt) },
    { key: 'updatedAt', label: 'Updated', value: row => row.updatedAt, render: row => when(row.updatedAt) },
    { key: 'version', label: 'Saved version', value: row => row.version },
  ]
}

export function caseColumns(staff: OperationsStaffOption[]): DeskColumn<OperationsCase>[] {
  return [
    { key: 'orderNumber', label: 'Order / exact record', value: row => row.orderNumber, frozen: 'order' },
    { key: 'title', label: 'Case / reason', value: row => row.title, frozen: 'customer' },
    { key: 'kind', label: 'Case platform', value: row => friendly(row.kind) },
    { key: 'id', label: 'Case ID', value: row => row.id },
    { key: 'status', label: 'Case status', value: row => row.status, render: row => <StatusBadge value={row.status} /> },
    { key: 'owner', label: 'Case owner', value: row => staffName(row.assignedToId, staff) },
    { key: 'expectedAmount', label: 'Expected / approved amount', value: row => money(row.expectedAmount) },
    { key: 'settledAmount', label: 'Recorded settlement / redemption', value: row => money(row.settledAmount) },
    { key: 'writtenOffAmount', label: 'Unrecovered amount closed', value: row => money(row.writtenOffAmount) },
    { key: 'balanceAmount', label: 'Outstanding / available credit', value: row => money(row.balanceAmount) },
    { key: 'promisedOn', label: 'Promised date', value: row => row.promisedOn },
    { key: 'dueOn', label: 'Follow-up due', value: row => row.dueOn },
    { key: 'supplierId', label: 'Related supplier', value: row => row.supplierId },
    { key: 'purchaseOrderId', label: 'Related PO', value: row => row.purchaseOrderId },
    { key: 'reason', label: 'Recorded reason', value: row => row.reason },
    { key: 'notes', label: 'Case notes / evidence', value: row => row.notes },
    { key: 'createdAt', label: 'Created', value: row => row.createdAt, render: row => when(row.createdAt) },
    { key: 'updatedAt', label: 'Updated', value: row => row.updatedAt, render: row => when(row.updatedAt) },
    { key: 'version', label: 'Saved version', value: row => row.version },
  ]
}

export function supplierColumns(staff: OperationsStaffOption[], onOpen: (supplier: OperationsSupplier, field: string) => void): DeskColumn<OperationsSupplier>[] {
  const columns: DeskColumn<OperationsSupplier>[] = [
    { key: 'name', label: 'Supplier / yard', value: row => row.name, frozen: 'order' },
    { key: 'id', label: 'Supplier ID', value: row => row.id },
    { key: 'status', label: 'Supplier status', value: row => row.status, render: row => <StatusBadge value={row.status} /> },
    { key: 'restrictionReason', label: 'DNC restriction reason', value: row => row.restrictionReason },
    { key: 'email', label: 'Supplier email', value: row => row.email },
    { key: 'phone', label: 'Supplier phone', value: row => row.phone },
    { key: 'address', label: 'Supplier address', value: row => row.address },
    { key: 'owner', label: 'Buying owner', value: row => staffName(row.ownerId, staff) },
    { key: 'notes', label: 'Supplier notes', value: row => row.notes },
    { key: 'createdAt', label: 'Created', value: row => row.createdAt, render: row => when(row.createdAt) },
    { key: 'updatedAt', label: 'Updated', value: row => row.updatedAt, render: row => when(row.updatedAt) },
    { key: 'version', label: 'Saved version', value: row => row.version },
  ]
  return columns.map(column => ({ ...column, action: row => ({ onOpen: () => onOpen(row, column.key), label: `Open ${column.label} for supplier ${row.name}`, readOnly: ['id', 'createdAt', 'updatedAt', 'version'].includes(column.key) }) }))
}

const orderFields: Record<string, string> = { salesOwner: 'salesOwnerId', invoiceAuthor: 'invoiceAuthorId', handler: 'handlerId', buyer: 'buyerId', financeOwner: 'financeOwnerId', saleDate: 'saleDate', invoiceStatus: 'invoiceStatus', warrantyTerms: 'warrantyTerms', promisedMileage: 'promisedMileage', promiseNotes: 'promiseNotes', sellingPrice: 'sellingPrice' }
const poFields: Record<string, string> = { reference: 'reference', status: 'poStatus', buyer: 'buyerId', description: 'description', expectedAmount: 'expectedAmount', expectedOn: 'expectedOn', notes: 'notes' }
const caseFields: Record<string, string> = { title: 'title', status: 'caseStatus', owner: 'assignedToId', expectedAmount: 'expectedAmount', promisedOn: 'promisedOn', dueOn: 'dueOn', reason: 'reason', notes: 'notes' }
const supplierFields: Record<string, string> = { name: 'name', status: 'supplierStatus', restrictionReason: 'restrictionReason', email: 'email', phone: 'phone', address: 'address', owner: 'ownerId', notes: 'notes' }
const financialFields = new Set(['costPrice', 'ownShipping', 'additionalShipping', 'totalBuy', 'gp', 'customerRefundDispute', 'returnShipment', 'replacementBuy', 'replacementShipment', 'yardRefund', 'finalGp', 'writeOff', 'afterWriteOff', 'entryCount', 'chargedAmount', 'refundedAmount', 'differenceAmount', 'settledAmount', 'writtenOffAmount', 'balanceAmount'])
type EditableEntity = OperationsOrder | OperationsPurchaseOrder | OperationsCase | OperationsSupplier

/** Mirrors fields that the existing forms actually render; the server still authorizes each save. */
export function canEditOperationsField(kind: 'order' | 'po' | 'case' | 'supplier', field: string | undefined, permissions: OperationsPermissions, row: EditableEntity) {
  const action = kind === 'order' ? 'save_order' : kind === 'po' ? 'save_po' : kind === 'case' ? 'save_case' : 'save_supplier'
  const allowed = kind === 'order' ? permissions.canEditOrder : kind === 'po' ? permissions.canManagePurchaseOrders : kind === 'case' ? permissions.canManageCases : permissions.canManageSuppliers
  if (!allowed || !row.allowedActions.includes(action)) return false
  if (!field) return true
  if (kind === 'order') {
    if (['salesOwnerId', 'invoiceAuthorId', 'handlerId', 'buyerId', 'financeOwnerId'].includes(field)) return permissions.canAssign
    if (['warrantyTerms', 'promisedMileage', 'promiseNotes', 'saleDate'].includes(field)) return permissions.canEditPromises
    return ['invoiceStatus', 'sellingPrice'].includes(field) && permissions.canEditInvoice
  }
  if (kind === 'supplier') return ['name', 'email', 'phone', 'address', 'notes'].includes(field) || field === 'ownerId' && permissions.canAssign || ['supplierStatus', 'restrictionReason'].includes(field) && permissions.canManageRestrictions
  if (kind === 'po') return ['reference', 'poStatus', 'description', 'expectedAmount', 'expectedOn', 'notes', 'supplierId'].includes(field) || field === 'buyerId' && permissions.canAssign
  if (field === 'assignedToId') return permissions.canAssign
  if (['expectedAmount', 'promisedOn', 'supplierId', 'purchaseOrderId'].includes(field)) return permissions.canEditCaseAmounts && 'kind' in row && row.kind !== 'support' && permissions.allowedCaseTypes.includes(row.kind)
  return ['title', 'caseStatus', 'dueOn', 'reason', 'notes'].includes(field)
}

export function recordCellTarget(kind: 'order' | 'po' | 'case', key: string, row: OperationsOrder | OperationsPurchaseOrder | OperationsCase, permissions: OperationsPermissions): OrderRecordLocation & { readOnly: boolean } {
  const location: OrderRecordLocation = kind === 'order' ? { section: 'overview' } : kind === 'po' ? { section: 'purchase-orders', poId: row.id } : { section: 'cases', caseId: row.id }
  if (key === 'orderNumber') return { section: 'overview', readOnly: true }
  if (financialFields.has(key)) return { ...location, section: 'financials', readOnly: true }
  if (kind === 'order' && ['createdAt', 'updatedAt', 'version'].includes(key)) return { section: 'activity', readOnly: true }
  if (kind !== 'order' && ['supplierName', 'supplierStatus', 'supplierId'].includes(key) && 'supplierId' in row && row.supplierId && permissions.canViewSuppliers) return { section: 'purchase-orders', supplierId: row.supplierId, readOnly: true }
  if (kind === 'case' && key === 'purchaseOrderId' && 'purchaseOrderId' in row && row.purchaseOrderId && permissions.canViewPurchaseOrders) return { section: 'purchase-orders', poId: row.purchaseOrderId, readOnly: true }
  const field = (kind === 'order' ? orderFields : kind === 'po' ? poFields : caseFields)[key]
  if (kind === 'order' && field) location.section = 'responsibilities'
  return field && canEditOperationsField(kind, field, permissions, row) ? { ...location, edit: kind, field, readOnly: false } : { ...location, readOnly: true }
}

export function supplierCellField(key: string) { return supplierFields[key] }
