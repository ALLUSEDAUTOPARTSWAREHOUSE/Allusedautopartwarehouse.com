'use client'

import type { OperationsCase, OperationsFinancials, OperationsOrder, OperationsPurchaseOrder, OperationsStaffOption, OperationsSupplier } from '@/lib/order-operations-policy'
import { displayValue, friendly, money, StatusBadge, when, type DeskColumn } from './shared'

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

export function supplierColumns(staff: OperationsStaffOption[], onOpen: (supplier: OperationsSupplier) => void): DeskColumn<OperationsSupplier>[] {
  return [
    { key: 'name', label: 'Supplier / yard', value: row => row.name, frozen: 'order', render: row => <button type="button" className="text-left font-semibold text-primary underline underline-offset-4" onClick={() => onOpen(row)}>{row.name}</button> },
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
}
