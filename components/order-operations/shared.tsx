'use client'

import Link from 'next/link'
import type { KeyboardEvent, ReactNode } from 'react'
import { AlertCircle, ArrowDownToLine, Loader2 } from 'lucide-react'

export const fieldClass = 'mt-1 block min-h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50'
export const buttonClass = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50'
export const primaryButtonClass = `${buttonClass} border-primary bg-primary text-primary-foreground hover:bg-primary/90`

export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '—'
  return typeof value === 'string' ? value : '—'
}

export const friendly = (value: string) => value.replaceAll('_', ' ')
export function when(value: string | null | undefined, dateOnly = false) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—'
  return dateOnly ? new Date(value).toLocaleDateString() : new Date(value).toLocaleString()
}
export function money(value: string | number | null | undefined, currency = 'USD') {
  const decimal = typeof value === 'number' && Number.isFinite(value) ? value.toFixed(2) : typeof value === 'string' ? value.trim() : ''
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(decimal)
  if (!match) return '—'
  const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(BigInt(match[2]))
  const symbol = currency === 'USD' ? '$' : `${currency} `
  return `${match[1]}${symbol}${whole}.${(match[3] ?? '').padEnd(2, '0')}`
}

/** Neutralize spreadsheet formulas, then quote every cell including multiline values. */
export function csvCell(value: unknown) {
  const raw = value === null || value === undefined ? '' : String(value).replaceAll('\u0000', '')
  const safe = /^[\s\uFEFF]*[=+@-]/.test(raw) || /^[\t\r\n]/.test(raw) ? `'${raw}` : raw
  return `"${safe.replaceAll('"', '""')}"`
}
export type DeskColumn<Row> = {
  key: string
  label: string
  value: (row: Row) => unknown
  render?: (row: Row) => ReactNode
  frozen?: 'order' | 'customer'
  /** A dedicated actions column already contains its own accessible controls. */
  interactive?: boolean
  action?: (row: Row) => DeskCellAction
}
export type DeskCellAction = { label: string; readOnly?: boolean } & ({ href: string; onOpen?: never } | { onOpen: () => void; href?: never })
export function tabKeyNavigation(event: KeyboardEvent<HTMLElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'))
  if (!tabs.length) return
  const current = tabs.indexOf(document.activeElement as HTMLButtonElement)
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
  event.preventDefault(); tabs[index].focus(); tabs[index].click()
}
export function pageCsv<Row>(columns: DeskColumn<Row>[], rows: Row[]) {
  return [columns.map(column => csvCell(column.label)).join(','), ...rows.map(row => columns.map(column => csvCell(column.value(row))).join(','))].join('\r\n')
}
export function downloadPage<Row>(filename: string, columns: DeskColumn<Row>[], rows: Row[]) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', pageCsv(columns, rows)], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename.replace(/[^a-zA-Z0-9._-]/g, '-')
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export class OperationsRequestError extends Error {
  constructor(message: string, readonly status = 0, readonly uncertain = false) { super(message) }
}

export async function operationsRequest(url: string, init?: RequestInit): Promise<unknown> {
  let response: Response
  try { response = await fetch(url, { cache: 'no-store', credentials: 'include', ...init }) } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') throw cause
    throw new OperationsRequestError('The response was not received. Check your connection and retry the same request.', 0, Boolean(init?.method && init.method !== 'GET'))
  }
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error.slice(0, 700) : `The request failed (HTTP ${response.status}).`
    throw new OperationsRequestError(error, response.status, response.status >= 500)
  }
  if (!data || typeof data !== 'object') throw new OperationsRequestError('The server response could not be verified. Reload the saved record before making a new change.', response.status, Boolean(init?.method && init.method !== 'GET'))
  return data
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div role={error ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-xl border p-4 text-sm leading-6 ${error ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-primary/20 bg-primary/5 text-foreground'}`}><AlertCircle className="mt-1 size-4 shrink-0" aria-hidden="true" /><div>{children}</div></div>
}

export function Loading({ children = 'Loading saved records…' }: { children?: ReactNode }) {
  return <p role="status" className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" />{children}</p>
}

export function StatusBadge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-muted-foreground">Not recorded</span>
  const tone = ['paid', 'completed', 'resolved', 'received', 'approved', 'active', 'delivered'].includes(value) ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
    : ['failed', 'denied', 'cancelled', 'blocked', 'disputed', 'dnc'].includes(value) ? 'border-destructive/20 bg-destructive/10 text-destructive'
      : 'border-border bg-muted text-muted-foreground'
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-sm font-medium capitalize leading-5 ${tone}`}>{friendly(value)}</span>
}

export function DataTable<Row>({ rows, columns, rowKey, rowHref, cellAction, selectedRow, label, empty, exportName, disabled = false }: {
  rows: Row[]; columns: DeskColumn<Row>[]; rowKey: (row: Row) => string; rowHref?: (row: Row) => string;
  cellAction?: (row: Row, column: DeskColumn<Row>) => DeskCellAction | null; selectedRow?: string;
  label: string; empty: string; exportName?: string; disabled?: boolean
}) {
  return <section aria-label={label} className="overflow-hidden rounded-xl border border-border bg-card">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3"><div><h2 className="text-sm font-semibold">{label}</h2><p className="mt-1 text-xs text-muted-foreground">{rows.length} rows on this permitted page · {columns.length} visible columns</p></div>{exportName ? <button type="button" disabled={disabled || !rows.length} onClick={() => downloadPage(exportName, columns, rows)} className={buttonClass}><ArrowDownToLine className="size-4" aria-hidden="true" />Export this page</button> : null}</header>
    {rows.length ? <div role="region" aria-label={`${label}, scroll horizontally for all columns`} tabIndex={0} className="max-h-[65vh] overflow-auto focus-visible:outline-2 focus-visible:outline-primary">
      <table className="w-max min-w-full border-separate border-spacing-0 text-left text-sm"><caption className="sr-only">{label}. Open a cell to view its exact record or permitted editor; read-only source and calculated values are labeled. CSV exports only the currently displayed permitted page.</caption><thead className="sticky top-0 z-20"><tr>{columns.map(column => <th key={column.key} scope="col" className={`border-b border-r border-border bg-muted px-3 py-3 font-semibold ${column.frozen === 'order' ? 'sticky left-0 z-30 w-44 min-w-44 max-w-44' : column.frozen === 'customer' ? 'w-52 min-w-52 max-w-52 md:sticky md:left-44 md:z-30' : 'min-w-40'}`}>{column.label}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={rowKey(row)} aria-selected={selectedRow === rowKey(row) || undefined} className="group">{columns.map(column => {
        const content = column.render ? column.render(row) : displayValue(column.value(row))
        const action = column.interactive ? null : cellAction?.(row, column) ?? column.action?.(row) ?? (rowHref ? { href: rowHref(row), label: `Open ${column.label} for record ${rowKey(row)}` } : null)
        const actionLabel = action ? `${column.label}: ${displayValue(column.value(row)).slice(0, 180)}. ${action.label}${action.readOnly ? ' · Read only' : ''}` : ''
        const actionClass = 'block min-h-10 w-full rounded-sm p-1 text-left whitespace-pre-wrap break-words text-foreground underline decoration-primary/20 underline-offset-4 hover:bg-primary/5 hover:decoration-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50'
        return <td key={column.key} className={`border-b border-r border-border bg-card px-3 py-3 align-top group-hover:bg-muted/60 ${column.frozen === 'order' ? 'sticky left-0 z-10 w-44 min-w-44 max-w-44' : column.frozen === 'customer' ? 'w-52 min-w-52 max-w-52 md:sticky md:left-44 md:z-10' : 'min-w-40 max-w-80'}`}>
          {action ? disabled ? <button type="button" disabled aria-label={actionLabel} title={actionLabel} className={actionClass}>{content}</button> : action.href ? <Link href={action.href} prefetch={false} aria-label={actionLabel} title={actionLabel} className={actionClass}>{content}</Link> : <button type="button" onClick={action.onOpen} aria-label={actionLabel} title={actionLabel} className={actionClass}>{content}</button> : <div className="whitespace-pre-wrap break-words">{content}</div>}
        </td>
      })}</tr>)}</tbody></table>
    </div> : <p className="p-8 text-center text-sm text-muted-foreground">{empty}</p>}
    {rows.length ? <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">Open any data cell with a click or Tab then Enter. Source identifiers, audit values and calculated amounts are read only; available changes use an explicit review before saving. Scroll horizontally for all columns.</p> : null}
  </section>
}

export function DetailFields({ items }: { items: { label: string; value: ReactNode }[] }) {
  return <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">{items.map(item => <div key={item.label} className="min-w-0"><dt className="text-sm font-medium text-muted-foreground">{item.label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm">{item.value ?? '—'}</dd></div>)}</dl>
}
