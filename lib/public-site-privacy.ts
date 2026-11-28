/** Private portal pages must not mount public telemetry or customer widgets. */
export function isPrivatePortalPath(path: string | null | undefined) {
  if (!path) return true
  let pathname: string
  try { pathname = decodeURIComponent(new URL(path, 'https://local.invalid').pathname).toLowerCase() } catch { return true }
  return pathname === '/admin' || pathname.startsWith('/admin/') || pathname === '/staff' || pathname.startsWith('/staff/')
}
export function filterPublicTelemetry<T extends { url: string }>(event: T): T | null {
  return isPrivatePortalPath(event.url) ? null : event
}
