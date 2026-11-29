import 'server-only'
import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { cookies } from 'next/headers'
import { pool } from '@/lib/db'
import { normalizeStaffAccessLevel, STAFF_ROLES, type StaffAccessLevel, type StaffDepartmentRole } from '@/lib/staff-access'

const scrypt = promisify(scryptCallback)
export const STAFF_COOKIE = 'auapw_staff_session'
const TTL_SECONDS = 60 * 60 * 8
export type StaffRole = StaffDepartmentRole
export type StaffSession = { id: string; email: string; name: string; role: StaffRole; accessLevel: StaffAccessLevel; exp: number; readonly sessionVersion?: number }

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (STAFF_ROLES as readonly string[]).includes(value)
}

function secret() {
  return process.env.BETTER_AUTH_SECRET || process.env.ADMIN_SESSION_SECRET || null
}
export async function ensureStaffCredentialsTable() {
  await pool.query(`CREATE TABLE IF NOT EXISTS staff_credentials (
    staff_id TEXT PRIMARY KEY,
    password_hash TEXT NOT NULL,
    session_version INTEGER NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`)
}
export async function hashStaffPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const derived = (await scrypt(password, salt, 64)) as Buffer
  return `scrypt:${salt}:${derived.toString('hex')}`
}
export async function verifyStaffPassword(password: string, encoded: string) {
  const [algorithm, salt, digest, extra] = encoded.split(':')
  if (algorithm !== 'scrypt' || !/^[a-f0-9]{32}$/i.test(salt ?? '') || !/^[a-f0-9]{128}$/i.test(digest ?? '') || extra !== undefined) return false
  try {
    const expected = Buffer.from(digest, 'hex')
    const actual = (await scrypt(password, salt, 64)) as Buffer
    if (timingSafeEqual(expected, actual)) return true
    // The older owner password screen used the same stored format with a
    // binary salt. Existing credentials from that screen must still work.
    const legacy = (await scrypt(password, Buffer.from(salt, 'hex'), 64)) as Buffer
    return timingSafeEqual(expected, legacy)
  } catch { return false }
}
function signature(value: string, key: string) {
  return createHmac('sha256', key).update(value).digest('base64url')
}
export function createStaffToken(staff: Omit<StaffSession, 'exp' | 'accessLevel'>, version: number) {
  const key = secret()
  if (!key) throw new Error('Staff session signing secret is not configured')
  // Access is deliberately absent from the token: every authorized request
  // reads the current grant from the database, including older tokens.
  const payload = { id: staff.id, email: staff.email, name: staff.name, role: staff.role, exp: Math.floor(Date.now()/1000) + TTL_SECONDS, v: version }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return { token: encoded + '.' + signature(encoded, key), maxAge: TTL_SECONDS }
}
export async function getStaffSession(): Promise<StaffSession | null> {
  const key = secret()
  const token = (await cookies()).get(STAFF_COOKIE)?.value
  if (!key || !token) return null
  const [encoded, supplied, extra] = token.split('.')
  if (!encoded || !supplied || extra !== undefined) return null
  const expected = Buffer.from(signature(encoded, key))
  const got = Buffer.from(supplied)
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null
  try {
    const data = JSON.parse(Buffer.from(encoded, 'base64url').toString()) as StaffSession & { v: number }
    if (typeof data.id !== 'string' || !data.id || typeof data.email !== 'string' || !data.email || !Number.isFinite(data.exp) || data.exp <= Date.now()/1000) return null
    if (!isStaffRole(data.role) || !Number.isSafeInteger(data.v) || data.v < 0) return null
    await ensureStaffCredentialsTable()
    const result = await pool.query(
      `SELECT s.email, s.name, s.role, s.status, c.session_version,
              coalesce(to_jsonb(s)->>'access_level', 'limited') AS access_level
       FROM staff_members s JOIN staff_credentials c ON c.staff_id = s.id WHERE s.id = $1`, [data.id])
    const row = result.rows[0]
    if (!row || row.status !== 'active' || row.email !== data.email || row.role !== data.role || Number(row.session_version) !== Number(data.v)) return null
    return { id: data.id, email: row.email, name: row.name, role: row.role, accessLevel: normalizeStaffAccessLevel(row.access_level), exp: data.exp, sessionVersion: Number(row.session_version) }
  } catch { return null }
}
export function staffHome(role: StaffRole, accessLevel: StaffAccessLevel = 'limited') {
  if (accessLevel === 'all') return '/admin/workspace'
  if (role === 'buying_team' || role === 'finance_team') return '/staff/operations'
  return role === 'sales_agent' ? '/staff/sales' : role === 'support_team' ? '/staff/support' : '/staff/developer'
}
