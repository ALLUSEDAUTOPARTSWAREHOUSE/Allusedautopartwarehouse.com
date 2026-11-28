import { isSameOriginRequest } from '@/lib/request-origin'
import { NextRequest, NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { consumeStaffInvite, ensureStaffInvitesTable } from '@/lib/staff-invites'
import { ensureStaffCredentialsTable, hashStaffPassword, isStaffRole, STAFF_COOKIE } from '@/lib/staff-auth'
import { ADMIN_COOKIE } from '@/lib/admin-auth'
import { authCookieOptions } from '@/lib/session-cookie'
import { normalizeStaffAccessLevel } from '@/lib/staff-access'
import { writeStaffAccessEvent } from '@/lib/staff-management'

export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 })
  try {
    const body = await request.json()
    const token = typeof body.token === 'string' ? body.token : ''
    const staffId = typeof body.staffId === 'string' ? body.staffId : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (!token || !staffId || token.length > 512 || staffId.length > 200) {
      return NextResponse.json({ error: 'This invitation link is invalid.' }, { status: 400 })
    }
    if (password.length < 12 || password.length > 256) {
      return NextResponse.json({ error: 'Choose a password between 12 and 256 characters.' }, { status: 400 })
    }
    await ensureStaffCredentialsTable()
    await ensureStaffInvitesTable()
    const passwordHash = await hashStaffPassword(password)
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
        return NextResponse.json({ error: 'This invitation is no longer valid.' }, { status: 410 })
      }
      if (!await consumeStaffInvite(token, staffId, client)) {
        return NextResponse.json({ error: 'This invitation link is invalid or has expired. Ask your administrator to send a new one.' }, { status: 410 })
      }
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
    const response = NextResponse.json({ success: true, message: 'Password set. Sign in with your own work account.', redirectTo: '/admin/login' })
    response.cookies.set(ADMIN_COOKIE, '', authCookieOptions(0))
    response.cookies.set(STAFF_COOKIE, '', authCookieOptions(0))
    return response
  } catch (error) {
    console.error('[staff-invites] Accept invite failed', error)
    return NextResponse.json({ error: 'Unable to activate your account right now.' }, { status: 500 })
  }
}
