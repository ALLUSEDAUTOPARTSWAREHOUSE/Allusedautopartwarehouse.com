'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Users, Headset, Code2, ShoppingCart, Receipt, Plus, Pencil, Trash2, Mail, Phone, Loader2, ShieldCheck, LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import {
  ACCESS_DESCRIPTIONS, ACCESS_LABELS, EMPTY_USER_FORM, INVITATION_LABELS, TeamRequestError, isTeamUser,
  needsAllAccessConfirmation, readTeamInvitation, revokeTeamInvitation, saveTeamPassword, saveTeamProfile, sendTeamInvitation, teamRequest, userForm,
  type StaffRole, type TeamUser, type TeamUserForm,
} from '@/components/admin/team-user-form'

const ROLE_META: Record<StaffRole, { label: string; singular: string; icon: typeof Users; color: string }> = {
  sales_agent: { label: 'Sales Agents', singular: 'Sales Agent', icon: Users, color: 'text-blue-500' },
  support_team: { label: 'Support Team', singular: 'Support Team', icon: Headset, color: 'text-emerald-500' },
  buying_team: { label: 'Buying Team', singular: 'Buying Team', icon: ShoppingCart, color: 'text-amber-500' },
  finance_team: { label: 'Finance Team', singular: 'Finance Team', icon: Receipt, color: 'text-cyan-500' },
  developer_team: { label: 'Developer Team', singular: 'Developer Team', icon: Code2, color: 'text-purple-500' },
}

function messageFrom(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback
}
type UserField = 'name' | 'email' | 'phone' | 'role' | 'department' | 'title' | 'notes' | 'access' | 'invitation' | 'status' | 'audit'
const USER_FIELD_LABELS: Record<UserField, string> = { name: 'Name', email: 'Email', phone: 'Phone', role: 'Department role', department: 'Department name', title: 'Title', notes: 'Internal notes', access: 'Portal access', invitation: 'Invitation & login setup', status: 'Active status', audit: 'User identity & audit dates' }
const fieldAction = 'rounded px-1 py-0.5 text-left hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50'
const displayDate = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Unavailable'

export function TeamDirectoryClient() {
  const router = useRouter()
  const formId = useId()
  const [staff, setStaff] = useState<TeamUser[] | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<StaffRole | 'all'>('all')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [selectedField, setSelectedField] = useState<UserField>('name')
  const [editing, setEditing] = useState<TeamUser | null>(null)
  const [savedProfile, setSavedProfile] = useState<TeamUser | null>(null)
  const [form, setForm] = useState<TeamUserForm>({ ...EMPTY_USER_FORM })
  const [confirmAllAccess, setConfirmAllAccess] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [loginPassword, setLoginPassword] = useState('')
  const [loginMode, setLoginMode] = useState<'invite' | 'password' | 'none'>('invite')
  const [formError, setFormError] = useState<string | null>(null)
  const [mustReload, setMustReload] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null)
  const [pendingInviteIds, setPendingInviteIds] = useState<string[]>([])
  const saveInFlight = useRef(false)
  const memberActionInFlight = useRef(false)
  const loadSequence = useRef(0)
  const createInviteRequest = useRef<string | null>(null)
  const invitationRequests = useRef(new Map<string, { requestId: string; updatedAt: string }>())
  const editorRef = useRef<HTMLDivElement | null>(null)
  function retainInvitationRequest(id: string, request: { requestId: string; updatedAt: string }) {
    invitationRequests.current.set(id, request)
    setPendingInviteIds(current => current.includes(id) ? current : [...current, id])
  }
  function clearInvitationRequest(id: string) {
    invitationRequests.current.delete(id)
    setPendingInviteIds(current => current.filter(value => value !== id))
  }

  const loadStaff = useCallback(async (signal?: AbortSignal) => {
    const sequence = ++loadSequence.current
    setIsLoading(true)
    setLoadError(null)
    try {
      const data = await teamRequest('/api/admin/staff', { signal })
      if (!Array.isArray(data.staff) || !data.staff.every(isTeamUser)) {
        throw new Error('The directory response is incomplete. Access levels could not be verified.')
      }
      if (sequence === loadSequence.current && !signal?.aborted) setStaff(data.staff)
    } catch (failure) {
      if (signal?.aborted || sequence !== loadSequence.current) return
      if (failure instanceof TeamRequestError && failure.status === 401) {
        setStaff(null)
        router.push('/admin/login')
      }
      setLoadError(messageFrom(failure, 'Failed to load the team directory.'))
    } finally {
      if (sequence === loadSequence.current && !signal?.aborted) setIsLoading(false)
    }
  }, [router])

  useEffect(() => {
    const controller = new AbortController()
    void loadStaff(controller.signal)
    return () => controller.abort()
  }, [loadStaff])

  function rememberUser(member: TeamUser) {
    setStaff(current => current?.some(row => row.id === member.id)
      ? current.map(row => row.id === member.id ? { ...member, invitation: member.invitation || row.invitation } : row)
      : [member, ...(current ?? [])])
  }

  function openCreate() {
    setSelectedField('name')
    setEditing(null)
    setSavedProfile(null)
    setForm({ ...EMPTY_USER_FORM, role: activeTab === 'all' ? 'sales_agent' : activeTab })
    setConfirmAllAccess(false)
    setLoginPassword('')
    setLoginMode('invite')
    createInviteRequest.current = null
    setFormError(null)
    setMustReload(false)
    setDialogOpen(true)
  }

  function openEdit(member: TeamUser, focus: UserField = 'name') {
    if (saveInFlight.current || memberActionInFlight.current) return
    setSelectedField(focus)
    setEditing(member)
    setSavedProfile(null)
    setForm(userForm(member))
    setConfirmAllAccess(false)
    setLoginPassword('')
    setLoginMode('none')
    createInviteRequest.current = null
    setFormError(null)
    setMustReload(false)
    setDialogOpen(true)
  }

  function closeDialog() {
    if (saveInFlight.current) return
    if (savedProfile) setNotice(`Profile saved for ${savedProfile.name}. Login setup was not confirmed. Check invitation status or edit this same user before retrying.`)
    setLoginPassword('')
    setDialogOpen(false)
  }

  function updateForm(patch: Partial<TeamUserForm>) {
    setForm(current => ({ ...current, ...patch }))
    if ('accessLevel' in patch || 'email' in patch || 'name' in patch || 'role' in patch) setConfirmAllAccess(false)
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saveInFlight.current || mustReload) return
    if (loginMode === 'password' && !loginPassword) {
      setFormError('Enter a password to retry login setup, or keep the saved profile and close.')
      return
    }
    if (loginMode === 'password' && (loginPassword.length < 12 || loginPassword.length > 256)) {
      setFormError('Login password must be between 12 and 256 characters.')
      return
    }
    saveInFlight.current = true
    setIsSaving(true)
    setFormError(null)
    setError(null)
    setNotice(null)
    let persisted = savedProfile
    const wasNew = !editing
    try {
      if (!persisted) {
        persisted = await saveTeamProfile({ form, existing: editing, confirmAllAccess })
        // Persist the acknowledged ID before the separate credential request.
        // Retrying that request must never POST another profile.
        setEditing(persisted)
        setSavedProfile(persisted)
        setForm(userForm(persisted))
        rememberUser(persisted)
      }
      if (loginMode === 'password') await saveTeamPassword(persisted.id, loginPassword, persisted.updatedAt)
      if (loginMode === 'invite') {
        const requestId = createInviteRequest.current || crypto.randomUUID()
        createInviteRequest.current = requestId
        retainInvitationRequest(persisted.id, { requestId, updatedAt: persisted.updatedAt })
        const invitation = await sendTeamInvitation(persisted, requestId)
        clearInvitationRequest(persisted.id)
        rememberUser({ ...persisted, invitation })
        if (invitation.status === 'failed') setError(`${persisted.name}: profile saved. ${invitation.message}`)
        else setNotice(`${persisted.name}: profile saved. ${invitation.message}`)
      } else setNotice(loginMode === 'password'
        ? `${persisted.name}: profile saved and password setup confirmed. No invitation was sent.`
        : wasNew
          ? `${persisted.name} created with ${ACCESS_LABELS[persisted.accessLevel].toLowerCase()}. Set a password or send an invitation to enable a new login. No invitation was sent.`
          : `${persisted.name}: user details saved. No password change or invitation was requested.`)
      setSavedProfile(null)
      setLoginPassword('')
      setDialogOpen(false)
      if (loginMode !== 'invite') void loadStaff()
    } catch (failure) {
      const detail = messageFrom(failure, 'The save could not be confirmed.')
      if (persisted) {
        setFormError(`The profile is saved for ${persisted.name}, but ${loginMode === 'invite' ? 'invitation' : 'password'} setup was not confirmed. ${detail} Retry only this same saved user and request.`)
        if (failure instanceof TeamRequestError && failure.status === 409) setMustReload(true)
      } else {
        setFormError(detail)
        if (failure instanceof TeamRequestError && (failure.uncertain || failure.status === 409)) setMustReload(true)
      }
    } finally {
      saveInFlight.current = false
      setIsSaving(false)
    }
  }

  async function runMemberAction(member: TeamUser, action: 'invite' | 'refresh_invite' | 'revoke_invite' | 'delete' | 'status') {
    if (memberActionInFlight.current) return
    if (action === 'delete' && !confirm(`Remove ${member.name} (${member.email}) from the user directory? This cannot be undone.`)) return
    if (action === 'invite' && !invitationRequests.current.has(member.id) && member.invitation?.status !== 'not_invited'
      && !confirm(`Send a new setup invitation to ${member.email}? Any unused earlier setup link will be revoked. Provider acceptance does not confirm inbox delivery.`)) return
    if (action === 'revoke_invite' && !confirm(`Revoke all unused setup links for ${member.name}? This does not remove an existing password or active login.`)) return
    memberActionInFlight.current = true
    setBusyMemberId(member.id)
    setError(null)
    setNotice(null)
    try {
      if (action === 'invite') {
        const pending = invitationRequests.current.get(member.id) || { requestId: crypto.randomUUID(), updatedAt: member.updatedAt }
        retainInvitationRequest(member.id, pending)
        const invitation = await sendTeamInvitation({ id: member.id, updatedAt: pending.updatedAt }, pending.requestId)
        clearInvitationRequest(member.id)
        rememberUser({ ...member, invitation })
        if (invitation.status === 'failed') setError(invitation.message)
        else setNotice(invitation.message)
      } else if (action === 'refresh_invite') {
        const invitation = await readTeamInvitation(member.id)
        rememberUser({ ...member, invitation })
        setNotice(invitation.message)
      } else if (action === 'revoke_invite') {
        const invitation = await revokeTeamInvitation(member)
        clearInvitationRequest(member.id)
        rememberUser({ ...member, invitation })
        setNotice(invitation.message)
      } else if (action === 'delete') {
        const data = await teamRequest(`/api/admin/staff/${encodeURIComponent(member.id)}`, {
          method: 'DELETE', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedUpdatedAt: member.updatedAt }),
        })
        if (data.success !== true) throw new TeamRequestError('Removal could not be confirmed. Reload the directory before trying again.', undefined, true)
        setStaff(current => current?.filter(row => row.id !== member.id) ?? null)
        setNotice(`${member.name} was removed from the directory.`)
      } else {
        const status = member.status === 'active' ? 'inactive' : 'active'
        const data = await teamRequest(`/api/admin/staff/${encodeURIComponent(member.id)}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status, expectedUpdatedAt: member.updatedAt }),
        })
        if (data.success !== true || !isTeamUser(data.staff) || data.staff.id !== member.id || data.staff.status !== status) {
          throw new TeamRequestError('Status change could not be confirmed. Reload the directory before trying again.', undefined, true)
        }
        rememberUser(data.staff)
        setNotice(`${member.name} is now ${status}.`)
        void loadStaff()
      }
    } catch (failure) {
      setError(messageFrom(failure, 'The requested change could not be confirmed.'))
    } finally {
      memberActionInFlight.current = false
      setBusyMemberId(null)
    }
  }

  const filtered = staff?.filter(member => activeTab === 'all' || member.role === activeTab) ?? []
  const actionsDisabled = isLoading || staff === null || Boolean(loadError) || Boolean(busyMemberId) || isSaving
  const requiresConfirmation = !savedProfile && needsAllAccessConfirmation(form, editing)
  const currentEditing = editing ? staff?.find(member => member.id === editing.id) ?? editing : null
  const hasUnsavedProfile = Boolean(editing && JSON.stringify(form) !== JSON.stringify(userForm(editing)))
  const separateActionsDisabled = actionsDisabled || Boolean(savedProfile) || mustReload || hasUnsavedProfile

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Users & team access</h1>
          <p className="mt-1 text-sm text-muted-foreground">Create individual users, choose their department role, and manage portal access.</p>
        </div>
        <Button type="button" onClick={openCreate} disabled={actionsDisabled} className="gap-2">
          <Plus className="size-4" aria-hidden="true" />Create user
        </Button>
      </div>

      <section aria-labelledby="team-access-heading" className="mb-5 rounded-lg border border-border bg-card p-4">
        <h2 id="team-access-heading" className="font-semibold">Choose the access each person needs</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-border p-3">
            <p className="flex items-center gap-2 text-sm font-semibold"><LockKeyhole className="size-4" aria-hidden="true" />Limited access <span className="text-xs font-normal text-muted-foreground">Default for new users</span></p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{ACCESS_DESCRIPTIONS.limited}</p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4" aria-hidden="true" />All access</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{ACCESS_DESCRIPTIONS.all}</p>
          </div>
        </div>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          The department role controls the team workspace and customer-work email routing. Access level controls admin permissions.
          New users receive a secure setup invitation by default. Choose Limited or All access before creating the user.
          Pending means setup is incomplete; Accepted means the user has set a password. Email-provider acceptance is shown separately from delivery.
          Users sign in at <a className="text-primary underline" href="/staff/login">/staff/login</a>.
        </p>
      </section>

      {loadError ? (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <p>{loadError}</p>
          <p className="mt-1">{staff ? 'Previously loaded users remain visible. Reload before making changes.' : 'The directory could not be verified; an empty list is not being reported.'}</p>
          <Button type="button" variant="outline" className="mt-3" onClick={() => void loadStaff()}>Reload directory</Button>
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <p>{error}</p><Button type="button" variant="outline" className="mt-3" onClick={() => void loadStaff()}>Check current directory</Button>
        </div>
      ) : null}
      {notice ? <p role="status" className="mb-4 rounded-lg border border-border bg-muted/30 p-4 text-sm">{notice}</p> : null}

      <div role="group" aria-label="Filter users by department role" className="mb-6 flex flex-wrap gap-2">
        {(['all', ...Object.keys(ROLE_META)] as (StaffRole | 'all')[]).map(role => (
          <button
            type="button"
            key={role}
            aria-pressed={activeTab === role}
            onClick={() => setActiveTab(role)}
            className={`rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${activeTab === role ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card hover:border-primary/50'}`}
          >
            {role === 'all' ? 'All departments' : ROLE_META[role].label}
            {staff ? ` (${role === 'all' ? staff.length : staff.filter(member => member.role === role).length})` : ''}
          </button>
        ))}
      </div>

      {isLoading ? (
        <p role="status" className="flex items-center justify-center py-16 text-sm text-muted-foreground"><Loader2 className="mr-2 size-5 animate-spin" aria-hidden="true" />Loading user directory…</p>
      ) : staff && filtered.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border bg-card p-12 text-center text-sm text-muted-foreground">
          {staff.length === 0 ? 'No users have been created. Choose Create user to get started.' : 'No users match this department role.'}
        </p>
      ) : staff ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map(member => {
            const meta = ROLE_META[member.role]
            const Icon = meta.icon
            return (
              <article key={member.id} aria-label={`${member.name}, ${ACCESS_LABELS[member.accessLevel]}`} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-5">
                <div className="flex items-start justify-between gap-2">
                  <div><h2 className="font-semibold text-foreground"><button type="button" className={fieldAction} aria-label={`Edit name for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'name')}>{member.name}</button></h2><p className="text-xs text-muted-foreground"><button type="button" className={fieldAction} aria-label={`Edit title for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'title')}>{member.title || 'Add title'}</button></p></div>
                  <button
                    type="button"
                    aria-label={`Review status for ${member.name}`}
                    disabled={actionsDisabled}
                    className={`${fieldAction} rounded-full`}
                    onClick={() => openEdit(member, 'status')}
                  ><Badge variant={member.status === 'active' ? 'default' : 'secondary'}>{member.status}</Badge></button>
                </div>
                <div><button type="button" className={fieldAction} aria-label={`Edit access for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'access')}><Badge variant="outline" className={member.accessLevel === 'all' ? 'border-amber-500/50 text-amber-700 dark:text-amber-300' : ''}>{ACCESS_LABELS[member.accessLevel]}</Badge></button></div>
                <div className={`flex flex-wrap items-center gap-2 text-sm ${meta.color}`}><button type="button" className={`${fieldAction} inline-flex items-center gap-2`} aria-label={`Edit department role for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'role')}><Icon className="size-4 shrink-0" aria-hidden="true" />{meta.singular}</button><button type="button" className={`${fieldAction} text-xs text-muted-foreground`} aria-label={`Edit department name for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'department')}>{member.department || 'Add department name'}</button></div>
                <button type="button" className={`${fieldAction} text-xs leading-5 text-muted-foreground`} aria-label={`Review permissions for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'access')}>{member.accessLevel === 'all' ? 'Full admin dashboard and user management.' : member.role === 'developer_team' ? 'Developer workspace only. No admin user management or settings.' : member.role === 'buying_team' || member.role === 'finance_team' ? 'Assigned operational orders, purchase orders and cases according to department permissions. No companywide customer access or admin settings.' : 'Assigned sales and support records. No admin user management or settings.'}</button>
                <div className="space-y-1 text-sm text-muted-foreground">
                  <button type="button" className={`${fieldAction} flex w-full items-center gap-2`} aria-label={`Edit email for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'email')}><Mail className="size-3.5 shrink-0" aria-hidden="true" /><span className="break-all">{member.email}</span></button>
                  <button type="button" className={`${fieldAction} flex w-full items-center gap-2`} aria-label={`Edit phone for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'phone')}><Phone className="size-3.5" aria-hidden="true" />{member.phone || 'Add phone'}</button>
                  <button type="button" className={`${fieldAction} block w-full text-xs`} aria-label={`Edit internal notes for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'notes')}><span className="font-medium">Internal notes: </span><span className="line-clamp-2">{member.notes || 'None recorded'}</span></button>
                </div>
                <div className="rounded-md border border-border bg-muted/20 p-3 text-xs">
                  <button type="button" className={`${fieldAction} block w-full`} aria-label={`Review invitation for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'invitation')}><span className="flex items-center gap-2 font-medium">Invitation <Badge variant={member.invitation?.status === 'failed' ? 'destructive' : 'outline'}>{member.invitation ? INVITATION_LABELS[member.invitation.status] : 'Status unavailable'}</Badge></span><span className="mt-2 block leading-5 text-muted-foreground">{member.invitation?.message || 'Refresh the directory to read the saved invitation state.'}</span>{member.invitation?.acceptedAt ? <span className="mt-1 block text-muted-foreground">Setup completed: {displayDate(member.invitation.acceptedAt)}</span> : member.invitation?.expiresAt ? <span className="mt-1 block text-muted-foreground">Link expiry: {displayDate(member.invitation.expiresAt)}</span> : null}</button>
                </div>
                <div className="space-y-1 border-t border-border pt-2 text-xs text-muted-foreground">{[['User ID', member.id], ['Created', displayDate(member.createdAt)], ['Updated', displayDate(member.updatedAt)]].map(([label, value]) => <button type="button" key={label} className={`${fieldAction} block w-full break-all`} aria-label={`Review ${label.toLowerCase()} for ${member.name}`} disabled={actionsDisabled} onClick={() => openEdit(member, 'audit')}><span className="font-medium">{label}: </span>{value}</button>)}</div>
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <Button type="button" size="sm" variant="outline" className="flex-1 gap-1.5" aria-label={`Invite ${member.name}`} onClick={() => void runMemberAction(member, 'invite')} disabled={actionsDisabled || member.status !== 'active'}><Mail className="size-3.5" aria-hidden="true" />{pendingInviteIds.includes(member.id) ? 'Check invitation request' : member.invitation?.status === 'not_invited' ? 'Send invitation' : 'Resend invitation'}</Button>
                  <Button type="button" size="sm" variant="outline" aria-label={`Refresh invitation for ${member.name}`} onClick={() => void runMemberAction(member, 'refresh_invite')} disabled={actionsDisabled}>Refresh status</Button>
                  {member.invitation?.status === 'pending' ? <Button type="button" size="sm" variant="outline" aria-label={`Revoke invitation for ${member.name}`} onClick={() => void runMemberAction(member, 'revoke_invite')} disabled={actionsDisabled}>Revoke link</Button> : null}
                  <Button type="button" size="sm" variant="outline" className="flex-1 gap-1.5" aria-label={`Edit ${member.name}`} onClick={() => openEdit(member)} disabled={actionsDisabled}><Pencil className="size-3.5" aria-hidden="true" />Edit user</Button>
                  <Button type="button" size="sm" variant="outline" className="text-destructive hover:text-destructive" aria-label={`Remove ${member.name}`} onClick={() => void runMemberAction(member, 'delete')} disabled={actionsDisabled}><Trash2 className="size-3.5" aria-hidden="true" /></Button>
                </div>
                {busyMemberId === member.id ? <p role="status" className="text-xs text-muted-foreground">Waiting for server confirmation…</p> : null}
              </article>
            )
          })}
        </div>
      ) : null}

      <Dialog open={dialogOpen} onOpenChange={open => { if (!open) closeDialog() }}>
        <DialogContent ref={editorRef} className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" showCloseButton={!isSaving} onOpenAutoFocus={event => { const target = editorRef.current?.querySelector<HTMLElement>(`[data-user-field="${selectedField}"]`); if (target) { event.preventDefault(); target.focus() } }}>
          <DialogHeader>
            <DialogTitle>{savedProfile ? 'Complete login setup' : editing ? 'Edit user & access' : 'Create user & invite'}</DialogTitle>
            <DialogDescription>{savedProfile ? `The profile for ${savedProfile.name} is already saved. Retry only the same login setup request; no second user will be created.` : 'Choose name, email, department role and Limited or All access, then send a secure password-setup invitation.'}</DialogDescription>
          </DialogHeader>
          {currentEditing ? <>
            <p className="rounded-lg bg-muted/40 p-3 text-sm"><strong>{USER_FIELD_LABELS[selectedField]}</strong> · {currentEditing.name}. Profile edits are saved only when you choose Save. Cancel discards unsaved changes.</p>
            {selectedField === 'audit' ? <section data-user-field="audit" tabIndex={-1} className="rounded-lg border border-border p-3 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><h3 className="font-semibold">Read-only identity and audit dates</h3><p className="mt-1">The server assigns the user ID and timestamps. They cannot be edited as profile values.</p><dl className="mt-2 space-y-1">{[['User ID', currentEditing.id], ['Created', displayDate(currentEditing.createdAt)], ['Updated', displayDate(currentEditing.updatedAt)]].map(([label, value]) => <div key={label}><dt className="inline font-medium">{label}: </dt><dd className="inline break-all">{value}</dd></div>)}</dl></section> : null}
            {selectedField === 'status' ? <section data-user-field="status" tabIndex={-1} className="rounded-lg border border-border p-3 text-sm"><h3 className="font-semibold">Active status: {currentEditing.status}</h3><p className="mt-1 text-xs text-muted-foreground">Changing active status is a separate saved action. Deactivation revokes existing sessions and unused invitations.</p><Button type="button" variant="outline" className="mt-3" disabled={separateActionsDisabled} aria-label={`${currentEditing.status === 'active' ? 'Deactivate' : 'Activate'} ${currentEditing.name}`} onClick={() => { setDialogOpen(false); void runMemberAction(currentEditing, 'status') }}>{currentEditing.status === 'active' ? 'Deactivate user' : 'Activate user'}</Button></section> : null}
            {selectedField === 'invitation' ? <section data-user-field="invitation" tabIndex={-1} className="rounded-lg border border-border p-3 text-sm"><h3 className="font-semibold">Invitation: {currentEditing.invitation ? INVITATION_LABELS[currentEditing.invitation.status] : 'Status unavailable'}</h3><p className="mt-2 text-xs leading-5 text-muted-foreground">{currentEditing.invitation?.message || 'Refresh invitation status to read the current saved result.'} Setup acceptance and provider timestamps are read-only evidence; opening this section does not send an email.</p><div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={separateActionsDisabled} onClick={() => void runMemberAction(currentEditing, 'refresh_invite')}>Read invitation status</Button><Button type="button" variant="outline" disabled={separateActionsDisabled || currentEditing.status !== 'active'} onClick={() => void runMemberAction(currentEditing, 'invite')}>{pendingInviteIds.includes(currentEditing.id) ? 'Check existing invitation request' : currentEditing.invitation?.status === 'not_invited' ? 'Send setup invitation' : 'Resend setup invitation'}</Button>{currentEditing.invitation?.status === 'pending' ? <Button type="button" variant="outline" disabled={separateActionsDisabled} onClick={() => void runMemberAction(currentEditing, 'revoke_invite')}>Revoke unused setup links</Button> : null}</div></section> : null}
            {hasUnsavedProfile && (selectedField === 'status' || selectedField === 'invitation') ? <p className="text-xs text-muted-foreground">Save or cancel profile edits before using a separate account action.</p> : null}
          </> : null}
          <form onSubmit={handleSave} aria-busy={isSaving} className="space-y-4">
            {formError ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{formError}</p> : null}
            <fieldset disabled={isSaving || Boolean(savedProfile) || mustReload} className="space-y-3 disabled:opacity-70">
              <legend className="sr-only">User profile and access</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium">Full name<Input name="name" data-user-field="name" className="mt-1" autoComplete="name" maxLength={200} required value={form.name} onChange={event => updateForm({ name: event.target.value })} /></label>
                <label className="block text-sm font-medium">Email<Input name="email" data-user-field="email" className="mt-1" type="email" autoComplete="email" maxLength={200} required value={form.email} onChange={event => updateForm({ email: event.target.value })} /></label>
                <label className="block text-sm font-medium">Department role<select name="role" data-user-field="role" className="mt-1 block h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={form.role} onChange={event => updateForm({ role: event.target.value as StaffRole })}>{(Object.keys(ROLE_META) as StaffRole[]).map(role => <option key={role} value={role}>{ROLE_META[role].singular}</option>)}</select></label>
                <label className="block text-sm font-medium">Phone <span className="font-normal text-muted-foreground">(optional)</span><Input name="phone" data-user-field="phone" className="mt-1" type="tel" autoComplete="tel" maxLength={30} value={form.phone} onChange={event => updateForm({ phone: event.target.value })} /></label>
              </div>
              <fieldset aria-describedby={`${formId}-access-help`} className="space-y-2 rounded-lg border border-border p-3">
                <legend className="px-1 text-sm font-semibold">Portal access</legend>
                {(['limited', 'all'] as const).map(level => (
                  <label key={level} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${form.accessLevel === level ? 'border-primary bg-primary/5' : 'border-border'}`}>
                    <input type="radio" name={`${formId}-access`} data-user-field={form.accessLevel === level ? 'access' : undefined} value={level} className="mt-1" checked={form.accessLevel === level} onChange={() => updateForm({ accessLevel: level })} />
                    <span><span className="block text-sm font-semibold">{ACCESS_LABELS[level]}{level === 'limited' ? ' (default)' : ''}</span><span className="mt-1 block text-xs leading-5 text-muted-foreground">{ACCESS_DESCRIPTIONS[level]}</span></span>
                  </label>
                ))}
                <p id={`${formId}-access-help`} className="text-xs leading-5 text-muted-foreground">Changing the department role does not grant All access. Existing sessions are revoked when access, role, email, or active status changes.</p>
                {requiresConfirmation ? (
                  <label className="flex items-start gap-3 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm">
                    <input type="checkbox" name="confirmAllAccess" className="mt-1" checked={confirmAllAccess} required onChange={event => setConfirmAllAccess(event.target.checked)} />
                    <span>I confirm this user should have <strong>full admin access</strong>, including creating users and changing their access and settings.</span>
                  </label>
                ) : null}
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm font-medium">Title <span className="font-normal text-muted-foreground">(optional)</span><Input name="title" data-user-field="title" className="mt-1" maxLength={120} value={form.title} onChange={event => updateForm({ title: event.target.value })} /></label>
                <label className="block text-sm font-medium">Department name <span className="font-normal text-muted-foreground">(optional)</span><Input name="department" data-user-field="department" className="mt-1" maxLength={120} value={form.department} onChange={event => updateForm({ department: event.target.value })} /></label>
              </div>
              <label className="block text-sm font-medium">Internal notes <span className="font-normal text-muted-foreground">(optional)</span><Textarea name="notes" data-user-field="notes" className="mt-1" maxLength={2000} rows={2} value={form.notes} onChange={event => updateForm({ notes: event.target.value })} /></label>
            </fieldset>
            <div className="rounded-lg border border-border bg-muted/30 p-3">
              <label className="block text-sm font-medium">Login setup<select name="loginMode" className="mt-1 block h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={loginMode} disabled={isSaving || Boolean(savedProfile) || mustReload} onChange={event => setLoginMode(event.target.value as typeof loginMode)}><option value="invite">Email secure invitation (recommended)</option><option value="password">Set a password directly</option><option value="none">Save profile only / keep existing login</option></select></label>
              {loginMode === 'invite' ? <p className="mt-2 text-xs leading-5 text-muted-foreground">Email the user a single-use, 72-hour setup link on the configured AUAPW portal. They choose their own password and sign in at /staff/login. Delivery status is recorded separately from completed setup. A resend revokes earlier unused links.</p> : loginMode === 'password' ? <><label className="mt-3 block text-sm font-medium">Portal login password<Input name="password" className="mt-1" type="password" autoComplete="new-password" minLength={12} maxLength={256} disabled={isSaving || mustReload} required placeholder="12 to 256 characters" value={loginPassword} onChange={event => setLoginPassword(event.target.value)} /></label><p className="mt-2 text-xs leading-5 text-muted-foreground">Saving a new password enables or resets login and revokes existing sessions and unused invitation links. No invitation email will be sent.</p></> : <p className="mt-2 text-xs leading-5 text-muted-foreground">No email or password change is requested. A new user will need an invitation or password setup before signing in.</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={isSaving} onClick={closeDialog}>{savedProfile ? 'Keep saved profile and close' : 'Cancel'}</Button>
              {mustReload ? <Button type="button" onClick={() => { closeDialog(); void loadStaff() }}>Close & check directory</Button> : (
                <Button type="submit" disabled={isSaving || (requiresConfirmation && !confirmAllAccess)}>{isSaving ? 'Saving…' : savedProfile ? loginMode === 'invite' ? 'Check invitation request' : 'Retry password setup' : loginMode === 'invite' ? editing ? 'Save & send invitation' : 'Create user & send invitation' : editing ? 'Save user changes' : 'Create user'}</Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
