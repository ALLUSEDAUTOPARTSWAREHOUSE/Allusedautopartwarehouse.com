import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import type { PoolClient } from 'pg'
import { createElement } from 'react'
import StaffInviteEmail from '@/emails/staff-invite'
import { pool } from '@/lib/db'
import { sendReactEmail, type MailResult } from '@/lib/mailer'
import { accountEmailSender } from '@/lib/email-sender'

export const INVITE_TTL_HOURS = 72

function tokenDigest(token: string) {
  const secret = process.env.BETTER_AUTH_SECRET || process.env.ADMIN_SESSION_SECRET
  if (!secret) throw new Error('Staff invite signing secret is not configured')
  return createHash('sha256').update(`${token}:${secret}`).digest('hex')
}

export async function ensureStaffInvitesTable() {
  await pool.query(`CREATE TABLE IF NOT EXISTS staff_invites (
    id BIGSERIAL PRIMARY KEY,
    staff_id TEXT NOT NULL,
    token_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    accepted_at TIMESTAMPTZ,
    request_id UUID UNIQUE,
    requested_by TEXT,
    request_hash TEXT,
    delivery_state TEXT CHECK(delivery_state IN ('sending','accepted','not_attempted','rejected','unknown')),
    delivery_recorded_at TIMESTAMPTZ,
    provider_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`)
  await pool.query('CREATE INDEX IF NOT EXISTS staff_invites_staff_idx ON staff_invites (staff_id, created_at DESC)')
}

export async function createStaffInvite(staffId: string, client?: Pick<PoolClient, 'query'>, request?: { id: string; actorId: string; hash: string }) {
  if (!client) await ensureStaffInvitesTable()
  const database = client || pool
  await database.query('UPDATE staff_invites SET consumed_at = NOW() WHERE staff_id = $1 AND consumed_at IS NULL', [staffId])
  const token = randomBytes(32).toString('base64url')
  if (request) await database.query(
    `INSERT INTO staff_invites (staff_id, token_hash, expires_at,request_id,requested_by,request_hash,delivery_state)
     VALUES ($1,$2,NOW() + ($3 || ' hours')::interval,$4,$5,$6,'sending')`,
    [staffId, tokenDigest(token), String(INVITE_TTL_HOURS), request.id, request.actorId, request.hash])
  else await database.query(
    `INSERT INTO staff_invites (staff_id, token_hash, expires_at) VALUES ($1, $2, NOW() + ($3 || ' hours')::interval)`,
    [staffId, tokenDigest(token), String(INVITE_TTL_HOURS)])
  return token
}

export async function consumeStaffInvite(token: string, staffId: string, client?: Pick<PoolClient, 'query'>) {
  if (!client) await ensureStaffInvitesTable()
  const database = client || pool
  const result = await database.query(
    `UPDATE staff_invites SET consumed_at = NOW(), accepted_at = NOW()
     WHERE staff_id = $1 AND token_hash = $2
       AND consumed_at IS NULL AND expires_at > NOW()
     RETURNING id`,
    [staffId, tokenDigest(token)])
  return result.rows.length === 1
}

export async function revokeStaffInvite(token: string, staffId: string, client?: Pick<PoolClient, 'query'>) {
  if (!client) await ensureStaffInvitesTable()
  await (client || pool).query('UPDATE staff_invites SET consumed_at=NOW() WHERE staff_id=$1 AND token_hash=$2 AND consumed_at IS NULL', [staffId, tokenDigest(token)])
}

export async function sendStaffInviteEmail(params: { email: string; name: string; inviteUrl: string; requestId: string }): Promise<MailResult> {
  const from = accountEmailSender()
  if (!from) return { ok: false, deliveryState: 'not_attempted', retryable: true }
  let timeout: ReturnType<typeof setTimeout> | undefined
  const send = sendReactEmail({
    from,
    to: [params.email],
    subject: 'You are invited to the AUAPW team portal',
    react: createElement(StaffInviteEmail, {
      name: params.name,
      inviteUrl: params.inviteUrl,
      loginUrl: `${new URL(params.inviteUrl).origin}/staff/login`,
      expiresHours: INVITE_TTL_HOURS,
    }),
    idempotencyKey: `staff-invitation/${params.requestId}`,
    logErrors: false,
  })
  try {
    return await Promise.race([send, new Promise<MailResult>(resolve => {
      timeout = setTimeout(() => resolve({ ok: false, deliveryState: 'unknown', retryable: false }), 25000)
    })])
  } finally { if (timeout) clearTimeout(timeout) }
}
