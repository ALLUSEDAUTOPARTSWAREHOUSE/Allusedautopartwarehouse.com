import 'server-only'
import type { PoolClient } from 'pg'
import { getAdminSession, type AdminSession } from '@/lib/admin-auth'
import { getStaffSession, type StaffSession } from '@/lib/staff-auth'
import type { KnowledgeRole } from '@/lib/knowledge-policy'

export class PortalAccessError extends Error {
  constructor(message = 'Sign in to use the staff portal.', readonly status = 401, readonly code = 'UNAUTHORIZED') { super(message); this.name = 'PortalAccessError' }
}
export type PortalEmployee = {
  id: string; email: string; name: string; role: KnowledgeRole | 'admin'; source: 'owner' | 'staff'; administrator: boolean; sessionVersion: number | null
}
type Sessions = { admin: () => Promise<AdminSession | null>; staff: () => Promise<StaffSession | null> }
export async function requirePortalEmployee(requireAdmin = false, sessions: Sessions = { admin: getAdminSession, staff: getStaffSession }): Promise<PortalEmployee> {
  const admin = await sessions.admin()
  if (admin && admin.source !== 'staff') return { id: `admin:${admin.email.toLowerCase()}`, email: admin.email, name: admin.name || admin.email, role: 'admin', source: 'owner', administrator: true, sessionVersion: admin.sessionVersion ?? null }
  const staff = await sessions.staff()
  if (!staff || !Number.isSafeInteger(staff.sessionVersion) || (staff.sessionVersion ?? -1) < 0) throw new PortalAccessError()
  const administrator = Boolean(admin && admin.source === 'staff' && admin.staffId === staff.id && admin.email === staff.email && staff.accessLevel === 'all')
  if (requireAdmin && !administrator) throw new PortalAccessError('Full administrator access is required.', 403, 'FORBIDDEN')
  return { id: staff.id, email: staff.email, name: staff.name, role: staff.role, source: 'staff', administrator, sessionVersion: staff.sessionVersion! }
}
/** Recheck current credentials/access; lock both rows during an administrator mutation. */
export async function verifyPortalEmployee(database: Pick<PoolClient, 'query'>, person: PortalEmployee, lock = false) {
  if (person.source === 'owner') return
  const { rows } = await database.query(`SELECT s.name,s.email,s.role,s.status,coalesce(to_jsonb(s)->>'access_level','limited') AS access_level,c.session_version
    FROM public.staff_members s JOIN public.staff_credentials c ON c.staff_id=s.id WHERE s.id=$1${lock ? ' FOR SHARE OF s,c' : ''}`, [person.id])
  const member = rows[0]
  if (!member || member.status !== 'active' || member.email !== person.email || member.role !== person.role || Number(member.session_version) !== person.sessionVersion || (person.administrator && member.access_level !== 'all')) throw new PortalAccessError('Your staff access changed. Sign in again.', 401, 'ACCESS_CHANGED')
  person.name = String(member.name || member.email)
}
