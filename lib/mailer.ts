import "server-only"

import type { ReactElement } from "react"
import { render } from "react-email"
import { Resend } from "resend"

export type MailResult = {
  ok: boolean
  error?: string
  deliveryState?: 'accepted' | 'not_attempted' | 'rejected' | 'unknown'
  retryable?: boolean
  providerId?: string
}

export function emailFromAddress() {
  return (
    process.env.EMAIL_FROM ||
    (process.env.RESEND_EMAIL_DOMAIN
      ? `AUAPW Website <notifications@${process.env.RESEND_EMAIL_DOMAIN}>`
      : "AUAPW Website <onboarding@resend.dev>")
  )
}

export async function sendReactEmail(options: {
  to: string | string[]
  subject: string
  react: ReactElement
  replyTo?: string
  from?: string
  idempotencyKey?: string
  tags?: { name: string; value: string }[]
  /** Suppress provider/error text for emails containing credential setup links. */
  logErrors?: boolean
}): Promise<MailResult> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    if (options.logErrors !== false) console.error("[mailer] RESEND_API_KEY missing; email not sent")
    return { ok: false, error: "RESEND_API_KEY is not set in Vercel", deliveryState: 'not_attempted', retryable: true }
  }

  const to = Array.isArray(options.to) ? options.to : [options.to]
  let html: string, text: string
  try {
    html = await render(options.react)
    text = await render(options.react, { plainText: true })
  } catch {
    return { ok: false, error: 'Email template could not be rendered.', deliveryState: 'not_attempted', retryable: false }
  }
  try {
    const { data, error } = await new Resend(apiKey).emails.send(
      {
        from: options.from || emailFromAddress(),
        to,
        subject: options.subject,
        html,
        text,
        ...(options.replyTo ? { replyTo: options.replyTo } : {}),
        ...(options.tags ? { tags: options.tags } : {}),
      },
      options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : undefined,
    )
    if (error) {
      if (options.logErrors !== false) console.error("[mailer] Resend error:", error.message)
      // A timeout/server failure might occur after acceptance. Only an explicit
      // rate-limit rejection is automatically retryable by the shipment outbox.
      const rejected = typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 408 && error.statusCode !== 409
      return { ok: false, error: error.message, deliveryState: rejected ? 'rejected' : 'unknown', retryable: error.statusCode === 429 }
    }
    if (!data?.id) return { ok: false, error: 'Email provider acceptance could not be confirmed.', deliveryState: 'unknown', retryable: false }
    return { ok: true, deliveryState: 'accepted', providerId: data.id }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (options.logErrors !== false) console.error("[mailer] Email send failed:", message)
    return { ok: false, error: message, deliveryState: 'unknown', retryable: false }
  }
}
