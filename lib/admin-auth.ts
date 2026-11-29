import { createHash, createHmac, timingSafeEqual } from 'crypto'
import { cookies } from 'next/headers'
import { getAdminSecurityState, getAdminSessionVersion, verifyPassword } from '@/lib/admin-passwords'
import { getStaffSession, STAFF_COOKIE, type StaffRole } from '@/lib/staff-auth'

/**
 * Admin authentication backend.
 *
 * Credentials are sourced from environment variables. Sessions are stateless,
 * HMAC-signed tokens with an expiry, stored in an httpOnly cookie so they are
 * never exposed to client-side JavaScript.
 *
 * There is deliberately no fallback password: ADMIN_PASSWORD must be set or
 * admin login stays disabled. Set BETTER_AUTH_SECRET or ADMIN_SESSION_SECRET
 * to a strong random value for production deployments.
 */

export const ADMIN_COOKIE = 'auapw_admin_session'
export type AdminSession = {
  email: string
  source: 'owner' | 'staff'
  staffId?: string
  name?: string
  staffRole?: StaffRole
  readonly sessionVersion?: number
}
const SESSION_TTL_MS = 1000 * 60 * 60 * 8 // 8 hours

function getSecret(): string | null {
  const secret = process.env.BETTER_AUTH_SECRET || process.env.ADMIN_SESSION_SECRET
  if (secret) return secret
  const password = process.env.ADMIN_PASSWORD
  if (password) return createHash('sha256').update(`auapw-admin-session:${password}`).digest('hex')
  return process.env.NODE_ENV === 'production' ? null : 'auapw-dev-only-secret-change-me'
}

const ADMIN_EMAIL_ALIASES = [
  'info@allusedautopartswarehouse.com',
  'info@auapw.com',
]

function getConfiguredAdminEmail() {
  return (process.env.ADMIN_EMAIL || 'Info@Allusedautopartswarehouse.com').trim().toLowerCase()
}

function getAllowedAdminEmails() {
  return Array.from(new Set([getConfiguredAdminEmail(), ...ADMIN_EMAIL_ALIASES]))
}

export function isAllowedAdminEmail(email: string) {
  const candidate = email.trim().toLowerCase()
  return getAllowedAdminEmails().some((allowed) => safeEqual(candidate, allowed))
}

function getAdminCredentials() {
  return {
    email: getConfiguredAdminEmail(),
    password: process.env.ADMIN_PASSWORD || '',
  }
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex')
}

// Compare using constant-time equality for equal-length byte sequences.
// `timingSafeEqual` requires equal-length buffers.
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

/** Validate admin login credentials against configured environment variables. */
export async function validateAdminCredentials(
  email: string,
  password: string
): Promise<{ valid: boolean; message: string }> {
  if (!email || !password) {
    return { valid: false, message: 'Email and password required' }
  }

  const creds = getAdminCredentials()
  const security = await getAdminSecurityState()
  if ((!security.passwordHash && !creds.password) || !getSecret()) {
    console.error('[admin] Login is disabled: administrator credentials or session secret are not configured')
    return {
      valid: false,
      message: 'Admin login is not configured on this server. Ask an administrator to configure the production credentials and session secret.',
    }
  }

  const emailOk = isAllowedAdminEmail(email)
  const passwordOk = security.passwordHash
    ? await verifyPassword(password, security.passwordHash)
    : safeEqual(password, creds.password)

  if (!emailOk || !passwordOk) {
    return { valid: false, message: 'Invalid email or password' }
  }

  return { valid: true, message: 'Login successful' }
}

/** Generate a stateless, signed admin session token. Format: base64url(payload).signature */
export function generateAdminToken(adminEmail: string, sessionVersion = 0): string {
  const secret = getSecret()
  if (!secret) throw new Error('Admin session secret is not configured')
  const payload = {
    email: adminEmail,
    role: 'admin',
    sessionVersion,
    exp: Date.now() + SESSION_TTL_MS,
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature = sign(encoded, secret)
  return `${encoded}.${signature}`
}

/** Verify a signed admin session token. */
export function verifyAdminToken(token: string | undefined): {
  valid: boolean
  email?: string
} {
  const secret = getSecret()
  if (!secret || !token || !token.includes('.')) return { valid: false }

  const [encoded, signature, extra] = token.split('.')
  if (!encoded || !signature || extra !== undefined) return { valid: false }
  const expected = sign(encoded, secret)

  if (!safeEqual(signature, expected)) return { valid: false }

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString())
    if (payload.role !== 'admin' || typeof payload.email !== 'string' || !payload.email) return { valid: false }
    if (!Number.isFinite(payload.exp) || payload.exp <= Date.now()) {
      return { valid: false }
    }
    return { valid: true, email: payload.email }
  } catch {
    return { valid: false }
  }
}

/** Owner credentials remain separate from an individual staff access grant. */
export async function getOwnerAdminSession(): Promise<AdminSession | null> {
  const cookieStore = await cookies()
  // An account switch must never inherit another account's owner cookie,
  // including stale dual-cookie sessions created by older deployments.
  if (cookieStore.get(STAFF_COOKIE)?.value) return null
  const token = cookieStore.get(ADMIN_COOKIE)?.value
  const result = verifyAdminToken(token)
  if (!result.valid || !result.email) return null
  const currentVersion = await getAdminSessionVersion()
  const tokenPayload = JSON.parse(Buffer.from(token!.split('.')[0], 'base64url').toString())
  if (Number(tokenPayload.sessionVersion ?? 0) !== currentVersion) return null
  return { email: result.email, source: 'owner', sessionVersion: currentVersion }
}

/** Every staff request is checked against its live status, version and grant. */
export async function getAdminSession(): Promise<AdminSession | null> {
  if ((await cookies()).get(STAFF_COOKIE)?.value) {
    const staff = await getStaffSession()
    if (!staff || staff.accessLevel !== 'all') return null
    return { email: staff.email, source: 'staff', staffId: staff.id, name: staff.name, staffRole: staff.role }
  }
  return getOwnerAdminSession()
}

export const ADMIN_SESSION_MAX_AGE = SESSION_TTL_MS / 1000
