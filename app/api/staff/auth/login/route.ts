import { isSameOriginRequest } from '@/lib/request-origin'
import { NextRequest, NextResponse } from 'next/server'
import { pool } from '@/lib/db'
import { createStaffToken, ensureStaffCredentialsTable, isStaffRole, staffHome, STAFF_COOKIE, verifyStaffPassword } from '@/lib/staff-auth'
import { authCookieOptions } from '@/lib/session-cookie'
import { ADMIN_COOKIE } from '@/lib/admin-auth'
import { normalizeStaffAccessLevel } from '@/lib/staff-access'

export const runtime = 'nodejs'
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'Invalid origin.' }, { status: 403 })
  try {
    const body = await request.json()
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (!email || !password || email.length > 200 || password.length > 1024) {
      return NextResponse.json({ error: 'Enter your work email and password.' }, { status: 400 })
    }
    if (!process.env.BETTER_AUTH_SECRET && !process.env.ADMIN_SESSION_SECRET) {
      return NextResponse.json({ error: 'Staff sign-in is not configured on this deployment.' }, { status: 503 })
    }
    await ensureStaffCredentialsTable()
    const result = await pool.query(
      `SELECT s.id, s.name, s.email, s.role, s.status, c.password_hash, c.session_version,
              coalesce(to_jsonb(s)->>'access_level', 'limited') AS access_level
       FROM staff_members s JOIN staff_credentials c ON c.staff_id = s.id
       WHERE lower(s.email) = $1 LIMIT 1`, [email])
    const row = result.rows[0]
    if (!row || row.status !== 'active' || !await verifyStaffPassword(password, row.password_hash)) {
      return NextResponse.json({ error: 'Invalid email or password, or account is inactive.' }, { status: 401 })
    }
    if (!isStaffRole(row.role)) return NextResponse.json({ error: 'This account does not have a supported portal role.' }, { status: 403 })
    const session = createStaffToken({ id: row.id, name: row.name, email: row.email, role: row.role }, Number(row.session_version))
    const accessLevel = normalizeStaffAccessLevel(row.access_level)
    const response = NextResponse.json({ success: true, role: row.role, accessLevel, redirectTo: staffHome(row.role, accessLevel) })
    response.cookies.set(STAFF_COOKIE, session.token, authCookieOptions(session.maxAge))
    response.cookies.set(ADMIN_COOKIE, '', authCookieOptions(0))
    return response
  } catch (error) {
    console.error('[staff-auth] Login failed', error)
    return NextResponse.json({ error: 'Unable to sign in right now.' }, { status: 500 })
  }
}
