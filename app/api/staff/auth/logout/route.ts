import { NextResponse } from 'next/server'
import { STAFF_COOKIE } from '@/lib/staff-auth'
import { ADMIN_COOKIE } from '@/lib/admin-auth'
import { authCookieOptions } from '@/lib/session-cookie'
export async function POST() {
  const response = NextResponse.json({ success: true })
  response.cookies.set(STAFF_COOKIE, '', authCookieOptions(0))
  response.cookies.set(ADMIN_COOKIE, '', authCookieOptions(0))
  return response
}
