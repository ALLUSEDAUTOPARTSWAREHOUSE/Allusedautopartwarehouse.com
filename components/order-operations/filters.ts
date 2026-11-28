export const ORDER_DESK_TABS = [
  { key: 'orders', label: 'All orders' },
  { key: 'purchase_orders', label: 'Buying / POs' },
  { key: 'customer_refunds', label: 'Customer refunds' },
  { key: 'supplier_refunds', label: 'Supplier refunds' },
  { key: 'disputes', label: 'Disputes' },
  { key: 'support', label: 'Support cases' },
  { key: 'store_credit', label: 'Store credit' },
  { key: 'dnc', label: 'DNC yards' },
  { key: 'reports', label: 'Reports' },
] as const

export type OrderDeskTab = typeof ORDER_DESK_TABS[number]['key']
export type OrderDeskFilters = { tab: OrderDeskTab; q: string; status: string; month: string; ownerId: string; page: number }
export const DEFAULT_DESK_FILTERS: OrderDeskFilters = { tab: 'orders', q: '', status: '', month: '', ownerId: '', page: 1 }
export type OrderDeskQuery = { [key: string]: string | string[] | undefined }

export function parseDeskQuery(query: OrderDeskQuery): OrderDeskFilters | null {
  if (['tab', 'q', 'status', 'month', 'ownerId', 'page'].some(key => query[key] !== undefined && typeof query[key] !== 'string')) return null
  const tab = query.tab as string | undefined
  const q = (query.q as string | undefined)?.trim() ?? ''
  const status = query.status as string | undefined ?? ''
  const month = query.month as string | undefined ?? ''
  const ownerId = query.ownerId as string | undefined ?? ''
  const page = query.page as string | undefined ?? '1'
  if ((tab && !ORDER_DESK_TABS.some(item => item.key === tab)) || q.length > 160 || /[\u0000-\u001F]/.test(q)
    || (status && !/^[a-z_]{1,40}$/.test(status))
    || (month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))
    || (ownerId && !/^[a-zA-Z0-9_-]{1,120}$/.test(ownerId))
    || !/^[1-9]\d{0,4}$/.test(page) || Number(page) > 10000) return null
  return { tab: (tab || 'orders') as OrderDeskTab, q, status, month, ownerId, page: Number(page) }
}

export function deskPageQuery(filters: OrderDeskFilters) {
  const query = new URLSearchParams({ tab: filters.tab })
  if (filters.q) query.set('q', filters.q)
  if (filters.status) query.set('status', filters.status)
  if (filters.month) query.set('month', filters.month)
  if (filters.ownerId) query.set('ownerId', filters.ownerId)
  if (filters.page !== 1) query.set('page', String(filters.page))
  return query.toString()
}

export function validOrderRouteId(value: string) {
  return /^[a-zA-Z0-9_-]{1,100}$/.test(value)
}

export const ORDER_RECORD_TABS = [
  { key: 'overview', label: 'Customer & unit' }, { key: 'responsibilities', label: 'Team & promises' },
  { key: 'purchase-orders', label: 'Buying / POs' }, { key: 'cases', label: 'Cases & balances' },
  { key: 'financials', label: 'Ledger & gross profit' }, { key: 'activity', label: 'Activity timeline' },
  { key: 'tracking', label: 'Tracking & work reports' }, { key: 'order-ai', label: 'AI assistance' },
] as const
export type OrderRecordTab = typeof ORDER_RECORD_TABS[number]['key']
export type OrderRecordLocation = { section: OrderRecordTab; poId?: string; caseId?: string; supplierId?: string; entryId?: string; edit?: 'order' | 'po' | 'case' | 'supplier'; field?: string }
export const ORDER_EDITOR_FIELDS = ['salesOwnerId', 'invoiceAuthorId', 'handlerId', 'buyerId', 'financeOwnerId', 'warrantyTerms', 'promisedMileage', 'promiseNotes', 'saleDate', 'invoiceStatus', 'sellingPrice', 'name', 'email', 'phone', 'address', 'ownerId', 'notes', 'supplierStatus', 'restrictionReason', 'supplierId', 'reference', 'poStatus', 'description', 'expectedAmount', 'expectedOn', 'title', 'caseStatus', 'assignedToId', 'promisedOn', 'dueOn', 'reason', 'purchaseOrderId'] as const
const recordKeys = ['section', 'poId', 'caseId', 'supplierId', 'entryId', 'edit', 'field'] as const

/** Only known internal tabs, entity identifiers and real form fields can open. */
export function parseRecordQuery(query: Pick<URLSearchParams, 'getAll'>, hash = ''): OrderRecordLocation | null {
  if (recordKeys.some(key => query.getAll(key).length > 1)) return null
  const values = Object.fromEntries(recordKeys.map(key => [key, query.getAll(key)[0] || '']))
  const legacy = hash.replace(/^#/, '')
  const section = values.section || (ORDER_RECORD_TABS.some(tab => tab.key === legacy) ? legacy : values.poId || values.supplierId ? 'purchase-orders' : values.caseId ? 'cases' : values.entryId ? 'financials' : 'overview')
  if (!ORDER_RECORD_TABS.some(tab => tab.key === section) || ['poId', 'caseId', 'supplierId', 'entryId'].some(key => values[key] && !/^[a-zA-Z0-9_-]{1,120}$/.test(values[key]))
    || values.edit && !['order', 'po', 'case', 'supplier'].includes(values.edit)
    || values.field && (!values.edit || !(ORDER_EDITOR_FIELDS as readonly string[]).includes(values.field))
    || values.edit === 'po' && !values.poId || values.edit === 'case' && !values.caseId || values.edit === 'supplier' && !values.supplierId) return null
  return { section: section as OrderRecordTab, ...Object.fromEntries(recordKeys.filter(key => key !== 'section' && values[key]).map(key => [key, values[key]])) } as OrderRecordLocation
}

export function recordLocationQuery(location: OrderRecordLocation) {
  const query = new URLSearchParams()
  for (const key of recordKeys) if (location[key]) query.set(key, location[key]!)
  return query.toString()
}
export function orderRecordHref(base: string, orderId: string, location: OrderRecordLocation = { section: 'overview' }) {
  return `${base}/${encodeURIComponent(orderId)}?${recordLocationQuery(location)}`
}
