import { isSameOriginRequest } from '@/lib/request-origin'
import { NextRequest, NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { consumeStaffInvite } from '@/lib/staff-invites'
import { hashStaffPassword, isStaffRole, STAFF_COOKIE } from '@/lib/staff-auth'
import { ADMIN_COOKIE } from '@/lib/admin-auth'
import { authCookieOptions } from '@/lib/session-cookie'
import { normalizeStaffAccessLevel, staffAcceptInviteSchema } from '@/lib/staff-access'
import { writeStaffAccessEvent } from '@/lib/staff-management'
import { readStaffManagementJson, staffErrorResponse, staffResponseHeaders } from '@/lib/staff-management-http'

export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid origin.' }, { status: 403, headers: staffResponseHeaders })
  try {
    const { token, staffId, password } = await readStaffManagementJson(request, staffAcceptInviteSchema, { maxBytes: 2048, invalidMessage: 'Use the secure invitation link and a password between 12 and 256 characters.' })
    const client = await pool.connect()
    let committed = false
    try {
      await client.query('BEGIN')
      // Profile/access changes take the same lock before revoking invitations.
      // A revoked invite can never race a credential reset back into effect.
      const staff = await client.query(`SELECT s.id, s.status, s.role, s.email, s.name,
        coalesce(to_jsonb(s)->>'access_level', 'limited') AS access_level
        FROM staff_members s WHERE s.id = $1 FOR UPDATE`, [staffId])
      if (!staff.rows[0] || staff.rows[0].status !== 'active' || !isStaffRole(staff.rows[0].role)) {
        return NextResponse.json({ error: 'This invitation is no longer valid.' }, { status: 410, headers: staffResponseHeaders })
      }
      if (!await consumeStaffInvite(token, staffId, client)) {
        return NextResponse.json({ error: 'This invitation link is invalid or has expired. Ask your administrator to send a new one.' }, { status: 410, headers: staffResponseHeaders })
      }
      const passwordHash = await hashStaffPassword(password)
      await client.query(
        `INSERT INTO staff_credentials (staff_id, password_hash, session_version, updated_at)
         VALUES ($1, $2, 0, NOW())
         ON CONFLICT (staff_id) DO UPDATE SET password_hash = EXCLUDED.password_hash,
         session_version = staff_credentials.session_version + 1, updated_at = NOW()`,
        [staffId, passwordHash])
      const member = staff.rows[0]
      const state = { role: member.role, status: member.status, accessLevel: normalizeStaffAccessLevel(member.access_level) }
      await writeStaffAccessEvent(client, { email: member.email, name: member.name, staffId: member.id, source: 'staff' }, {
        staffId: member.id, action: 'invitation_accepted', before: state, after: state, changedFields: ['credentials', 'invitation'],
      })
      await client.query('COMMIT')
      committed = true
    } finally {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined)
      client.release(!committed)
    }
    const response = NextResponse.json({ success: true, message: 'Password set. Sign in with your own work account.', redirectTo: '/staff/login' }, { headers: staffResponseHeaders })
    response.cookies.set(ADMIN_COOKIE, '', authCookieOptions(0))
    response.cookies.set(STAFF_COOKIE, '', authCookieOptions(0))
    return response
  } catch (error) {
    if (error && typeof error === 'object' && 'status' in error) return staffErrorResponse(error)
    // Never log submitted tokens/passwords or raw database/provider errors.
    return NextResponse.json({ error: 'Unable to activate your account right now. Ask your administrator to check invitation storage.', code: 'INVITATION_SETUP_UNAVAILABLE' }, { status: 503, headers: staffResponseHeaders })
  }
}
