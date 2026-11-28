import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession, isAllowedAdminEmail } from '@/lib/admin-auth'
import { hashStaffPassword } from '@/lib/staff-auth'
import { createStaffInvite, revokeStaffInvite, sendStaffInviteEmail } from '@/lib/staff-invites'
import {
  normalizeStaffAccessLevel, staffCreateSchema, staffCredentialsSchema, staffDeleteSchema,
  staffIdSchema, staffInviteSchema, staffRevokeInviteSchema, staffRoleSchema, staffUpdateSchema, type StaffProfile, type StaffAccessLevel,
  type StaffInvitationSummary, type StaffInvitationDelivery,
} from '@/lib/staff-access'
import type { MailResult } from '@/lib/mailer'

export interface StaffManagementActor { email: string; source?: 'owner' | 'staff'; staffId?: string; name?: string }
export interface StaffAccessSnapshot { role: string; accessLevel: StaffAccessLevel; status: string }
export interface StaffAccessEvent {
  staffId: string; action: string; before?: StaffAccessSnapshot | null; after?: StaffAccessSnapshot | null
  changedFields?: string[]; commandId?: string
}
export class StaffManagementError extends Error {
  constructor(message: string, readonly status = 400, readonly code = 'INVALID_STAFF_REQUEST') { super(message); this.name = 'StaffManagementError' }
}
export function assertStaffEmailAllowed(email: string) {
  if (isAllowedAdminEmail(email)) throw new StaffManagementError('This email is reserved for the owner account. Use a separate staff email.', 409, 'OWNER_EMAIL_RESERVED')
}
const ALLOWED_FIELDS = ['name', 'email', 'phone', 'role', 'department', 'title', 'status', 'notes', 'accessLevel', 'credentials', 'invitation']
const STAFF_FIELDS = `id,name,email,phone,role,department,title,status,notes,access_level AS "accessLevel",
  to_char("createdAt",'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
  to_char("updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedAt"`
const snapshot = (staff: Pick<StaffProfile, 'role' | 'accessLevel' | 'status'>): StaffAccessSnapshot => ({ role: staff.role, accessLevel: normalizeStaffAccessLevel(staff.accessLevel), status: staff.status })
function cleanSnapshot(value?: StaffAccessSnapshot | null) { return value ? { role: value.role, accessLevel: normalizeStaffAccessLevel(value.accessLevel), status: value.status } : null }

/** The caller must use the same client/transaction as its staff mutation.
 * Only access metadata is stored; freeform profile text and secrets are excluded. */
export async function writeStaffAccessEvent(client: Pick<PoolClient, 'query'>, actor: StaffManagementActor, event: StaffAccessEvent): Promise<void> {
  const email = actor.email.trim().toLowerCase(), source = actor.source === 'staff' ? 'staff' : 'owner'
  if (!email || (source === 'staff' && !actor.staffId) || !staffIdSchema.safeParse(event.staffId).success || !/^[a-z][a-z0-9_]{0,63}$/.test(event.action)) throw new StaffManagementError('Invalid staff audit context.')
  await client.query(`INSERT INTO public.staff_access_events(id,actor_id,actor_email,actor_name,actor_source,staff_id,action,previous_state,next_state,changed_fields,command_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [
    randomUUID(), source === 'staff' ? actor.staffId : `admin:${email}`, email, (actor.name || email).slice(0, 200), source,
    event.staffId, event.action, JSON.stringify(cleanSnapshot(event.before)), JSON.stringify(cleanSnapshot(event.after)),
    JSON.stringify((event.changedFields || []).filter(field => ALLOWED_FIELDS.includes(field))), event.commandId || null,
  ])
}

function parse<T>(schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }, value: unknown): T {
  const checked = schema.safeParse(value)
  if (!checked.success) throw new StaffManagementError('The request contains missing, unsupported, or invalid fields. All access requires explicit confirmation.')
  return checked.data
}
function storageError(error: unknown): never {
  if (error instanceof StaffManagementError) throw error
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (code === '23505') throw new StaffManagementError('A staff profile already uses this email. Refresh the directory and select that profile.', 409, 'STAFF_EMAIL_EXISTS')
  if (code === '23503') throw new StaffManagementError('This profile is still referenced by another record. Deactivate it or review its assignments before removal.', 409, 'STAFF_REFERENCED')
  if (code === '42P01' || code === '42703') throw new StaffManagementError('Staff access storage is not ready. Apply the reviewed staff-access migration before changing users.', 503, 'STAFF_STORAGE_UNAVAILABLE')
  throw new StaffManagementError('Staff management is unavailable. Refresh the directory before retrying; no successful change was confirmed.', 503, 'STAFF_STORAGE_ERROR')
}
function normalizeTimestamp(value: string | Date) {
  const text = value instanceof Date ? value.toISOString() : value
  const match = text.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?Z$/)
  return match ? `${match[1]}.${(match[2] || '').padEnd(6, '0')}Z` : text
}
function assertCurrent(staff: StaffProfile, expected?: string) {
  if (expected && normalizeTimestamp(staff.updatedAt) !== normalizeTimestamp(expected)) throw new StaffManagementError('This profile changed after it was loaded. Refresh the directory and review the current values.', 409, 'STAFF_STALE')
}
function publicStaff(row: StaffProfile): StaffProfile {
  return {
    id: row.id, name: row.name, email: row.email, phone: row.phone ?? null, role: row.role,
    department: row.department ?? null, title: row.title ?? null, status: row.status, notes: row.notes ?? null,
    accessLevel: normalizeStaffAccessLevel(row.accessLevel), createdAt: String(row.createdAt), updatedAt: String(row.updatedAt),
  }
}
/** Shared transactional profile insertion. The caller must verify/lock its live
 * administrator before calling and commit this profile with its audit/receipt. */
export async function insertStaffProfile(client: Pick<PoolClient, 'query'>, actor: StaffManagementActor, raw: unknown): Promise<StaffProfile> {
  const input = parse(staffCreateSchema, raw)
  assertStaffEmailAllowed(input.email)
  const duplicate = await client.query('SELECT id FROM public.staff_members WHERE lower(trim(email))=$1 LIMIT 1', [input.email])
  if (duplicate.rows.length) throw new StaffManagementError('A staff profile already uses this email. Select the existing profile instead.', 409, 'STAFF_EMAIL_EXISTS')
  const { rows } = await client.query<StaffProfile>(`INSERT INTO public.staff_members(id,name,email,phone,role,department,title,status,notes,access_level,"createdAt","updatedAt")
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),NOW()) RETURNING ${STAFF_FIELDS}`, [
    `staff_${randomUUID()}`, input.name, input.email, input.phone || null, input.role,
    input.department || null, input.title || null, input.status, input.notes || null, input.accessLevel,
  ])
  if (!rows[0]) throw new StaffManagementError('The profile could not be saved.', 503, 'STAFF_NOT_SAVED')
  const staff = publicStaff(rows[0])
  await writeStaffAccessEvent(client, actor, { staffId: staff.id, action: 'staff_created', after: snapshot(staff), changedFields: ['name', 'email', 'role', 'status', 'accessLevel'] })
  return staff
}
/** Internal server context only; never accepted from an HTTP/model payload. */
export interface ProvisioningInvitationGuard {
  actorId: string
  verify: (client: PoolClient) => Promise<void>
  onlyIfNeverInvited: true
}
interface InviteRow {
  id: string | number; staff_id: string; request_id: string | null; requested_by: string | null; request_hash: string | null;
  delivery_state: StaffInvitationDelivery | null; created_at: string | Date; expires_at: string | Date;
  accepted_at: string | Date | null; consumed_at: string | Date | null;
}
const INVITE_FIELDS = 'id,staff_id,request_id,requested_by,request_hash,delivery_state,created_at,expires_at,accepted_at,consumed_at'
const iso = (value: string | Date | null): string | null => value ? new Date(value).toISOString() : null
export function staffInvitationSummary(row: InviteRow | null | undefined, now = new Date()): StaffInvitationSummary {
  if (!row) return { status: 'not_invited', deliveryState: null, requestId: null, createdAt: null, expiresAt: null, acceptedAt: null, message: 'No setup invitation is recorded.' }
  const expired = new Date(row.expires_at).getTime() <= now.getTime()
  const deliveryState = row.delivery_state === 'sending' && now.getTime() - new Date(row.created_at).getTime() > 60000 ? 'unknown' : row.delivery_state
  const failed = deliveryState === 'rejected' || deliveryState === 'not_attempted'
  const status = row.accepted_at ? 'accepted' : failed ? 'failed' : row.consumed_at ? 'revoked' : expired ? 'expired' : 'pending'
  const message = status === 'accepted' ? 'The user completed password setup. Sign in through the staff portal.'
    : status === 'failed' ? deliveryState === 'not_attempted' ? 'Email was not attempted. Check the trusted public HTTPS portal URL, email credentials, sender and template before explicitly resending.' : 'The email provider rejected this invitation. Its link was revoked.'
    : status === 'revoked' ? 'This unused setup link was revoked. A new invitation is required.'
    : status === 'expired' ? 'This setup link has expired. A new invitation is required.'
    : deliveryState === 'accepted' ? 'Accepted by the email provider; awaiting the user’s password setup. Inbox delivery is not confirmed.'
    : deliveryState === 'unknown' ? 'Email acceptance is unknown. No automatic resend will occur. Refresh the status or explicitly resend to revoke this link and create a new one.'
    : deliveryState === 'sending' ? 'The invitation is being submitted to the email provider. Await the result; do not send a second request.'
    : 'A setup link exists, but delivery evidence is unavailable. Await password setup or explicitly resend.'
  return { status, deliveryState, requestId: row.request_id, createdAt: iso(row.created_at), expiresAt: iso(row.expires_at), acceptedAt: iso(row.accepted_at), message }
}
type Dependencies = {
  database: Pick<Pool, 'query' | 'connect'>
  session: () => Promise<StaffManagementActor | null>
  hashPassword?: (password: string) => Promise<string>
  createInvite?: typeof createStaffInvite
  revokeInvite?: typeof revokeStaffInvite
  sendInvite?: typeof sendStaffInviteEmail
  inviteOrigin?: () => string | undefined
  now?: () => Date
}

export function createStaffManagementService(deps: Dependencies) {
  const database = deps.database
  const now = deps.now || (() => new Date())
  async function requireStaffAdministrator(): Promise<StaffManagementActor> {
    let session: StaffManagementActor | null
    try { session = await deps.session() } catch { throw new StaffManagementError('Administrator authorization could not be verified.', 503, 'AUTH_UNAVAILABLE') }
    if (!session?.email || (session.source === 'staff' && !session.staffId)) throw new StaffManagementError('Administrator sign-in is required.', 401, 'UNAUTHORIZED')
    return { email: session.email.trim().toLowerCase(), source: session.source === 'staff' ? 'staff' : 'owner', staffId: session.staffId, name: session.name }
  }
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient | undefined, commitStarted = false, failed = true
    try {
      client = await database.connect(); await client.query('BEGIN')
      const result = await work(client)
      commitStarted = true; await client.query('COMMIT'); failed = false
      return result
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined)
      if (commitStarted) throw new StaffManagementError('The saved result could not be confirmed. Refresh the directory before retrying.', 503, 'STAFF_SAVE_UNCERTAIN')
      return storageError(error)
    } finally { client?.release(failed) }
  }
  async function assertActor(client: PoolClient, actor: StaffManagementActor) {
    if (actor.source !== 'staff') return
    const { rows } = await client.query('SELECT id,email,status,access_level FROM public.staff_members WHERE id=$1 FOR SHARE', [actor.staffId])
    const current = rows[0]
    if (!current || current.status !== 'active' || current.access_level !== 'all' || current.email.trim().toLowerCase() !== actor.email) throw new StaffManagementError('Your all-access session is no longer authorized. Sign in again.', 401, 'AUTH_REVOKED')
  }
  async function target(client: PoolClient, id: string, expected?: string) {
    const result = await client.query<StaffProfile>(`SELECT ${STAFF_FIELDS} FROM public.staff_members WHERE id=$1 FOR UPDATE`, [id])
    if (!result.rows[0]) throw new StaffManagementError('Staff member not found.', 404, 'STAFF_NOT_FOUND')
    const staff = publicStaff(result.rows[0]); assertCurrent(staff, expected); return staff
  }
  async function checkEmail(client: PoolClient, email: string, exceptId: string | null = null) {
    assertStaffEmailAllowed(email)
    const { rows } = await client.query('SELECT id FROM public.staff_members WHERE lower(trim(email))=$1 AND ($2::text IS NULL OR id<>$2) LIMIT 1', [email, exceptId])
    if (rows.length) throw new StaffManagementError('A staff profile already uses this email. Select the existing profile instead.', 409, 'STAFF_EMAIL_EXISTS')
  }
  async function revokeAccess(client: PoolClient, id: string) {
    const credentials = await client.query('UPDATE public.staff_credentials SET session_version=session_version+1,updated_at=NOW() WHERE staff_id=$1', [id])
    const invites = await client.query('UPDATE public.staff_invites SET consumed_at=NOW() WHERE staff_id=$1 AND consumed_at IS NULL', [id])
    return { credentialsRevoked: (credentials.rowCount || 0) > 0, invitationsRevoked: invites.rowCount || 0 }
  }

  async function listStaffProfiles() {
    await requireStaffAdministrator()
    try {
      const { rows } = await database.query<StaffProfile>(`SELECT ${STAFF_FIELDS} FROM public.staff_members ORDER BY "createdAt" DESC,id`)
      const invitations = await database.query<InviteRow>(`SELECT ${INVITE_FIELDS} FROM (
        SELECT ${INVITE_FIELDS},row_number() OVER(PARTITION BY staff_id ORDER BY created_at DESC,id DESC) AS latest
        FROM public.staff_invites) invitations WHERE latest=1`)
      const latest = new Map(invitations.rows.map(row => [row.staff_id, row]))
      return { staff: rows.map(row => ({ ...publicStaff(row), invitation: staffInvitationSummary(latest.get(row.id), now()) })) }
    } catch (error) { storageError(error) }
  }
  async function createStaffProfile(raw: unknown) {
    const actor = await requireStaffAdministrator(), input = parse(staffCreateSchema, raw)
    return transaction(async client => {
      await assertActor(client, actor)
      const staff = await insertStaffProfile(client, actor, input)
      return { success: true as const, staff: { ...staff, invitation: staffInvitationSummary(null, now()) }, provisioning: 'profile_only', credentialsChanged: false, invitationSent: false }
    })
  }
  async function updateStaffProfile(staffId: string, raw: unknown) {
    const actor = await requireStaffAdministrator(), id = parse(staffIdSchema, staffId), input = parse(staffUpdateSchema, raw)
    return transaction(async client => {
      await assertActor(client, actor)
      const before = await target(client, id, input.expectedUpdatedAt)
      const after: StaffProfile = { ...before }
      for (const field of ['name', 'email', 'role', 'status', 'accessLevel'] as const) if (input[field] !== undefined) Object.assign(after, { [field]: input[field] })
      for (const field of ['phone', 'department', 'title', 'notes'] as const) if (input[field] !== undefined) after[field] = input[field] || null
      if (before.accessLevel !== 'all' && after.accessLevel === 'all' && input.confirmAllAccess !== true) throw new StaffManagementError('Explicitly confirm all dashboard access before granting it.', 400, 'ALL_ACCESS_CONFIRMATION_REQUIRED')
      if (actor.source === 'staff' && actor.staffId === id && (after.accessLevel !== 'all' || after.status !== 'active')) throw new StaffManagementError('You cannot remove your own dashboard access or deactivate your own account. Another administrator must make that change.', 409, 'SELF_ACCESS_CHANGE')
      const changedFields = (['name', 'email', 'phone', 'role', 'department', 'title', 'status', 'notes', 'accessLevel'] as const).filter(field => before[field] !== after[field])
      if (!changedFields.length) return { success: true as const, staff: before, changed: false, sessionsRevoked: false, invitationsRevoked: 0 }
      if (before.email !== after.email) await checkEmail(client, after.email, id)
      const { rows } = await client.query<StaffProfile>(`UPDATE public.staff_members SET name=$2,email=$3,phone=$4,role=$5,department=$6,title=$7,status=$8,notes=$9,access_level=$10,"updatedAt"=NOW() WHERE id=$1 RETURNING ${STAFF_FIELDS}`, [id, after.name, after.email, after.phone, after.role, after.department, after.title, after.status, after.notes, after.accessLevel])
      if (!rows[0]) throw new StaffManagementError('The profile could not be saved. Refresh the directory.', 409, 'STAFF_NOT_SAVED')
      const securityChanged = changedFields.some(field => ['role', 'accessLevel', 'status', 'email'].includes(field))
      const revoked = securityChanged ? await revokeAccess(client, id) : { credentialsRevoked: false, invitationsRevoked: 0 }
      const staff = publicStaff(rows[0])
      await writeStaffAccessEvent(client, actor, { staffId: id, action: before.accessLevel !== staff.accessLevel ? 'staff_access_changed' : 'staff_updated', before: snapshot(before), after: snapshot(staff), changedFields })
      return { success: true as const, staff, changed: true, sessionsRevoked: revoked.credentialsRevoked, invitationsRevoked: revoked.invitationsRevoked }
    })
  }
  async function deleteStaffProfile(staffId: string, raw: unknown = {}) {
    const actor = await requireStaffAdministrator(), id = parse(staffIdSchema, staffId), input = parse(staffDeleteSchema, raw)
    return transaction(async client => {
      await assertActor(client, actor)
      const before = await target(client, id, input.expectedUpdatedAt)
      if (actor.source === 'staff' && actor.staffId === id) throw new StaffManagementError('You cannot delete your own account. Another administrator must make that change.', 409, 'SELF_ACCESS_CHANGE')
      await revokeAccess(client, id)
      await client.query('DELETE FROM public.staff_credentials WHERE staff_id=$1', [id])
      const removed = await client.query('DELETE FROM public.staff_members WHERE id=$1 RETURNING id', [id])
      if (!removed.rows[0]) throw new StaffManagementError('Staff member not found.', 404, 'STAFF_NOT_FOUND')
      await writeStaffAccessEvent(client, actor, { staffId: id, action: 'staff_deleted', before: snapshot(before), after: null, changedFields: ['status', 'accessLevel', 'credentials', 'invitation'] })
      return { success: true as const, deletedId: id }
    })
  }
  async function setStaffCredentials(staffId: string, raw: unknown) {
    const actor = await requireStaffAdministrator(), id = parse(staffIdSchema, staffId), input = parse(staffCredentialsSchema, raw)
    let passwordHash: string
    try { passwordHash = await (deps.hashPassword || hashStaffPassword)(input.password) } catch { throw new StaffManagementError('Could not prepare secure login credentials.', 503, 'CREDENTIALS_UNAVAILABLE') }
    return transaction(async client => {
      await assertActor(client, actor)
      const staff = await target(client, id, input.expectedUpdatedAt)
      if (staff.status !== 'active') throw new StaffManagementError('Activate this staff member before setting login access.', 409, 'STAFF_INACTIVE')
      await client.query(`INSERT INTO public.staff_credentials(staff_id,password_hash,session_version,updated_at) VALUES($1,$2,0,NOW())
        ON CONFLICT(staff_id) DO UPDATE SET password_hash=EXCLUDED.password_hash,session_version=staff_credentials.session_version+1,updated_at=NOW()`, [id, passwordHash])
      const invites = await client.query('UPDATE public.staff_invites SET consumed_at=NOW() WHERE staff_id=$1 AND consumed_at IS NULL', [id])
      await writeStaffAccessEvent(client, actor, { staffId: id, action: 'credentials_changed', before: snapshot(staff), after: snapshot(staff), changedFields: ['credentials', 'invitation'] })
      return { success: true as const, staffId: id, invitationsRevoked: invites.rowCount || 0, message: 'Staff login enabled or password reset. Existing sessions and unused invitations were revoked.' }
    })
  }
  async function inviteStaffMember(staffId: string, raw: unknown = {}, provisioning?: ProvisioningInvitationGuard) {
    const actor = await requireStaffAdministrator(), id = parse(staffIdSchema, staffId), input = parse(staffInviteSchema, raw)
    let origin: string | null = null
    try {
      const configured = (deps.inviteOrigin || (() => process.env.AUAPW_PUBLIC_URL || process.env.BETTER_AUTH_URL))()
      if (!configured) throw new Error('Missing origin')
      const url = new URL(configured)
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid origin')
      origin = url.origin
    } catch { /* Persist a failed, not-attempted invitation without sending. */ }
    const requestHash = createHash('sha256').update(JSON.stringify({ staffId: id, expectedUpdatedAt: input.expectedUpdatedAt || null })).digest('hex')
    const actorId = actor.source === 'staff' ? actor.staffId! : `admin:${actor.email}`
    const prepared = await transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`staff-invitation:${input.requestId}`])
      if (provisioning) {
        if (provisioning.actorId !== actorId) throw new StaffManagementError('The requesting administrator changed. Start from the user directory.', 401, 'AUTH_REVOKED')
        await provisioning.verify(client)
      }
      await assertActor(client, actor)
      const staff = await target(client, id)
      const existing = await client.query<InviteRow>(`SELECT ${INVITE_FIELDS} FROM public.staff_invites WHERE request_id=$1`, [input.requestId])
      if (existing.rows[0]) {
        const previous = existing.rows[0]
        if (previous.staff_id !== id || previous.requested_by !== actorId || previous.request_hash !== requestHash) throw new StaffManagementError('This invitation request ID was already used for a different request. Refresh before starting a new invitation.', 409, 'INVITATION_REQUEST_CONFLICT')
        return { staff, token: null, duplicate: true, invitation: staffInvitationSummary(previous, now()) }
      }
      assertCurrent(staff, input.expectedUpdatedAt)
      if (provisioning?.onlyIfNeverInvited) {
        const other = await client.query('SELECT id FROM public.staff_invites WHERE staff_id=$1 LIMIT 1', [id])
        if (other.rows.length) throw new StaffManagementError('Another invitation already exists for this user. Review it in the directory; this workflow will not replace it.', 409, 'INVITATION_CHANGED')
        const credentials = await client.query('SELECT staff_id FROM public.staff_credentials WHERE staff_id=$1', [id])
        if (credentials.rows.length) throw new StaffManagementError('Login credentials were already configured for this user. Review the directory; this workflow will not replace their login.', 409, 'STAFF_CREDENTIALS_CHANGED')
      }
      if (staff.status !== 'active') throw new StaffManagementError('Activate this staff member before sending an invitation.', 409, 'STAFF_INACTIVE')
      if (!staffRoleSchema.safeParse(staff.role).success) throw new StaffManagementError('Choose a supported department role before inviting this user.', 409, 'STAFF_ROLE_INVALID')
      const recent = await client.query<{ created_at: string | Date }>('SELECT created_at FROM public.staff_invites WHERE staff_id=$1 AND created_at>$2 ORDER BY created_at DESC LIMIT 10', [id, new Date(now().getTime() - 86400000).toISOString()])
      if (recent.rows.length >= 10 || (recent.rows[0] && now().getTime() - new Date(recent.rows[0].created_at).getTime() < 60000)) throw new StaffManagementError('Wait at least one minute between new invitations. A staff account can receive at most 10 new invitations in 24 hours. Refresh an existing request instead of resending.', 429, 'INVITATION_RATE_LIMIT')
      const token = await (deps.createInvite || createStaffInvite)(id, client, { id: input.requestId, actorId, hash: requestHash })
      await writeStaffAccessEvent(client, actor, { staffId: id, action: 'invitation_created', after: snapshot(staff), changedFields: ['invitation'] })
      return { staff, token, duplicate: false, invitation: null }
    })
    if (prepared.duplicate) return { success: true as const, staffId: id, requestId: input.requestId, duplicate: true, invitation: prepared.invitation!, message: prepared.invitation!.message }
    let delivery: MailResult
    try {
      // The fragment is read once by the setup page and never reaches an HTTP
      // request URL, server access log, or referrer.
      if (!origin) delivery = { ok: false, deliveryState: 'not_attempted' }
      else {
        const inviteUrl = `${origin}/staff/accept-invite#token=${encodeURIComponent(prepared.token!)}&staff=${encodeURIComponent(id)}`
        delivery = await (deps.sendInvite || sendStaffInviteEmail)({ email: prepared.staff.email, name: prepared.staff.name, inviteUrl, requestId: input.requestId })
      }
    } catch { delivery = { ok: false, deliveryState: 'unknown' } }
    const deliveryState = delivery.ok && delivery.providerId ? 'accepted' : delivery.deliveryState === 'not_attempted' || delivery.deliveryState === 'rejected' ? delivery.deliveryState : 'unknown'
    let invitation: StaffInvitationSummary
    try {
      invitation = await transaction(async client => {
        // Serialize against password setup and profile changes; delivery evidence
        // cannot consume a second link or overwrite a completed acceptance.
        await client.query('SELECT id FROM public.staff_members WHERE id=$1 FOR UPDATE', [id])
        if (deliveryState === 'not_attempted' || deliveryState === 'rejected') await (deps.revokeInvite || revokeStaffInvite)(prepared.token!, id, client)
        const result = await client.query<InviteRow>(`UPDATE public.staff_invites SET delivery_state=$2,provider_id=$3,delivery_recorded_at=NOW()
          WHERE request_id=$1 AND staff_id=$4 RETURNING ${INVITE_FIELDS}`, [input.requestId, deliveryState, deliveryState === 'accepted' ? delivery.providerId!.slice(0, 200) : null, id])
        if (!result.rows[0]) throw new StaffManagementError('Invitation outcome storage is unavailable.', 503, 'INVITATION_RESULT_UNCERTAIN')
        await writeStaffAccessEvent(client, actor, { staffId: id, action: deliveryState === 'accepted' ? 'invitation_provider_accepted' : deliveryState === 'unknown' ? 'invitation_delivery_unknown' : 'invitation_delivery_failed', after: snapshot(prepared.staff), changedFields: ['invitation'] })
        return staffInvitationSummary(result.rows[0], now())
      })
    } catch {
      throw new StaffManagementError('The invitation result could not be recorded. Refresh this same request before any resend; email acceptance may have occurred.', 503, 'INVITATION_RESULT_UNCERTAIN')
    }
    return { success: true as const, staffId: id, requestId: input.requestId, duplicate: false, invitation, message: invitation.message }
  }
  async function getStaffInvitation(staffId: string, requestId?: string) {
    const actor = await requireStaffAdministrator(), id = parse(staffIdSchema, staffId)
    if (requestId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) throw new StaffManagementError('Use a valid invitation request ID.')
    return transaction(async client => {
      await assertActor(client, actor); await target(client, id)
      const result = await client.query<InviteRow>(`SELECT ${INVITE_FIELDS} FROM public.staff_invites WHERE staff_id=$1
        AND ($2::text IS NULL OR request_id::text=$2) ORDER BY created_at DESC,id DESC LIMIT 1`, [id, requestId || null])
      if (requestId && !result.rows[0]) throw new StaffManagementError('This invitation request is not recorded. No invitation send was confirmed.', 404, 'INVITATION_NOT_FOUND')
      const invitation = staffInvitationSummary(result.rows[0], now())
      return { success: true as const, staffId: id, invitation, message: invitation.message }
    })
  }
  async function revokeStaffInvitations(staffId: string, raw: unknown = {}) {
    const actor = await requireStaffAdministrator(), id = parse(staffIdSchema, staffId), input = parse(staffRevokeInviteSchema, raw)
    return transaction(async client => {
      await assertActor(client, actor); const staff = await target(client, id, input.expectedUpdatedAt)
      const revoked = await client.query('UPDATE public.staff_invites SET consumed_at=NOW() WHERE staff_id=$1 AND consumed_at IS NULL RETURNING id', [id])
      if (revoked.rows.length) await writeStaffAccessEvent(client, actor, { staffId: id, action: 'invitations_revoked', after: snapshot(staff), changedFields: ['invitation'] })
      const result = await client.query<InviteRow>(`SELECT ${INVITE_FIELDS} FROM public.staff_invites WHERE staff_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1`, [id])
      return { success: true as const, staffId: id, revoked: revoked.rows.length, invitation: staffInvitationSummary(result.rows[0], now()) }
    })
  }
  return { requireStaffAdministrator, listStaffProfiles, createStaffProfile, updateStaffProfile, deleteStaffProfile, setStaffCredentials, inviteStaffMember, getStaffInvitation, revokeStaffInvitations }
}

const service = createStaffManagementService({ database: pool, session: getAdminSession })
export const { requireStaffAdministrator, listStaffProfiles, createStaffProfile, updateStaffProfile, deleteStaffProfile, setStaffCredentials, inviteStaffMember, getStaffInvitation, revokeStaffInvitations } = service
