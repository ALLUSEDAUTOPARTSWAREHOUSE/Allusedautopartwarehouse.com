// Shared by the CRM dialog (browser) and the JustCall sync (server), so it has no server-only imports.

/**
 * Digits with a country code, as JustCall expects for `contact_number`.
 * A 10-digit number is treated as a US/Canada number; other lengths must already carry a country code.
 */
export function justCallNumber(value: string | null | undefined): string | null {
  if (!value) return null
  const digits = value.replace(/\D/g, '')
  if (digits.length === 10) return `1${digits}`
  return digits.length >= 11 && digits.length <= 15 && !digits.startsWith('0') ? digits : null
}

/** Opens the signed-in agent's JustCall web dialer with the number filled in; nothing is dialled until the agent presses call. */
export function justCallDialerUrl(value: string | null | undefined): string | null {
  const number = justCallNumber(value)
  if (!number) return null
  return `https://app.justcall.io/dialer?${new URLSearchParams({ numbers: `+${number}` })}`
}
