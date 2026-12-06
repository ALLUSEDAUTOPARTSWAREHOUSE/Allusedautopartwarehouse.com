export function isTrustedRequestOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return true

  const requestOrigin = new URL(request.url).origin
  const trusted = new Set(
    [
      requestOrigin,
      'https://allusedautopartswarehouse.com',
      'https://www.allusedautopartswarehouse.com',
      'https://auapw.com',
      'https://www.auapw.com',
      process.env.AUAPW_PUBLIC_URL,
      process.env.BETTER_AUTH_URL,
      process.env.V0_RUNTIME_URL,
      process.env.V0_DEV_APP_URL,
      process.env.V0_BUILD_URL,
      process.env.V0_SANDBOX_URL,
      process.env.URL,
      process.env.DEPLOY_PRIME_URL,
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
      process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : undefined,
    ]
      .filter((value): value is string => Boolean(value))
      .map((value) => value.replace(/\/$/, '')),
  )

  return trusted.has(origin.replace(/\/$/, ''))
}

/**
 * Strict browser Origin verification. NextRequest rewrites loopback URLs to
 * localhost; recover only a valid original loopback Host, without trusting
 * forwarded headers or widening the origin accepted for a public domain.
 */
export function isSameOriginRequest(request: Pick<Request, 'url' | 'headers'>): boolean {
  try {
    const url = new URL(request.url)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    let expected = url.origin
    const host = request.headers.get('host')
    if (url.hostname === 'localhost' && host !== null) {
      if (!/^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d{1,5})?$/i.test(host)) return false
      const original = new URL(`${url.protocol}//${host}`)
      if (!/^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(original.hostname) || original.port !== url.port) return false
      // Original Host wins even when Origin equals Next's normalized URL.
      expected = original.origin
    }
    return request.headers.get('origin') === expected
  } catch { return false }
}
