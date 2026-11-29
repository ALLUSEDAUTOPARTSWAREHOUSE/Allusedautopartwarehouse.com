import "server-only"

import { createHash, randomInt, timingSafeEqual } from "crypto"
import { createElement } from "react"
import PasswordResetEmail from "@/emails/password-reset"
import { pool } from "@/lib/db"
import { ensurePasswordTables, saveAdminPassword } from "@/lib/admin-passwords"
import { isAllowedAdminEmail } from "@/lib/admin-auth"
import { sendReactEmail } from "@/lib/mailer"
import { accountEmailSender } from "@/lib/email-sender"
const OTP_TTL_MINUTES = 10
const MAX_ATTEMPTS = 5

// Password reset codes must not be protected by Better Auth's implicit default
// secret or by the admin session secret. Configure a dedicated random secret.
function resetSecret(): string | null {
  return process.env.ADMIN_RESET_SECRET || null
}

function otpDigest(email: string, otp: string, secret: string): string {
  return createHash("sha256").update(`${email.toLowerCase()}:${otp}:${secret}`).digest("hex")
}

async function ensureResetTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.admin_password_reset_otps (
      id bigserial PRIMARY KEY,
      email text NOT NULL,
      otp_hash text NOT NULL,
      expires_at timestamptz NOT NULL,
      attempts integer NOT NULL DEFAULT 0,
      consumed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS admin_password_reset_otps_email_created_idx
      ON public.admin_password_reset_otps (email, created_at DESC);
  `)
}

export async function requestAdminPasswordOtp(emailInput: string) {
  const email = emailInput.trim().toLowerCase()
  const secret = resetSecret()
  const apiKey = process.env.RESEND_API_KEY
  const from = accountEmailSender()

  if (!secret || !apiKey || !from) {
    throw new Error("Password reset email is not configured. Set ADMIN_RESET_SECRET, RESEND_API_KEY, and a valid ADMIN_RESET_FROM, EMAIL_FROM, or RESEND_EMAIL_DOMAIN in Vercel.")
  }

  // Always return the same public result for unknown addresses.
  if (!isAllowedAdminEmail(email)) return
  await ensureResetTable()

  const otp = String(randomInt(0, 1_000_000)).padStart(6, "0")
  const otpHash = otpDigest(email, otp, secret)

  const client = await pool.connect()
  let requestId: string | number | undefined
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`admin-password-reset:${email}`])
    // Serialize requests so repeated clicks cannot invalidate a just-sent code
    // or bypass the per-account request limit with simultaneous requests.
    const recent = await client.query<{ created_at: Date | string }>(
      "SELECT created_at FROM public.admin_password_reset_otps WHERE email=$1 AND created_at>now()-interval '24 hours' ORDER BY created_at DESC,id DESC LIMIT 10", [email])
    if (recent.rows.length >= 10 || (recent.rows[0] && Date.now() - new Date(recent.rows[0].created_at).getTime() < 60000)) {
      await client.query('COMMIT')
      return
    }
    await client.query("UPDATE public.admin_password_reset_otps SET consumed_at = now() WHERE email = $1 AND consumed_at IS NULL", [email])
    const inserted = await client.query<{ id: string | number }>(
      "INSERT INTO public.admin_password_reset_otps (email, otp_hash, expires_at) VALUES ($1, $2, now() + ($3 || ' minutes')::interval) RETURNING id",
      [email, otpHash, String(OTP_TTL_MINUTES)])
    requestId = inserted.rows[0]?.id
    if (requestId === undefined) throw new Error('Password reset request could not be recorded.')
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally { client.release() }

  const result = await sendReactEmail({
    from,
    to: [email],
    subject: "Your AUAPW admin password reset code",
    react: createElement(PasswordResetEmail, {
      code: otp,
      expiresMinutes: OTP_TTL_MINUTES,
    }),
    idempotencyKey: `admin-password-reset/${requestId}`,
    logErrors: false,
  })

  if (!result.ok) {
    await pool.query(
      "UPDATE public.admin_password_reset_otps SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL",
      [requestId],
    )
    throw new Error("Unable to send the reset email. Check the email provider configuration.")
  }
}

export async function verifyAdminPasswordOtpAndReset(emailInput: string, otpInput: string, newPassword: string) {
  const email = emailInput.trim().toLowerCase()
  const otp = otpInput.trim()
  const secret = resetSecret()
  if (!secret) throw new Error("Password reset is not configured.")
  if (!isAllowedAdminEmail(email) || !/^\d{6}$/.test(otp)) return false

  await ensureResetTable()
  await ensurePasswordTables()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`admin-password-reset:${email}`])
    const result = await client.query<{ id: string | number; otp_hash: string; attempts: number }>(
      `SELECT id,otp_hash,attempts FROM public.admin_password_reset_otps
       WHERE email = $1 AND consumed_at IS NULL AND expires_at > now() AND attempts < $2
       ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE`, [email, MAX_ATTEMPTS])
    const row = result.rows[0]
    if (!row) { await client.query('COMMIT'); return false }

    await client.query('UPDATE public.admin_password_reset_otps SET attempts=attempts+1 WHERE id=$1', [row.id])
    const expectedBuffer = Buffer.from(String(row.otp_hash), 'hex')
    const actualBuffer = Buffer.from(otpDigest(email, otp, secret), 'hex')
    const valid = expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer)
    if (!valid) {
      if (Number(row.attempts) + 1 >= MAX_ATTEMPTS) await client.query('UPDATE public.admin_password_reset_otps SET consumed_at=now() WHERE id=$1', [row.id])
      await client.query('COMMIT')
      return false
    }
    await client.query('UPDATE public.admin_password_reset_otps SET consumed_at=now() WHERE id=$1', [row.id])
    // Consume the code and revoke old sessions in the same database commit.
    // A failed password write leaves the valid code available for another try.
    await saveAdminPassword(newPassword, client)
    await client.query('COMMIT')
    return true
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally { client.release() }
}
