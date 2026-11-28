import 'server-only'
import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { getAdminSession, isAllowedAdminEmail } from '@/lib/admin-auth'
import { hashStaffPassword } from '@/lib/staff-auth'
import { createStaffInvite, revokeStaffInvite, sendStaffInviteEmail } from '@/lib/staff-invites'
import {
  normalizeStaffAccessLevel, staffCreateSchema, staffCredentialsSchema, staffDeleteSchema,
  staffIdSchema, staffInviteSchema, staffUpdateSchema, type StaffProfile, type StaffAccessLevel,
} from '@/lib/staff-access'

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
type Dependencies = {
  database: Pick<Pool, 'query' | 'connect'>
  session: () => Promise<StaffManagementActor | null>
  hashPassword?: (password: string) => Promise<string>
  createInvite?: typeof createStaffInvite
  revokeInvite?: typeof revokeStaffInvite
  sendInvite?: typeof sendStaffInviteEmail
  inviteOrigin?: () => string | undefined
}

export function createStaffManagementService(deps: Dependencies) {
  const database = deps.database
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
      return { staff: rows.map(publicStaff) }
    } catch (error) { storageError(error) }
  }
  async function createStaffProfile(raw: unknown) {
    const actor = await requireStaffAdministrator(), input = parse(staffCreateSchema, raw)
    return transaction(async client => {
      await assertActor(client, actor); await checkEmail(client, input.email)
      const { rows } = await client.query<StaffProfile>(`INSERT INTO public.staff_members(id,name,email,phone,role,department,title,status,notes,access_level,"createdAt","updatedAt")
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),NOW()) RETURNING ${STAFF_FIELDS}`, [
        `staff_${randomUUID()}`, input.name, input.email, input.phone || null, input.role,
        input.department || null, input.title || null, input.status, input.notes || null, input.accessLevel,
      ])
      const staff = publicStaff(rows[0])
      await writeStaffAccessEvent(client, actor, { staffId: staff.id, action: 'staff_created', after: snapshot(staff), changedFields: ['name', 'email', 'role', 'status', 'accessLevel'] })
      return { success: true as const, staff, provisioning: 'profile_only', credentialsChanged: false, invitationSent: false }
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
  async function inviteStaffMember(staffId: string, raw: unknown = {}) {
    const actor = await requireStaffAdministrator(), id = parse(staffIdSchema, staffId), input = parse(staffInviteSchema, raw)
    let origin: string
    try {
      const configured = (deps.inviteOrigin || (() => process.env.AUAPW_PUBLIC_URL || process.env.BETTER_AUTH_URL))()
      if (!configured) throw new Error('Missing origin')
      const url = new URL(configured)
      if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid origin')
      origin = url.origin
    } catch { throw new StaffManagementError('A valid public HTTPS invitation URL must be configured before sending an invitation.', 503, 'INVITATION_CONFIGURATION') }
    const prepared = await transaction(async client => {
      await assertActor(client, actor)
      const staff = await target(client, id, input.expectedUpdatedAt)
      if (staff.status !== 'active') throw new StaffManagementError('Activate this staff member before sending an invitation.', 409, 'STAFF_INACTIVE')
      const token = await (deps.createInvite || createStaffInvite)(id, client)
      await writeStaffAccessEvent(client, actor, { staffId: id, action: 'invitation_created', after: snapshot(staff), changedFields: ['invitation'] })
      return { staff, token }
    })
    try {
      const inviteUrl = `${origin}/staff/accept-invite?token=${encodeURIComponent(prepared.token)}&staff=${encodeURIComponent(id)}`
      await (deps.sendInvite || sendStaffInviteEmail)({ email: prepared.staff.email, name: prepared.staff.name, inviteUrl })
    } catch {
      try {
        await transaction(async client => {
          await (deps.revokeInvite || revokeStaffInvite)(prepared.token, id, client)
          await writeStaffAccessEvent(client, actor, { staffId: id, action: 'invitation_delivery_failed', after: snapshot(prepared.staff), changedFields: ['invitation'] })
        })
      } catch { throw new StaffManagementError('Invitation delivery failed and token revocation could not be confirmed. Refresh the profile before retrying.', 503, 'INVITATION_REVOCATION_UNCERTAIN') }
      throw new StaffManagementError('The email service did not accept the invitation. Its link was revoked; check email configuration before retrying.', 503, 'INVITATION_DELIVERY_FAILED')
    }
    return { success: true as const, message: `The email service accepted the invitation for ${prepared.staff.email}.` }
  }
  return { requireStaffAdministrator, listStaffProfiles, createStaffProfile, updateStaffProfile, deleteStaffProfile, setStaffCredentials, inviteStaffMember }
}

const service = createStaffManagementService({ database: pool, session: getAdminSession })
export const { requireStaffAdministrator, listStaffProfiles, createStaffProfile, updateStaffProfile, deleteStaffProfile, setStaffCredentials, inviteStaffMember } = service
