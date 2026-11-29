import { z } from 'zod'
import type { StaffDepartmentRole } from '@/lib/staff-access'

export const OPERATIONS_VIEWS = ['orders', 'purchase_orders', 'cases', 'suppliers', 'reports'] as const
export const OPERATIONS_PO_STATUSES = ['draft', 'sent', 'confirmed', 'received', 'cancelled'] as const
export const OPERATIONS_CASE_TYPES = ['customer_refund', 'supplier_recovery', 'dispute', 'support', 'store_credit'] as const
export const OPERATIONS_CASE_STATUSES = ['open', 'in_progress', 'awaiting_customer', 'awaiting_supplier', 'approved', 'partially_settled', 'settled', 'resolved', 'cancelled'] as const
export const OPERATIONS_INVOICE_STATUSES = ['not_recorded', 'draft', 'issued', 'paid', 'void'] as const
export const OPERATIONS_LEDGER_CATEGORIES = ['cost_price', 'own_shipping', 'additional_shipping', 'customer_refund_dispute', 'return_shipment', 'replacement_buy', 'replacement_shipment', 'yard_refund', 'write_off'] as const
export const OPERATIONS_ENTRY_CATEGORIES = [...OPERATIONS_LEDGER_CATEGORIES, 'store_credit_redemption', 'case_write_off'] as const
export type OperationsView = typeof OPERATIONS_VIEWS[number]
export type OperationsPoStatus = typeof OPERATIONS_PO_STATUSES[number]
export type OperationsCaseType = typeof OPERATIONS_CASE_TYPES[number]
export type OperationsCaseStatus = typeof OPERATIONS_CASE_STATUSES[number]
export type OperationsLedgerCategory = typeof OPERATIONS_LEDGER_CATEGORIES[number]
export type OperationsEntryCategory = typeof OPERATIONS_ENTRY_CATEGORIES[number]
export type OperationsRole = StaffDepartmentRole | 'owner'
export const OPERATIONS_CATEGORY_LABELS: Record<OperationsEntryCategory, string> = {
  cost_price: 'Purchase cost', own_shipping: 'Own shipping', additional_shipping: 'Additional shipping',
  customer_refund_dispute: 'Customer refund or dispute loss', return_shipment: 'Return freight', replacement_buy: 'Replacement purchase',
  replacement_shipment: 'Replacement freight', yard_refund: 'Supplier refund received', write_off: 'Additional loss',
  store_credit_redemption: 'Store credit redeemed', case_write_off: 'Unrecovered case balance closed',
}
const line = (max: number) => z.string().trim().max(max).refine(value => !/[\u0000-\u001f]/.test(value), 'Use a single line of text.')
const notes = z.string().trim().max(4000).refine(value => !/[\u0000\u0008\u000b\u000c]/.test(value), 'Unsupported control character.')
export const operationsOrderIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/)
const staffId = z.string().regex(/^[A-Za-z0-9_-]{1,120}$/)
const version = z.number().int().min(0).max(2147483646)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}, 'Use a valid calendar date.')
export const operationsMoneySchema = z.string().trim().regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/, 'Use an amount from 0.00 to 99999999.99 with at most two decimals.')
const positiveMoney = operationsMoneySchema.refine(value => /[1-9]/.test(value), 'Enter an amount greater than zero.')
export function operationsCents(value: string): bigint {
  const parsed = operationsMoneySchema.parse(value)
  const [whole, fraction = ''] = parsed.split('.')
  return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, '0'))
}
export function operationsAmount(cents: bigint | string): string {
  const value = typeof cents === 'bigint' ? cents : BigInt(cents)
  const absolute = value < BigInt(0) ? -value : value
  return `${value < BigInt(0) ? '-' : ''}${absolute / BigInt(100)}.${String(absolute % BigInt(100)).padStart(2, '0')}`
}
export const operationsQuerySchema = z.object({
  view: z.enum(OPERATIONS_VIEWS).default('orders'), q: line(160).default(''), status: line(40).optional(),
  caseType: z.enum(OPERATIONS_CASE_TYPES).optional(), month: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/).optional(),
  ownerId: staffId.optional(), page: z.coerce.number().int().min(1).max(10000).default(1),
}).strict()
export type OperationsQuery = z.infer<typeof operationsQuerySchema>
const orderChanges = z.object({
  salesOwnerId: staffId.nullable().optional(), invoiceAuthorId: staffId.nullable().optional(), handlerId: staffId.nullable().optional(),
  buyerId: staffId.nullable().optional(), financeOwnerId: staffId.nullable().optional(),
  warrantyTerms: notes.optional(), promisedMileage: z.number().int().min(0).max(3000000).nullable().optional(),
  promiseNotes: notes.optional(), saleDate: day.nullable().optional(),
  invoiceStatus: z.enum(OPERATIONS_INVOICE_STATUSES).optional(), sellingPrice: operationsMoneySchema.nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'Provide a change.')
const supplierChanges = z.object({
  name: line(180).refine(value => !!value).optional(), email: z.union([z.string().trim().email().max(200), z.literal('')]).optional(),
  phone: line(50).optional(), address: notes.optional(), notes: notes.optional(),
  status: z.enum(['active', 'dnc']).optional(), restrictionReason: notes.optional(), ownerId: staffId.nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'Provide a change.')
const poChanges = z.object({
  supplierId: z.string().uuid().optional(), buyerId: staffId.nullable().optional(),
  status: z.enum(OPERATIONS_PO_STATUSES).optional(), reference: line(160).optional(), description: notes.optional(),
  expectedAmount: operationsMoneySchema.optional(), expectedOn: day.nullable().optional(), notes: notes.optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'Provide a change.')
const caseChanges = z.object({
  kind: z.enum(OPERATIONS_CASE_TYPES).optional(), title: line(180).refine(value => !!value).optional(),
  status: z.enum(OPERATIONS_CASE_STATUSES).optional(), assignedToId: staffId.nullable().optional(),
  supplierId: z.string().uuid().nullable().optional(), purchaseOrderId: z.string().uuid().nullable().optional(),
  reason: notes.optional(), notes: notes.optional(), expectedAmount: operationsMoneySchema.optional(),
  promisedOn: day.nullable().optional(), dueOn: day.nullable().optional(),
}).strict().refine(value => Object.keys(value).length > 0, 'Provide a change.')
const envelope = { requestId: z.string().uuid(), expectedVersion: version }
const evidence = { amount: positiveMoney, occurredOn: day, reference: line(160).refine(value => value.length >= 3, 'Provide the recorded evidence reference.'), note: notes }
export const operationsMutationSchema = z.discriminatedUnion('action', [
  z.object({ ...envelope, action: z.literal('save_order'), orderId: operationsOrderIdSchema, changes: orderChanges }).strict(),
  z.object({ ...envelope, action: z.literal('save_supplier'), supplierId: z.string().uuid().nullable(), changes: supplierChanges }).strict(),
  z.object({ ...envelope, action: z.literal('save_po'), orderId: operationsOrderIdSchema, purchaseOrderId: z.string().uuid().nullable(), changes: poChanges }).strict(),
  z.object({ ...envelope, action: z.literal('save_case'), orderId: operationsOrderIdSchema, caseId: z.string().uuid().nullable(), changes: caseChanges }).strict(),
  z.object({ ...envelope, action: z.literal('post_ledger'), orderId: operationsOrderIdSchema, category: z.enum(OPERATIONS_LEDGER_CATEGORIES), ...evidence }).strict(),
  z.object({ ...envelope, action: z.literal('record_po_payment'), purchaseOrderId: z.string().uuid(), kind: z.enum(['charge', 'refund']), costCategory: z.enum(['cost_price', 'own_shipping', 'additional_shipping', 'replacement_buy', 'replacement_shipment']).optional(), ...evidence }).strict(),
  z.object({ ...envelope, action: z.literal('record_case_entry'), caseId: z.string().uuid(), kind: z.enum(['settlement', 'write_off']), ...evidence }).strict(),
  z.object({ ...envelope, action: z.literal('reverse_entry'), orderId: operationsOrderIdSchema, entryId: z.string().uuid(), occurredOn: day, reference: line(160).refine(value => value.length >= 3), note: notes.refine(value => value.length >= 5, 'Explain the correction.') }).strict(),
])
export type OperationsMutation = z.infer<typeof operationsMutationSchema>
export type OperationsAction = OperationsMutation['action']
export interface OperationsActor { id: string; name: string; role: OperationsRole; allAccess: boolean }
export interface OperationsStaffOption { id: string; name: string; role: StaffDepartmentRole }
export interface OperationsPermissions {
  canViewFinancials: boolean; canEditOrder: boolean; canEditPromises: boolean; canEditInvoice: boolean; canAssign: boolean;
  canManageSuppliers: boolean; canManageRestrictions: boolean; canManagePurchaseOrders: boolean; canRecordPurchases: boolean;
  canManageCases: boolean; canPostLedger: boolean; canReverseLedger: boolean;
  canViewSuppliers: boolean; canViewPurchaseOrders: boolean; canEditCaseAmounts: boolean; canApproveCases: boolean; canRecordSettlements: boolean;
  allowedCaseTypes: OperationsCaseType[];
}
export interface OperationsOrder {
  id: string; orderNumber: string; status: string; customerName: string | null; customerEmail: string | null; customerPhone: string | null;
  shippingAddress: string | null; billingAddress: string | null; addressType: 'commercial' | 'residential' | null; liftgateRequired: boolean | null;
  items: Array<{ productId: string; name: string; quantity: number; unitPrice: string | null; productPath: string | null }>; itemsOmitted: number;
  sourceTotal: string | null; sellingPrice: string | null; sellingPriceSource: 'recorded_override' | 'source_order_total'; currency: 'USD';
  salesOwnerId: string | null; invoiceAuthorId: string | null; handlerId: string | null; buyerId: string | null; financeOwnerId: string | null;
  warrantyTerms: string; promisedMileage: number | null; promiseNotes: string; saleDate: string | null;
  invoiceStatus: typeof OPERATIONS_INVOICE_STATUSES[number]; version: number; createdAt: string; updatedAt: string;
  sourceUrl: string; allowedActions: OperationsAction[];
}
export interface OperationsSupplier {
  id: string; name: string; email: string; phone: string; address: string; notes: string; status: 'active' | 'dnc';
  restrictionReason: string; ownerId: string | null; version: number; createdAt: string; updatedAt: string; allowedActions: OperationsAction[];
}
export interface OperationsPurchaseOrder {
  id: string; orderId: string; orderNumber: string; supplierId: string; supplierName: string; supplierStatus: 'active' | 'dnc';
  buyerId: string | null; status: OperationsPoStatus; reference: string; description: string; expectedAmount: string;
  chargedAmount: string; refundedAmount: string; differenceAmount: string; expectedOn: string | null; notes: string;
  version: number; createdAt: string; updatedAt: string; sourceUrl: string; allowedActions: OperationsAction[];
}
export interface OperationsCase {
  id: string; orderId: string; orderNumber: string; kind: OperationsCaseType; title: string; status: OperationsCaseStatus;
  assignedToId: string | null; supplierId: string | null; purchaseOrderId: string | null; reason: string; notes: string;
  expectedAmount: string; settledAmount: string; writtenOffAmount: string; balanceAmount: string; promisedOn: string | null; dueOn: string | null;
  version: number; createdAt: string; updatedAt: string; sourceUrl: string; allowedActions: OperationsAction[];
}
export interface OperationsLedgerEntry {
  id: string; orderId: string; purchaseOrderId: string | null; caseId: string | null; category: OperationsEntryCategory;
  amount: string; direction: 'posted' | 'reversal'; reversesId: string | null; reversedById: string | null;
  occurredOn: string; reference: string; note: string; actorName: string; createdAt: string; allowedActions: OperationsAction[];
}
export interface OperationsFinancials {
  currency: 'USD'; sellingPrice: string; costPrice: string; ownShipping: string; additionalShipping: string; totalBuy: string;
  gp: string | null; customerRefundDispute: string; returnShipment: string; replacementBuy: string; replacementShipment: string;
  yardRefund: string; finalGp: string | null; writeOff: string; afterWriteOff: string | null; hasRecordedCosts: boolean; entryCount: number; note: string;
}
export interface OperationsEvent {
  id: string; entityType: string; entityId: string; action: string; actorName: string; actorRole: string;
  summary: string; changedFields: string[]; createdAt: string;
}
export interface OperationsSummary { orders: number; purchaseOrders: number; openCases: number; dncSuppliers: number }
export interface OperationsReport {
  orders: number; ordersWithRecordedCosts: number; sellingPrice: string; totalBuy: string; finalGp: string; afterWriteOff: string;
  customerRefundBalance: string; supplierRecoveryBalance: string; storeCreditBalance: string; currency: 'USD'; note: string;
}
export interface OrderOperationsIndex {
  available: true; view: OperationsView; items: Array<OperationsOrder | OperationsSupplier | OperationsPurchaseOrder | OperationsCase>;
  pagination: { page: number; pageSize: number; total: number; hasMore: boolean }; summary: OperationsSummary;
  actor: OperationsActor; permissions: OperationsPermissions; staff: OperationsStaffOption[]; checkedAt: string; report: OperationsReport | null;
  financialsByOrderId: Record<string, OperationsFinancials>;
  scope: string;
}
export interface OrderOperationsDetail {
  order: OperationsOrder; suppliers: OperationsSupplier[]; purchaseOrders: OperationsPurchaseOrder[]; cases: OperationsCase[];
  ledger: OperationsLedgerEntry[]; events: OperationsEvent[]; financials: OperationsFinancials | null; staff: OperationsStaffOption[];
  actor: OperationsActor; permissions: OperationsPermissions; checkedAt: string;
  limits: { purchaseOrders: number; cases: number; ledger: number; events: number; suppliers: number };
  truncated: { purchaseOrders: boolean; cases: boolean; ledger: boolean; events: boolean; suppliers: boolean };
}
export interface OperationsReceipt {
  success: true; requestId: string; action: OperationsAction; entityId: string; orderId: string | null; supplierId: string | null;
  version: number; duplicate: boolean; message: string;
}
