import { isSameOriginRequest } from '@/lib/request-origin'
import { NextRequest, NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { createStaffToken, ensureStaffCredentialsTable, isStaffRole, staffHome, STAFF_COOKIE, verifyStaffPassword } from '@/lib/staff-auth'
import { validateAdminCredentials, generateAdminToken, ADMIN_COOKIE, ADMIN_SESSION_MAX_AGE } from '@/lib/admin-auth'
import { getAdminSessionVersion } from '@/lib/admin-passwords'
import { authCookieOptions } from '@/lib/session-cookie'
import { normalizeStaffAccessLevel } from '@/lib/staff-access'

export const runtime = 'nodejs'

/**
 * One portal sign-in endpoint.
 * Staff accounts with provisioned credentials are checked first; all other credentials
 * are checked against the existing administrator authentication system.
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ message: 'Invalid origin.' }, { status: 403 })
  try {
    const body = await request.json()
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (!email || !password || email.length > 200 || password.length > 1024) {
      return NextResponse.json({ message: 'Enter your email and password.' }, { status: 400 })
    }

    let staff: {
      id: string
      name: string
      email: string
      role: string
      status: string
      password_hash: string
      session_version: number
      access_level?: string
    } | undefined
    try {
      await ensureStaffCredentialsTable()
      const staffResult = await pool.query(
        `SELECT s.id, s.name, s.email, s.role, s.status, c.password_hash, c.session_version,
                coalesce(to_jsonb(s)->>'access_level', 'limited') AS access_level
         FROM staff_members s JOIN staff_credentials c ON c.staff_id = s.id
         WHERE lower(s.email) = $1 LIMIT 1`, [email])
      staff = staffResult.rows[0]
    } catch {
      console.error('[portal-auth] Staff lookup failed; continuing with administrator login')
    }

    if (staff) {
      if (staff.status !== 'active' || !await verifyStaffPassword(password, staff.password_hash)) {
        return NextResponse.json({ message: 'Invalid email or password, or account is inactive.' }, { status: 401 })
      }
      if (!isStaffRole(staff.role)) return NextResponse.json({ message: 'This account does not have a supported portal role.' }, { status: 403 })
      const session = createStaffToken(
        { id: staff.id, name: staff.name, email: staff.email, role: staff.role },
        Number(staff.session_version)
      )
      const accessLevel = normalizeStaffAccessLevel(staff.access_level)
      const response = NextResponse.json({ success: true, role: staff.role, accessLevel, redirectTo: staffHome(staff.role, accessLevel) })
      response.cookies.set(STAFF_COOKIE, session.token, authCookieOptions(session.maxAge))
      response.cookies.set(ADMIN_COOKIE, '', authCookieOptions(0))
      return response
    }

    const validation = await validateAdminCredentials(email, password)
    if (!validation.valid) {
      return NextResponse.json({ message: validation.message || 'Invalid email or password.' }, { status: 401 })
    }
    const token = generateAdminToken(email, await getAdminSessionVersion())
    const response = NextResponse.json({ success: true, role: 'admin', redirectTo: '/admin/workspace' })
    response.cookies.set(ADMIN_COOKIE, token, authCookieOptions(ADMIN_SESSION_MAX_AGE))
    response.cookies.set(STAFF_COOKIE, '', authCookieOptions(0))
    return response
  } catch (error) {
    console.error('[portal-auth] Sign-in failed', error)
    return NextResponse.json({ message: 'Unable to sign in right now. Please try again.' }, { status: 500 })
  }
}
