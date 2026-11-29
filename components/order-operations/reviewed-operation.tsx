'use client'

import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, ShieldCheck } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { buttonClass, primaryButtonClass, Notice, OperationsRequestError, operationsRequest } from './shared'

export type ReviewField = { label: string; value: string }
export type OperationReview = {
  title: string
  description: string
  fields: ReviewField[]
  payload: Record<string, unknown>
  financial?: boolean
}
type FrozenReview = Omit<OperationReview, 'payload'> & { body: string }
type ReviewStatus = 'review' | 'saving' | 'uncertain' | 'stale' | 'rejected'

export function useReviewedOperation<Result>({ endpoint, validateReceipt, onSaved, onReload }: {
  endpoint: string
  validateReceipt: (value: unknown) => value is Result
  onSaved: (result: Result) => Promise<void> | void
  onReload: () => Promise<void> | void
}) {
  const [review, setReview] = useState<FrozenReview | null>(null)
  const [status, setStatus] = useState<ReviewStatus>('review')
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState('')
  const inFlight = useRef(false)

  useEffect(() => {
    if (status !== 'uncertain' && status !== 'saving') return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [status])

  function prepare(next: OperationReview) {
    if (inFlight.current || review) return
    setReview({ title: next.title, description: next.description, fields: next.fields.map(field => ({ ...field })), financial: next.financial, body: JSON.stringify(next.payload) })
    setStatus('review'); setConfirmed(false); setError(''); setReceipt('')
  }

  async function submit() {
    if (!review || !confirmed || inFlight.current || status === 'stale' || status === 'rejected') return
    inFlight.current = true
    setStatus('saving'); setError('')
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 120000)
    let result: Result
    try {
      const value = await operationsRequest(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: review.body, signal: controller.signal })
      if (!validateReceipt(value)) throw new OperationsRequestError('The response did not confirm the recorded action. Retry the identical reviewed request to check its result.', 200, true)
      const sent = JSON.parse(review.body) as Record<string, unknown>
      const received = value as Record<string, unknown>
      if ((typeof sent.requestId === 'string' && received.requestId !== sent.requestId) || (typeof sent.action === 'string' && received.action !== sent.action)) {
        throw new OperationsRequestError('The confirmation did not match this exact reviewed action. Retry the identical request to verify its result.', 200, true)
      }
      result = value
    } catch (cause) {
      const stale = cause instanceof OperationsRequestError && cause.status === 409
      const rejected = cause instanceof OperationsRequestError && cause.status >= 400 && cause.status < 500 && !stale
      setStatus(stale ? 'stale' : rejected ? 'rejected' : 'uncertain')
      setError(cause instanceof Error && cause.name !== 'AbortError' ? cause.message : 'Confirmation timed out. The server may have recorded the action. Retry the identical request to check it without creating a second action.')
      return
    } finally {
      clearTimeout(timeout)
      inFlight.current = false
    }
    setReview(null); setConfirmed(false); setStatus('review')
    setReceipt('The server confirmed this action was recorded. Refreshing the saved record…')
    try { await onSaved(result) } catch {
      setReceipt('The action was recorded, but the refreshed view is unavailable. Reload the record before making another change.')
    }
  }

  async function reload() {
    if (inFlight.current || status === 'uncertain') return
    setReview(null); setConfirmed(false); setError(''); setStatus('review')
    await onReload()
  }

  const dialog = <Dialog open={Boolean(review)} onOpenChange={open => { if (!open && status === 'review' && !inFlight.current) { setReview(null); setConfirmed(false) } }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" showCloseButton={status === 'review'}>
      <DialogHeader><DialogTitle className="flex items-center gap-2"><ShieldCheck className="size-5 text-primary" aria-hidden="true" />{review?.title ?? 'Review this action'}</DialogTitle><DialogDescription>{review?.description}</DialogDescription></DialogHeader>
      {error ? <Notice error>{error}</Notice> : null}
      {review ? <dl className="divide-y divide-border overflow-hidden rounded-xl border border-border">{review.fields.map((field, index) => <div key={`${field.label}-${index}`} className="grid gap-1 px-4 py-3 sm:grid-cols-[11rem_1fr]"><dt className="text-xs font-semibold text-muted-foreground">{field.label}</dt><dd className="whitespace-pre-wrap break-words text-sm">{field.value || 'Not provided'}</dd></div>)}</dl> : null}
      {review?.financial ? <p className="rounded-lg bg-amber-500/10 p-3 text-sm leading-6 text-amber-800 dark:text-amber-200">This records an existing financial action in the operations ledger. It does not send money, issue a provider refund, charge a card or pay a supplier.</p> : null}
      {status === 'uncertain' ? <Notice>The server may have saved this action. The retry retains the exact request ID, reviewed fields and version. Do not start another action for the same transaction while this result is unknown.</Notice> : null}
      {status === 'stale' ? <Notice>The saved record changed before this request was accepted. Reload it and review a new action against the current version.</Notice> : null}
      <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm leading-6"><input type="checkbox" checked={confirmed} disabled={status !== 'review'} onChange={event => setConfirmed(event.target.checked)} className="mt-1 size-4" /><span>I have reviewed these exact values and confirm recording this action.</span></label>
      <div className="flex flex-wrap justify-end gap-2">
        {status === 'review' ? <button type="button" className={buttonClass} onClick={() => { setReview(null); setConfirmed(false) }}>Back to edit</button> : null}
        {status === 'stale' || status === 'rejected' ? <button type="button" className={buttonClass} onClick={() => void reload()}>Reload and review the record</button>
          : <button type="button" className={primaryButtonClass} disabled={!confirmed || status === 'saving'} onClick={() => void submit()}>{status === 'saving' ? 'Recording reviewed action…' : status === 'uncertain' ? 'Retry the identical reviewed request' : 'Confirm and record'}</button>}
      </div>
    </DialogContent>
  </Dialog>

  return { prepare, dialog, pending: Boolean(review), receipt, clearReceipt: () => setReceipt(''), receiptView: receipt ? <p role="status" className="flex items-start gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden="true" />{receipt}</p> : null }
}
