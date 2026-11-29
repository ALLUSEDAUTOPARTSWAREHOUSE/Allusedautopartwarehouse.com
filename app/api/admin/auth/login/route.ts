import { isSameOriginRequest } from '@/lib/request-origin'
import { NextRequest, NextResponse } from 'next/server'
import {
  validateAdminCredentials,
  generateAdminToken,
  ADMIN_COOKIE,
  ADMIN_SESSION_MAX_AGE,
} from '@/lib/admin-auth'
import { getAdminSessionVersion } from '@/lib/admin-passwords'
import { authCookieOptions } from '@/lib/session-cookie'
import { STAFF_COOKIE } from '@/lib/staff-auth'

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ message: 'Invalid origin.' }, { status: 403 })
  try {
    const body = await request.json()
    // Accept either `email` or legacy `username`
    const emailValue = body.email ?? body.username
    const email = typeof emailValue === 'string' ? emailValue.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''

    if (!email || !password || email.length > 200 || password.length > 1024) {
      return NextResponse.json(
        { message: 'Email and password required' },
        { status: 400 }
      )
    }

    const validation = await validateAdminCredentials(email, password)

    if (!validation.valid) {
      console.log(
        `[v0] Failed admin login attempt for: ${email} at ${new Date().toISOString()}`
      )
      return NextResponse.json({ message: validation.message }, { status: 401 })
    }

    const token = generateAdminToken(email.trim().toLowerCase(), await getAdminSessionVersion())

    console.log(`[v0] Admin login successful for: ${email}`)

    const response = NextResponse.json(
      {
        success: true,
        message: 'Login successful',
        user: { email, role: 'admin' },
      },
      { status: 200 }
    )

    response.cookies.set(ADMIN_COOKIE, token, authCookieOptions(ADMIN_SESSION_MAX_AGE))
    response.cookies.set(STAFF_COOKIE, '', authCookieOptions(0))

    return response
  } catch (error) {
    console.error('[v0] Admin login error:', error)
    return NextResponse.json({ message: 'Authentication error' }, { status: 500 })
  }
}
