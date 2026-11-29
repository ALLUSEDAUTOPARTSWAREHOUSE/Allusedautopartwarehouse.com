import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { pool } from '@/lib/db'
import { PortalAccessError, requirePortalEmployee, verifyPortalEmployee, type PortalEmployee } from '@/lib/portal-employee'
import { staffRoleSchema, type StaffProfile } from '@/lib/staff-access'
import {
  insertStaffProfile, inviteStaffMember, StaffManagementError, staffInvitationSummary,
  type StaffManagementActor,
} from '@/lib/staff-management'
import { staffProvisioningInputSchema, type StaffProvisioningResult } from '@/lib/staff-provisioning-policy'

const FIELDS = `id,name,email,phone,role,department,title,status,notes,access_level AS "accessLevel",
  to_char("createdAt",'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
  to_char("updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedAt"`
interface Receipt {
  id: string; actor_id: string; payload_hash: string; staff_id: string; profile_fingerprint: string;
  profile_updated_at: string; name_provisional: boolean; invitation_request_id: string
}
const RECEIPT_FIELDS = 'id,actor_id,payload_hash,staff_id,profile_fingerprint,profile_updated_at,name_provisional,invitation_request_id'
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const fingerprint = (staff: StaffProfile) => hash({ id: staff.id, email: staff.email, role: staff.role, accessLevel: staff.accessLevel, status: staff.status })
const managementActor = (person: PortalEmployee): StaffManagementActor => ({ email: person.email, name: person.name, source: person.source, ...(person.source === 'staff' ? { staffId: person.id } : {}) })
const requestIdValid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

function safeError(error: unknown): StaffManagementError {
  if (error instanceof StaffManagementError) return error
  if (error instanceof PortalAccessError) return new StaffManagementError(error.message, error.status, error.code)
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : ''
  if (code === '23505') return new StaffManagementError('This email or request is already recorded. Refresh the user directory; no second user was created.', 409, 'STAFF_EMAIL_EXISTS')
  if (code === '42P01' || code === '42703') return new StaffManagementError('Email-only provisioning storage is not ready. Apply the reviewed staff-access migration before creating users.', 503, 'PROVISIONING_STORAGE_UNAVAILABLE')
  return new StaffManagementError('User provisioning could not be confirmed. Refresh this request before retrying with the same request ID.', 503, 'PROVISIONING_UNAVAILABLE')
}
interface Dependencies {
  database: Pick<Pool, 'connect'>
  authorize: () => Promise<PortalEmployee>
  verify?: typeof verifyPortalEmployee
  invite?: typeof inviteStaffMember
  now?: () => Date
}

/** Only authenticated administrators can use this service. Profile + receipt +
 * audit are atomic; email uses a separate, fixed invitation request after commit. */
export function createStaffProvisioningService(deps: Dependencies) {
  const verify = deps.verify || verifyPortalEmployee
  const clock = deps.now || (() => new Date())
  async function authorize() {
    try {
      const actor = await deps.authorize()
      if (!actor.administrator) throw new StaffManagementError('Full administrator access is required.', 403, 'FORBIDDEN')
      return actor
    } catch (error) { throw safeError(error) }
  }
  async function verifyAdministrator(client: PoolClient, actor: PortalEmployee) {
    if (!actor.administrator) throw new StaffManagementError('Full administrator access is required.', 403, 'FORBIDDEN')
    try { await verify(client, actor, true) } catch (error) { throw safeError(error) }
    if (actor.source === 'owner') {
      if (!Number.isSafeInteger(actor.sessionVersion) || (actor.sessionVersion ?? -1) < 0) throw new StaffManagementError('Owner session metadata could not be verified. Sign in again.', 401, 'AUTH_REVOKED')
      // Use this transaction client, not a session helper that re-enters the
      // pool while holding locks. Password revocation must win before a write.
      const current = (await client.query('SELECT session_version FROM public.admin_security_settings WHERE id=1 FOR SHARE')).rows[0]
      if (!current || Number(current.session_version) !== actor.sessionVersion) throw new StaffManagementError('Owner credentials changed while this request was waiting. Sign in again.', 401, 'AUTH_REVOKED')
    }
  }
  async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient | undefined, committing = false, failed = true
    try {
      client = await deps.database.connect(); await client.query('BEGIN')
      const result = await work(client)
      committing = true; await client.query('COMMIT'); failed = false
      return result
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined)
      if (committing) throw new StaffManagementError('The saved profile result is uncertain. Refresh or retry this exact request ID; do not start a second request.', 503, 'PROVISIONING_SAVE_UNCERTAIN')
      throw safeError(error)
    } finally { client?.release(failed) }
  }
  async function receiptFor(client: PoolClient, actor: PortalEmployee, requestId: string) {
    const result = await client.query<Receipt>(`SELECT ${RECEIPT_FIELDS} FROM public.staff_provisioning_requests WHERE id=$1 AND actor_id=$2`, [requestId, actor.id])
    if (!result.rows[0]) throw new StaffManagementError('No provisioning result is recorded for this administrator and request. Retry the same request only if you intended to create this user.', 404, 'PROVISIONING_NOT_FOUND')
    return result.rows[0]
  }
  async function readResult(actor: PortalEmployee, requestId: string, duplicate: boolean, error?: StaffManagementError): Promise<StaffProvisioningResult> {
    return transaction(async client => {
      await verifyAdministrator(client, actor)
      const receipt = await receiptFor(client, actor, requestId)
      const result = await client.query<StaffProfile>(`SELECT ${FIELDS} FROM public.staff_members WHERE id=$1 FOR SHARE`, [receipt.staff_id])
      const staff = result.rows[0]
      if (!staff) throw new StaffManagementError('This request created a user who was subsequently removed. Review the directory; this request will not create a replacement.', 409, 'PROVISIONED_STAFF_REMOVED')
      if (!staffRoleSchema.safeParse(staff.role).success) throw new StaffManagementError('This user now has an unsupported role. Review the directory before inviting them.', 409, 'STAFF_ROLE_INVALID')
      const invitations = await client.query(`SELECT id,staff_id,request_id,requested_by,request_hash,delivery_state,created_at,expires_at,accepted_at,consumed_at
        FROM public.staff_invites WHERE staff_id=$1 AND request_id=$2`, [staff.id, receipt.invitation_request_id])
      const invitation = staffInvitationSummary(invitations.rows[0], clock())
      const identityOrGrantChanged = fingerprint(staff) !== receipt.profile_fingerprint
      // A valid later name edit may replace the provisional email label.
      // Completed acceptance remains valid if identity and grant are unchanged.
      const changed = identityOrGrantChanged || (invitation.status !== 'accepted' && String(staff.updatedAt) !== receipt.profile_updated_at)
      let provisioningStatus: StaffProvisioningResult['provisioningStatus'] = 'pending'
      let message = invitation.message, errorCode: string | undefined
      if (changed) {
        provisioningStatus = 'blocked'; errorCode = 'PROVISIONED_STAFF_CHANGED'
        message = 'The saved user changed after this request. Review the current profile and invitations in Users & access; this workflow will not change the grant or send a new invitation.'
      } else if (invitation.status === 'accepted') provisioningStatus = 'accepted'
      else if (invitation.status === 'failed') {
        provisioningStatus = invitation.deliveryState === 'not_attempted' ? 'blocked' : 'failed'
        errorCode = invitation.deliveryState === 'not_attempted' ? 'INVITATION_NOT_ATTEMPTED' : 'INVITATION_REJECTED'
      } else if (invitation.status === 'revoked' || invitation.status === 'expired') provisioningStatus = 'blocked'
      else if (invitation.deliveryState === 'unknown') provisioningStatus = 'unknown'
      else if (invitation.status === 'not_invited') message = 'The Limited user profile is saved. No invitation attempt is recorded yet. Retry this same request to continue setup without creating another user.'
      if (error && !changed && invitation.status !== 'accepted') {
        provisioningStatus = error.code.includes('UNCERTAIN') ? 'unknown' : 'blocked'
        message = `The user profile remains saved. ${error.message}`; errorCode = error.code
      }
      return {
        type: 'staff-provisioning', success: true, requestId, invitationRequestId: receipt.invitation_request_id,
        duplicate, profileCreated: true, nameProvisional: Boolean(receipt.name_provisional) && staff.name === staff.email,
        // This workflow needs identity/grant evidence, not later private notes.
        staff: { ...staff, phone: null, department: null, title: null, notes: null, invitation }, invitation,
        provisioningStatus, sourceUrl: '/admin/team', message, ...(errorCode ? { errorCode } : {}),
      }
    })
  }
  async function getStaffProvisioning(requestId: string) {
    const actor = await authorize()
    if (!requestIdValid(requestId)) throw new StaffManagementError('Use a valid provisioning request ID.', 400, 'INVALID_PROVISIONING_REQUEST')
    return readResult(actor, requestId, true)
  }
  async function provisionLimitedStaff(raw: unknown): Promise<StaffProvisioningResult> {
    const actor = await authorize(), parsed = staffProvisioningInputSchema.safeParse(raw)
    if (!parsed.success) throw new StaffManagementError('Provide a valid email and request ID. This action supports only a Limited account and the documented department roles.', 400, 'INVALID_PROVISIONING_REQUEST')
    const input = parsed.data, name = input.name || input.email
    const payloadHash = hash({ email: input.email, name, nameProvisional: !input.name, role: input.role, accessLevel: 'limited' })
    const prepared = await transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`staff-provisioning:${input.requestId}`])
      await verifyAdministrator(client, actor)
      const previous = await client.query<Receipt>(`SELECT ${RECEIPT_FIELDS} FROM public.staff_provisioning_requests WHERE id=$1`, [input.requestId])
      if (previous.rows[0]) {
        if (previous.rows[0].actor_id !== actor.id || previous.rows[0].payload_hash !== payloadHash) throw new StaffManagementError('This request ID belongs to a different administrator or input. Review its saved result instead of changing the request.', 409, 'PROVISIONING_REQUEST_CONFLICT')
        return { receipt: previous.rows[0], duplicate: true }
      }
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`staff-email:${input.email}`])
      const staff = await insertStaffProfile(client, managementActor(actor), { name, email: input.email, role: input.role, status: 'active', accessLevel: 'limited' })
      const receipt: Receipt = { id: input.requestId, actor_id: actor.id, payload_hash: payloadHash, staff_id: staff.id,
        profile_fingerprint: fingerprint(staff), profile_updated_at: String(staff.updatedAt), name_provisional: !input.name, invitation_request_id: randomUUID() }
      await client.query(`INSERT INTO public.staff_provisioning_requests(${RECEIPT_FIELDS}) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [
        receipt.id, receipt.actor_id, receipt.payload_hash, receipt.staff_id, receipt.profile_fingerprint, receipt.profile_updated_at, receipt.name_provisional, receipt.invitation_request_id,
      ])
      return { receipt, duplicate: false }
    })
    const current = await readResult(actor, input.requestId, prepared.duplicate)
    if (current.provisioningStatus === 'blocked' || current.invitation.status !== 'not_invited') return current
    try {
      await (deps.invite || inviteStaffMember)(prepared.receipt.staff_id, {
        requestId: prepared.receipt.invitation_request_id, expectedUpdatedAt: prepared.receipt.profile_updated_at,
      }, { actorId: actor.id, onlyIfNeverInvited: true, verify: client => verifyAdministrator(client, actor) })
    } catch (error) {
      const problem = safeError(error)
      if (problem.status === 401 || problem.status === 403) throw problem
      return readResult(actor, input.requestId, prepared.duplicate, problem)
    }
    return readResult(actor, input.requestId, prepared.duplicate)
  }
  return { authorize, getStaffProvisioning, provisionLimitedStaff }
}

const service = createStaffProvisioningService({ database: pool, authorize: () => requirePortalEmployee(true) })
export const { getStaffProvisioning, provisionLimitedStaff } = service

export function staffProvisioningErrorResponse(error: unknown) {
  const problem = safeError(error)
  return Response.json({ error: problem.message, code: problem.code, sourceUrl: '/admin/team' }, {
    status: problem.status, headers: { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' },
  })
}
