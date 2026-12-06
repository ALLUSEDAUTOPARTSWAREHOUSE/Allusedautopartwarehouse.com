'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { AlertCircle, CheckCircle2, Loader2, Mail, RefreshCw, ShieldCheck, UserPlus } from 'lucide-react'
import { STAFF_ROLES, STAFF_ROLE_LABELS, type StaffDepartmentRole } from '@/lib/staff-access'
import type { StaffProvisioningInput, StaffProvisioningResult } from '@/lib/staff-provisioning-policy'
import { INVITATION_LABELS } from '@/components/admin/team-user-form'
import { createQuickInviteRequest, QuickInviteError, readQuickInvite, submitQuickInvite } from '@/components/admin/assistant-quick-invite-client'

function when(value: string | null): string {
  return value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Not recorded'
}

/** This card renders a checked server receipt, not a generated claim that an account was created. */
export function StaffProvisioningCard({ result, refreshing = false, error = '', onRefresh }: {
  result: StaffProvisioningResult
  refreshing?: boolean
  error?: string
  onRefresh?: () => void
}) {
  const uncertain = result.provisioningStatus === 'unknown'
  const problem = result.provisioningStatus === 'failed' || result.provisioningStatus === 'blocked'
  const accepted = result.provisioningStatus !== 'blocked' && result.invitation.status === 'accepted'
  const badge = uncertain ? 'Pending · send unconfirmed' : result.invitation.status === 'failed' ? 'Failed to send' : result.provisioningStatus === 'blocked' ? 'Needs review' : INVITATION_LABELS[result.invitation.status]
  return <section aria-label="User invitation result" className="space-y-4 rounded-xl border border-border bg-card p-4 text-sm">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-center gap-2 font-semibold">
        {problem || uncertain ? <AlertCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" /> : <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />}
        <h3>{result.provisioningStatus === 'blocked' ? 'Saved account needs review' : accepted ? 'Own-login setup accepted' : 'Staff profile recorded'}</h3>
      </div>
      <span className={`rounded-full border px-2.5 py-1 text-sm font-semibold ${problem || uncertain ? 'border-amber-500/40 text-amber-700 dark:text-amber-300' : 'border-primary/30 text-primary'}`}>{badge}</span>
    </div>
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      <div><dt className="text-muted-foreground">Name</dt><dd className="break-words font-medium">{result.staff.name}</dd>{result.nameProvisional ? <dd className="text-xs text-muted-foreground">Provisional name from the email; editable in Users &amp; access.</dd> : null}</div>
      <div><dt className="text-muted-foreground">Work email</dt><dd className="break-all font-medium">{result.staff.email}</dd></div>
      <div><dt className="text-muted-foreground">Department</dt><dd className="font-medium">{STAFF_ROLE_LABELS[result.staff.role]}</dd></div>
      <div><dt className="text-muted-foreground">Current access</dt><dd className="font-medium">{result.staff.accessLevel === 'all' ? 'All access' : 'Limited access'} · {result.staff.status}</dd></div>
    </dl>
    <div role={problem ? 'alert' : 'status'} className="space-y-2 rounded-lg bg-muted/60 p-3">
      <p>{result.message}</p>
      <p className="text-muted-foreground">{result.invitation.message}</p>
      {result.invitation.deliveryState === 'accepted' && !accepted ? <p className="text-muted-foreground">The email provider accepted the invitation. Inbox delivery and the teammate’s password setup are not yet confirmed.</p> : null}
      {accepted ? <p className="text-muted-foreground">Accepted means the teammate completed password setup. It does not confirm a later sign-in.</p> : null}
      {uncertain ? <p className="text-muted-foreground">Check this same request before sending another invitation. A delivery confirmation has not been recorded.</p> : null}
      {problem ? <p className="text-muted-foreground">Review this existing account in Users &amp; access. This result does not confirm that a new setup email was sent.</p> : null}
    </div>
    {error ? <p role="alert" className="text-destructive">{error}</p> : null}
    <div className="flex flex-wrap items-center gap-3">
      {onRefresh ? <button type="button" onClick={onRefresh} disabled={refreshing} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 font-medium hover:bg-muted disabled:opacity-50">{refreshing ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}Check invitation status</button> : null}
      <Link href="/admin/team" className="font-semibold text-primary underline">Open Users &amp; access</Link>
    </div>
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer font-medium">Request and invitation timestamps</summary>
      <dl className="mt-2 grid gap-2">
        <div><dt>Request reference</dt><dd className="break-all font-mono">{result.requestId}</dd></div>
        <div><dt>Staff reference</dt><dd className="break-all font-mono">{result.staff.id}</dd></div>
        <div><dt>Invitation created</dt><dd>{when(result.invitation.createdAt)}</dd></div>
        <div><dt>Setup link expires</dt><dd>{when(result.invitation.expiresAt)}</dd></div>
        <div><dt>Password setup accepted</dt><dd>{when(result.invitation.acceptedAt)}</dd></div>
      </dl>
    </details>
  </section>
}

export function StaffProvisioningToolCard({ initialResult }: { initialResult: StaffProvisioningResult }) {
  const [result, setResult] = useState(initialResult)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const checking = useRef(false)

  async function refresh() {
    if (checking.current) return
    checking.current = true
    setBusy(true)
    setError('')
    try { setResult(await readQuickInvite(result.requestId)) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The invitation status could not be read. No new invitation was sent.') }
    finally { checking.current = false; setBusy(false) }
  }

  return <StaffProvisioningCard result={result} refreshing={busy} error={error} onRefresh={() => { void refresh() }} />
}

export function AssistantQuickInvite({ disabled = false }: { disabled?: boolean }) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<StaffDepartmentRole>('sales_agent')
  const [request, setRequest] = useState<StaffProvisioningInput | null>(null)
  const [result, setResult] = useState<StaffProvisioningResult | null>(null)
  const [busy, setBusy] = useState<'send' | 'check' | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState('')
  const working = useRef(false)
  const emailId = useId()
  const roleId = useId()
  const helpId = useId()
  const locked = Boolean(busy || uncertain || result)
  const canContinueInvitation = result?.invitation.status === 'not_invited' && result.provisioningStatus === 'pending'

  async function send(event?: FormEvent) {
    event?.preventDefault()
    if (working.current || disabled || (result && !canContinueInvitation)) return
    let exactRequest: StaffProvisioningInput
    try {
      exactRequest = request ?? createQuickInviteRequest(email, role, crypto.randomUUID())
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The request could not be prepared. Reload this page before trying again.')
      return
    }
    working.current = true
    setRequest(exactRequest)
    setBusy('send')
    setError('')
    try {
      const receipt = await submitQuickInvite(exactRequest)
      setResult(receipt)
      setUncertain(receipt.provisioningStatus === 'unknown')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The invitation outcome could not be confirmed.')
      setUncertain(!(failure instanceof QuickInviteError) || failure.uncertain)
    } finally {
      working.current = false
      setBusy(null)
    }
  }

  async function refresh() {
    if (!request || working.current) return
    working.current = true
    setBusy('check')
    setError('')
    try {
      const receipt = await readQuickInvite(request.requestId)
      if (receipt.provisioningStatus !== 'blocked' && (receipt.staff.email.toLowerCase() !== request.email.toLowerCase() || receipt.staff.role !== request.role)) throw new QuickInviteError('The saved status does not match this email and department. Review Users & access before repeating this request.', true)
      setResult(receipt)
      setUncertain(receipt.provisioningStatus === 'unknown')
    } catch (failure) {
      const missing = failure instanceof QuickInviteError && failure.status === 404
      setError(missing ? 'No saved result is available for this request yet. You can retry the identical request; do not start a new request for the same email.' : failure instanceof Error ? failure.message : 'The request status could not be confirmed. No new invitation was sent.')
      if (!result) setUncertain(true)
    } finally {
      working.current = false
      setBusy(null)
    }
  }

  function changeEmail(value: string) {
    if (locked || disabled) return
    setEmail(value)
    setRequest(null)
    setError('')
  }

  function changeRole(value: string) {
    if (locked || disabled || !(STAFF_ROLES as readonly string[]).includes(value)) return
    setRole(value as StaffDepartmentRole)
    setRequest(null)
    setError('')
  }

  function newRequest() {
    if (busy || uncertain || !result) return
    setEmail('')
    setRole('sales_agent')
    setRequest(null)
    setResult(null)
    setError('')
  }

  return <section className="space-y-4" aria-label="Create a Limited user by email">
    <div className="space-y-2 text-sm">
      <p className="font-semibold">Enter one work email. We create the Limited-access account and email its own-login setup invitation.</p>
      <p id={helpId} className="text-muted-foreground">Sales is selected by default. A name is not required here; the account receives a provisional name you can edit later. Selecting Create &amp; email invitation authorizes this exact action immediately.</p>
      <p className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" /><span>Limited access covers the chosen department’s assigned work. Admin settings and user management stay unavailable. Use <Link href="/admin/team" className="font-semibold text-primary underline">Users &amp; access</Link> to review All access or change an existing account.</span></p>
    </div>
    <form onSubmit={send} className="space-y-4" aria-label="Email-only teammate invitation">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,0.55fr)]">
        <div className="space-y-1.5">
          <label htmlFor={emailId} className="text-sm font-semibold">Work email</label>
          <input id={emailId} name="email" type="email" required maxLength={200} autoComplete="email" inputMode="email" value={email} disabled={disabled || locked} aria-describedby={helpId} onChange={event => changeEmail(event.target.value)} placeholder="teammate@company.com" className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm disabled:opacity-60" />
        </div>
        <div className="space-y-1.5">
          <label htmlFor={roleId} className="text-sm font-semibold">Department role</label>
          <select id={roleId} name="role" value={role} disabled={disabled || locked} onChange={event => changeRole(event.target.value)} className="w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm disabled:opacity-60">{STAFF_ROLES.map(value => <option key={value} value={value}>{STAFF_ROLE_LABELS[value]}</option>)}</select>
        </div>
      </div>
      {!result ? <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={disabled || Boolean(busy) || !email.trim()} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy === 'send' ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Mail className="size-4" aria-hidden="true" />}{busy === 'send' ? 'Creating account and checking invitation…' : uncertain ? 'Retry same request' : 'Create & email invitation'}</button>
        {request ? <button type="button" disabled={Boolean(busy)} onClick={() => { void refresh() }} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2.5 text-sm font-medium hover:bg-muted disabled:opacity-50">{busy === 'check' ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}Check this request</button> : null}
      </div> : null}
    </form>
    {error && !result ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error} <Link href="/admin/team" className="font-semibold underline">Review Users &amp; access</Link>.</p> : null}
    {request && !result ? <div className="space-y-1 rounded-lg bg-muted/60 p-3 text-sm" role="status"><p>{uncertain ? 'Outcome unconfirmed. The email, department and request reference are preserved for a safe retry.' : busy ? 'Waiting for the saved account and invitation result.' : 'This exact request reference is retained until the input changes.'}</p><p className="break-all font-mono text-xs text-muted-foreground">{request.requestId}</p></div> : null}
    {result ? <>
      <StaffProvisioningCard result={result} refreshing={Boolean(busy)} error={error} onRefresh={() => { void refresh() }} />
      {canContinueInvitation ? <button type="button" onClick={() => { void send() }} disabled={disabled || Boolean(busy)} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy === 'send' ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Mail className="size-4" aria-hidden="true" />}Continue invitation for this user</button> : null}
      {!uncertain && !canContinueInvitation ? <button type="button" onClick={newRequest} disabled={Boolean(busy)} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50"><UserPlus className="size-4" aria-hidden="true" />Create another user</button> : null}
    </> : null}
    <p className="text-xs text-muted-foreground">This explicit account action uses the portal’s user and email services. It does not need a model response. Emails mentioned in ordinary chat, customer records or pasted content do not authorize account creation.</p>
  </section>
}
