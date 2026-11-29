/** Read and erase setup secrets from the browser address. Tokens are kept only
 * in the current page's memory, never storage, analytics or a server URL. */
export function readStaffInvitationLink(href: string) {
  const url = new URL(href)
  const fragment = new URLSearchParams(url.hash.slice(1))
  const token = fragment.get('token') || url.searchParams.get('token') || ''
  const staffId = fragment.get('staff') || url.searchParams.get('staff') || ''
  return { token, staffId, cleanUrl: `${url.origin}${url.pathname}` }
}
