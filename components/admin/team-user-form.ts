/** Client-safe team directory contracts. Authorization is enforced by the API. */
export type StaffRole = 'sales_agent' | 'support_team' | 'developer_team'
export type AccessLevel = 'limited' | 'all'
export interface TeamUser {
  id: string
  name: string
  email: string
  phone: string | null
  role: StaffRole
  accessLevel: AccessLevel
  department: string | null
  title: string | null
  status: string
  notes: string | null
  createdAt: string
  updatedAt: string
}
export type TeamUserForm = Pick<TeamUser, 'name' | 'email' | 'role' | 'accessLevel'> & {
  phone: string
  department: string
  title: string
  notes: string
}
export const EMPTY_USER_FORM: TeamUserForm = {
  name: '', email: '', phone: '', role: 'sales_agent', accessLevel: 'limited', department: '', title: '', notes: '',
}
export const ACCESS_LABELS: Record<AccessLevel, string> = { limited: 'Limited access', all: 'All access' }
export const ACCESS_DESCRIPTIONS: Record<AccessLevel, string> = {
  limited: 'Assigned sales or support work, or the developer workspace, according to the department role. No admin user management or settings.',
  all: 'Full admin dashboard, including products, reports, orders, leads, content, user management, and settings.',
}

export class TeamRequestError extends Error {
  constructor(message: string, readonly status?: number, readonly uncertain = false) {
    super(message)
    this.name = 'TeamRequestError'
  }
}

type Fetcher = typeof fetch
export async function teamRequest(path: string, init: RequestInit = {}, fetcher: Fetcher = fetch): Promise<Record<string, unknown>> {
  let response: Response
  try {
    response = await fetcher(path, { credentials: 'include', cache: 'no-store', ...init })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    throw new TeamRequestError('The server response was not received. Check the directory before repeating this action.', undefined, true)
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const message = typeof data?.error === 'string' ? data.error : `The request was not confirmed (HTTP ${response.status}).`
    throw new TeamRequestError(message, response.status, response.status >= 500)
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new TeamRequestError('The server response could not be verified. Check the directory before repeating this action.', response.status, true)
  }
  return data
}

export function isTeamUser(value: unknown): value is TeamUser {
  if (!value || typeof value !== 'object') return false
  const row = value as Record<string, unknown>
  return typeof row.id === 'string' && Boolean(row.id)
    && typeof row.name === 'string' && typeof row.email === 'string'
    && ['sales_agent', 'support_team', 'developer_team'].includes(String(row.role))
    && (row.accessLevel === 'limited' || row.accessLevel === 'all')
    && typeof row.status === 'string'
    && typeof row.updatedAt === 'string' && Number.isFinite(Date.parse(row.updatedAt))
    && typeof row.createdAt === 'string' && Number.isFinite(Date.parse(row.createdAt))
    && ['phone', 'department', 'title', 'notes'].every(key => row[key] === null || typeof row[key] === 'string')
}

export function userForm(member: TeamUser): TeamUserForm {
  return {
    name: member.name, email: member.email, phone: member.phone ?? '', role: member.role, accessLevel: member.accessLevel,
    department: member.department ?? '', title: member.title ?? '', notes: member.notes ?? '',
  }
}

export function needsAllAccessConfirmation(form: TeamUserForm, existing: TeamUser | null) {
  return form.accessLevel === 'all' && existing?.accessLevel !== 'all'
}

export async function saveTeamProfile({ form, existing, confirmAllAccess }: {
  form: TeamUserForm
  existing: TeamUser | null
  confirmAllAccess: boolean
}, fetcher: Fetcher = fetch): Promise<TeamUser> {
  if (!form.name.trim() || !form.email.trim()) throw new TeamRequestError('Name and email are required.')
  if (needsAllAccessConfirmation(form, existing) && !confirmAllAccess) {
    throw new TeamRequestError('Confirm that this user should receive full admin and user-management access.')
  }
  const data = await teamRequest(existing ? `/api/admin/staff/${encodeURIComponent(existing.id)}` : '/api/admin/staff', {
    method: existing ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...form, name: form.name.trim(), email: form.email.trim().toLowerCase(),
      ...(needsAllAccessConfirmation(form, existing) ? { confirmAllAccess: true } : {}),
      ...(existing ? { expectedUpdatedAt: existing.updatedAt } : {}),
    }),
  }, fetcher)
  if (data.success !== true || !isTeamUser(data.staff) || (existing && data.staff.id !== existing.id)) {
    throw new TeamRequestError('The saved user could not be verified. Reload the directory before repeating the profile save.', undefined, true)
  }
  return data.staff
}

export async function saveTeamPassword(id: string, password: string, expectedUpdatedAt?: string, fetcher: Fetcher = fetch) {
  if (password.length < 12 || password.length > 256) throw new TeamRequestError('Password must be between 12 and 256 characters.')
  const data = await teamRequest(`/api/admin/staff/${encodeURIComponent(id)}/credentials`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password, ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}) }),
  }, fetcher)
  if (data.success !== true) throw new TeamRequestError('The password change could not be confirmed. Retry password setup for this user.', undefined, true)
  return data
}
