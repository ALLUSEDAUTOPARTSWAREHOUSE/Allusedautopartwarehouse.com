import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { closeSync, mkdirSync, openSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { request as httpRequest } from 'node:http'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

// Run after the local production build. The server and its probes intentionally
// share one process environment/network namespace and shut down together.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const output = process.env.AUAPW_SMOKE_OUTPUT_DIR || resolve(root, '.eve', 'smoke')
const port = Number(process.env.AUAPW_SMOKE_PORT || 3100)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Choose a valid AUAPW_SMOKE_PORT.')
if (process.env.VERCEL || process.env.EVE_DEV === '1') throw new Error('Run this check against a local production build outside a Vercel or Eve development environment.')
mkdirSync(output, { recursive: true })
const log = openSync(resolve(output, 'runtime-smoke-server.log'), 'w')
const origin = `http://127.0.0.1:${port}`
const hasDatabase = Boolean(process.env.DATABASE_URL?.trim())
const serverEnvironment = { ...process.env, NODE_ENV: 'production' }
const injectedTestFixtures = []
if (!(process.env.BETTER_AUTH_SECRET ?? process.env.ADMIN_SESSION_SECRET)?.trim()) {
  serverEnvironment.BETTER_AUTH_SECRET = randomBytes(32).toString('hex')
  injectedTestFixtures.push({ variable: 'BETTER_AUTH_SECRET', purpose: 'Fresh random session secret for local page initialization; value never printed or persisted.' })
}
const configuredAuthUrl = process.env.AUAPW_PUBLIC_URL ?? process.env.BETTER_AUTH_URL ?? process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL ?? process.env.URL ?? process.env.DEPLOY_PRIME_URL
if (!configuredAuthUrl?.trim()) {
  serverEnvironment.AUAPW_PUBLIC_URL = origin
  serverEnvironment.BETTER_AUTH_URL = origin
  injectedTestFixtures.push({ variable: 'AUAPW_PUBLIC_URL', purpose: 'Loopback origin for this local server only.', value: origin })
  injectedTestFixtures.push({ variable: 'BETTER_AUTH_URL', purpose: 'Loopback origin for this local server only.', value: origin })
}
const server = spawn(process.execPath, [resolve(root, 'node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
  cwd: root, env: serverEnvironment, stdio: ['ignore', log, log], detached: process.platform !== 'win32',
})
const stopped = once(server, 'exit')
const report = { checkedAt: new Date().toISOString(), origin, mode: 'production', modelRequests: false, requestCredentials: 'none', serverEnvironment: 'Inherited environment with NODE_ENV=production plus the explicitly listed child-process-only fixtures when local auth configuration is missing. Probes send no cookies or Authorization header.', injectedTestFixtures, liveSignInOrAccountsVerified: false, results: [], passed: false, serverStopped: false }
async function requestProbe(url, options, host) {
  if (!host) return fetch(url, options)
  // Node's fetch drops a caller-supplied Host header. Use the native local HTTP
  // client for the hostname routing probe so it tests the requested hostname.
  return new Promise((resolve, reject) => {
    const request = httpRequest(url, { method: options.method, headers: options.headers, signal: options.signal }, response => {
      const chunks = []
      response.on('data', chunk => chunks.push(chunk))
      response.on('error', reject)
      response.on('end', () => {
        const headers = new Headers()
        for (const [name, value] of Object.entries(response.headers)) {
          for (const entry of Array.isArray(value) ? value : value === undefined ? [] : [value]) headers.append(name, entry)
        }
        resolve(new Response(Buffer.concat(chunks), { status: response.statusCode, headers }))
      })
    })
    request.on('error', reject)
    request.end(options.body)
  })
}
async function probe({ path, method = 'GET', expected, location, host, noindex = /^\/(?:admin|staff)(?:\/|$)/.test(path), canonical, includes = [], excludes = [] }) {
  try {
    const response = await requestProbe(origin + path, { method, redirect: 'manual', headers: { origin, ...(host ? { host } : {}), ...(method === 'POST' ? { 'content-type': 'application/json' } : {}) }, ...(method === 'POST' ? { body: '{}' } : {}), signal: AbortSignal.timeout(10000) }, host)
    const actualLocation = response.headers.get('location')
    const robots = response.headers.get('x-robots-tag') || ''
    const body = await response.text()
    const canonicalTag = body.match(/<link\b[^>]*rel="canonical"[^>]*>/)?.[0]
    const checks = {
      ...(noindex ? { privateNoindex: robots === 'noindex, nofollow, noarchive' } : {}),
      ...(canonical ? { canonical: canonicalTag?.match(/href="([^"]+)"/)?.[1] === canonical, publicIndexable: !robots.includes('noindex') } : {}),
      ...(includes.length ? { expectedContent: includes.every(value => body.includes(value)) } : {}),
      ...(excludes.length ? { excludedContent: excludes.every(value => !body.includes(value)) } : {}),
    }
    return { path, method, ...(host ? { host } : {}), status: response.status, expected, ...(actualLocation ? { location: actualLocation } : {}), ...(Object.keys(checks).length ? { checks } : {}), passed: response.status === expected && (!location || actualLocation === location) && Object.values(checks).every(Boolean) }
  } catch (error) { return { path, method, error: error.name, passed: false } }
}
try {
  let ready = false
  for (let attempt = 0; attempt < 60 && server.exitCode === null; attempt++) {
    try {
      const response = await fetch(`${origin}/eve/v1/health`, { signal: AbortSignal.timeout(1000) })
      await response.arrayBuffer()
      if (response.status === 200) { ready = true; break }
    } catch { /* Wait briefly for both production processes. */ }
    await delay(250)
  }
  if (!ready) throw new Error('The Next.js and Eve production servers did not become ready. Inspect the runtime smoke server log.')
  report.results = await Promise.all([
    { path: '/robots.txt', expected: 200, includes: ['Allow: /api/product-image/', 'Sitemap: https://www.allusedautopartswarehouse.com/sitemap.xml'], excludes: ['Disallow: /admin', 'Disallow: /staff', 'Disallow: /account'] },
    { path: '/sitemap.xml', expected: 200, includes: ['https://www.allusedautopartswarehouse.com/parts-guides'], excludes: ['/admin', '/staff', '/account', '/brands/acura/'] },
    { path: '/sitemaps/not-a-brand', expected: 404 },
    { path: '/sitemaps/acura?page=0', expected: 400 },
    { path: '/api/chat/parts', expected: hasDatabase ? 200 : 503, includes: [hasDatabase ? '"source":"published_catalog"' : '"code":"CATALOG_UNAVAILABLE"'], excludes: hasDatabase ? [] : ['"hits"', '"popular"'] },
    { path: '/about', expected: 200, canonical: 'https://www.allusedautopartswarehouse.com/about' },
    { path: '/used-engines', expected: 200, canonical: 'https://www.allusedautopartswarehouse.com/used-engines' },
    { path: '/account/login', expected: 200, noindex: true },
    { path: '/sign-in', expected: 200, noindex: true },
    { path: '/sign-up', expected: 200, noindex: true },
    { path: '/invoice/anonymous-smoke', expected: 404, noindex: true },
    // Next's config redirects do not retain custom response headers. Verify the
    // destination and verify hostname-wide noindex on an actual HTML response.
    { path: '/', host: 'admin.allusedautopartswarehouse.com', expected: 307, location: '/admin' },
    { path: '/about', host: 'admin.allusedautopartswarehouse.com', expected: 200, noindex: true },
    { path: '/admin/login', expected: 200 },
    { path: '/staff/login', expected: 307, location: '/admin/login' },
    { path: '/admin/dashboard', expected: 307, location: '/admin/login' },
    { path: '/admin/activity', expected: 307, location: '/admin/login' },
    { path: '/admin/team', expected: 307, location: '/admin/login' },
    { path: '/admin/crm', expected: 307, location: '/admin/login' },
    { path: '/admin/analytics', expected: 307, location: '/admin/login' },
    { path: '/admin/crm-sync', expected: 307, location: '/admin/login' },
    { path: '/admin/content-studio', expected: 307, location: '/admin/login' },
    { path: '/admin/order-operations', expected: 307, location: '/admin/login' },
    { path: '/admin/order-operations/anonymous-smoke', expected: 307, location: '/admin/login' },
    { path: '/admin/communications', expected: 307, location: '/admin/login' },
    { path: '/admin/marketing', expected: 307, location: '/admin/login' },
    { path: '/admin/fulfillment', expected: 307, location: '/admin/login' },
    { path: '/admin/work-routing', expected: 307, location: '/admin/login' },
    { path: '/admin/knowledge', expected: 307, location: '/admin/login' },
    { path: '/admin/products/acura/anonymous-smoke', expected: 307, location: '/admin/login' },
    { path: '/staff/sales', expected: 307, location: '/staff/login' },
    { path: '/staff/support', expected: 307, location: '/staff/login' },
    { path: '/staff/developer', expected: 307, location: '/staff/login' },
    { path: '/staff/knowledge', expected: 307, location: '/staff/login' },
    { path: '/staff/operations', expected: 307, location: '/staff/login' },
    { path: '/staff/operations/anonymous-smoke', expected: 307, location: '/staff/login' },
    { path: '/staff/catalog', expected: 307, location: '/staff/login' },
    { path: '/staff/catalog/acura/anonymous-smoke', expected: 307, location: '/staff/login' },
    { path: '/api/admin/commands/12345678-1234-4234-9234-123456789012', expected: 401 },
    { path: '/api/admin/workspace-summary', expected: 401 },
    { path: '/api/admin/operations', expected: 401 },
    { path: '/api/admin/staff', expected: 401 },
    { path: '/api/admin/staff/provision', method: 'POST', expected: 401 },
    { path: '/api/admin/staff/provision/12345678-1234-4234-9234-123456789012', expected: 401 },
    { path: '/api/admin/staff/anonymous-smoke/invite', expected: 401 },
    { path: '/api/order-operations', expected: 401 },
    { path: '/api/order-operations?orderId=anonymous-smoke', expected: 401 },
    { path: '/api/admin/order-operations-routing', expected: 401 },
    { path: '/api/admin/crm', expected: 401 },
    { path: '/api/admin/analytics', expected: 401 },
    { path: '/api/admin/crm/sync', expected: 401 },
    { path: '/api/admin/crm/sync', method: 'POST', expected: 401 },
    { path: '/api/admin/content-studio', expected: 401 },
    { path: '/api/admin/content-studio', method: 'POST', expected: 401 },
    { path: '/api/admin/communications', expected: 401 },
    { path: '/api/admin/marketing', expected: 401 },
    { path: '/api/admin/fulfillment', expected: 401 },
    { path: '/api/admin/product-editor?kind=catalog&brand=acura&slug=anonymous-smoke', expected: 401 },
    { path: '/api/admin/work-routing', expected: 401 },
    { path: '/api/admin/knowledge', expected: 401 },
    { path: '/api/knowledge', expected: 401 },
    { path: '/api/portal/catalog', expected: 401 },
    { path: '/api/staff/presence', expected: 401 },
    { path: '/api/staff/chats', expected: 401 },
    { path: '/api/fulfillment?orderId=anonymous-smoke', expected: 401 },
    { path: '/api/cron/fulfillment', expected: 401 },
    { path: '/api/cron/work-routing', expected: 401 },
    { path: '/api/cron/order-operations-routing', expected: 401 },
    { path: '/api/cron/marketing', expected: 401 },
    { path: '/api/cron/crm-sync', expected: 401 },
    { path: '/parts-guides/not-a-published-run', expected: 404 },
    { path: '/api/record-activity', expected: 401 },
    { path: '/api/admin/assistant', method: 'POST', expected: 401 },
    { path: '/api/staff/assistant', method: 'POST', expected: 401 },
    { path: '/api/checkout', method: 'POST', expected: 410 },
    { path: '/api/vin-decode', method: 'POST', expected: 400 },
    { path: '/eve/v1/health', expected: 200 },
    { path: '/eve/v1/info', expected: 401 },
  ].map(probe))
  // Verify the same policy on a bodyless session request only after inspection
  // has rejected anonymous access. No message or model invocation is submitted.
  if (report.results.find(result => result.path === '/eve/v1/info')?.passed) {
    report.results.push(await probe({ path: '/eve/v1/session', method: 'POST', expected: 401 }))
  }
  report.passed = report.results.length === 79 && report.results.every(result => result.passed)
} catch (error) {
  report.error = error.message
} finally {
  if (server.exitCode === null && server.signalCode === null) {
    try { process.platform === 'win32' ? server.kill('SIGTERM') : process.kill(-server.pid, 'SIGTERM') } catch { /* Already exited. */ }
    await Promise.race([stopped, delay(3000)])
    if (server.exitCode === null && server.signalCode === null) {
      try { process.platform === 'win32' ? server.kill('SIGKILL') : process.kill(-server.pid, 'SIGKILL') } catch { /* Already exited. */ }
      await Promise.race([stopped, delay(1000)])
    }
  }
  report.serverStopped = server.exitCode !== null || server.signalCode !== null
  closeSync(log)
  writeFileSync(resolve(output, 'production-runtime-smoke.json'), JSON.stringify(report, null, 2) + '\n')
}
console.log(JSON.stringify(report, null, 2))
process.exitCode = report.passed && report.serverStopped ? 0 : 1
