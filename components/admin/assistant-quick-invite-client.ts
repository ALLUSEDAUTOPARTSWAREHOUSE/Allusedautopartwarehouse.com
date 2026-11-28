import { STAFF_ROLES, type StaffDepartmentRole } from '@/lib/staff-access'
import { isStaffProvisioningResult as isProvisioningReceipt, staffProvisioningInputSchema, type StaffProvisioningInput, type StaffProvisioningResult } from '@/lib/staff-provisioning-policy'
import { isStaffInvitationSummary } from '@/components/admin/team-user-form'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

export class QuickInviteError extends Error {
  constructor(message: string, readonly uncertain = false, readonly status?: number) {
    super(message)
    this.name = 'QuickInviteError'
  }
}

/** Accept only the fixed Limited-access provisioning receipt, never model-written success prose. */
export function isStaffProvisioningResult(value: unknown): value is StaffProvisioningResult {
  return isProvisioningReceipt(value)
    && (value.staff.accessLevel === 'limited' || value.provisioningStatus === 'blocked')
    && isStaffInvitationSummary(value.invitation)
    && (value.invitation.requestId === null || value.invitation.requestId === value.invitationRequestId)
    && (value.provisioningStatus !== 'accepted' || value.invitation.status === 'accepted')
}

export function createQuickInviteRequest(email: string, role: StaffDepartmentRole, requestId: string): StaffProvisioningInput {
  if (!(STAFF_ROLES as readonly string[]).includes(role)) throw new QuickInviteError('Choose a supported department role.')
  if (!UUID.test(requestId)) throw new QuickInviteError('A request reference could not be created. Reload this page before trying again.')
  const parsed = staffProvisioningInputSchema.safeParse({ intent: 'create_limited_staff_and_invite', requestId, email, role })
  if (!parsed.success) throw new QuickInviteError('Enter the teammate’s work email address.')
  return parsed.data
}

async function provisioningRequest(path: string, init: RequestInit, fetcher: typeof fetch) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 70000)
  let response: Response
  try {
    response = await fetcher(path, { credentials: 'include', cache: 'no-store', ...init, signal: controller.signal })
  } catch {
    throw new QuickInviteError('The result was not received. Keep this request reference and check its status before retrying.', true)
  } finally {
    clearTimeout(timeout)
  }
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = isRecord(data) && typeof data.error === 'string' ? data.error.slice(0, 500) : `This request was not confirmed (HTTP ${response.status}).`
    throw new QuickInviteError(message, response.status >= 500, response.status)
  }
  if (!isStaffProvisioningResult(data)) throw new QuickInviteError('The server result could not be verified. Check this same request; a completed invitation is not confirmed.', true)
  return data
}

export async function submitQuickInvite(request: StaffProvisioningInput, fetcher: typeof fetch = fetch): Promise<StaffProvisioningResult> {
  const result = await provisioningRequest('/api/admin/staff/provision', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
  }, fetcher)
  if (result.requestId !== request.requestId || (result.provisioningStatus !== 'blocked' && (result.staff.email.toLowerCase() !== request.email.toLowerCase() || result.staff.role !== (request.role ?? 'sales_agent')))) {
    throw new QuickInviteError('The result does not match this email and department. Check this same request in Users & access before repeating it.', true)
  }
  return result
}

export async function readQuickInvite(requestId: string, fetcher: typeof fetch = fetch): Promise<StaffProvisioningResult> {
  if (!UUID.test(requestId)) throw new QuickInviteError('The request reference is invalid.')
  const result = await provisioningRequest(`/api/admin/staff/provision/${encodeURIComponent(requestId)}`, { method: 'GET' }, fetcher)
  if (result.requestId !== requestId) throw new QuickInviteError('The status does not match this request. No new invitation was sent.', true)
  return result
}
