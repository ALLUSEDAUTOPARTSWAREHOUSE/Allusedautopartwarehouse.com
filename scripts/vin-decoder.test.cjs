const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

function load(path, dependencies = {}) {
  const module = { exports: {} }
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } })
  new Function('require', 'module', 'exports', outputText)(name => {
    if (name === 'server-only') return {}
    if (name in dependencies) return dependencies[name]
    throw new Error(`Unexpected dependency: ${name}`)
  }, module, module.exports)
  return module.exports
}
const VIN = '1TEST123456789012'
const policy = load('lib/vin-policy.ts')
const origin = load('lib/request-origin.ts')
const decoder = load('lib/vin-decoder.ts', { '@/lib/vin-policy': policy })
const row = changes => ({ VIN, ErrorCode: '0', ModelYear: '2014', Make: 'TEST MAKE', Model: 'Test Model', Trim: 'Base', EngineModel: 'ABC', DisplacementL: '2.5', EngineCylinders: '4', EngineConfiguration: 'In-Line', TransmissionStyle: 'Automatic', BodyClass: 'Sedan/Saloon', DriveType: 'FWD/Front-Wheel Drive', ...changes })
const response = changes => Response.json({ Count: 1, Results: [row(changes)] })
function fixture(fetcher = async () => response(), options = {}) {
  const calls = []
  const service = decoder.createVinDecoder({ now: () => new Date('2026-11-28T14:00:00Z'), ...options, fetcher: async (...args) => { calls.push(args); return fetcher(...args) } })
  const route = load('app/api/vin-decode/route.ts', { '@/lib/vin-decoder': { ...decoder, decodeVin: service }, '@/lib/request-origin': origin })
  return { service, route, calls }
}
const request = (body = { vin: VIN }, headers = {}) => new Request('https://portal.example.test/api/vin-decode', { method: 'POST', headers: { origin: 'https://portal.example.test', 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })

test('VIN syntax is normalized and invalid or arbitrary destinations never contact the provider', async () => {
  const f = fixture()
  for (const vin of [null, {}, 123, '', 'A'.repeat(16), 'A'.repeat(18), 'I'.repeat(17), 'O'.repeat(17), 'Q'.repeat(17), '1234567890/../../x', 'https://host.test', '  '.repeat(21)]) {
    await assert.rejects(f.service(vin), error => error.status === 400 && error.code === 'INVALID_VIN')
  }
  assert.equal(f.calls.length, 0)
  assert.equal((await f.service(` ${VIN.toLowerCase()} `)).vin, VIN)
})

test('official flat-format fields map exactly through a single fixed-host bounded request', async () => {
  const f = fixture(), result = await f.service(VIN)
  assert.equal(result.decoded, true); assert.equal(result.partial, false)
  assert.deepEqual(result.vehicle, {
    year: 2014, make: 'TEST MAKE', model: 'Test Model', trim: 'Base', engine: 'ABC · 2.5 L · 4 cylinders · In-Line',
    transmission: 'Automatic', body_type: 'Sedan/Saloon', drive_type: 'FWD/Front-Wheel Drive', source: 'NHTSA vPIC', checkedAt: '2026-11-28T14:00:00.000Z', partial: false,
    notice: 'NHTSA manufacturer-reported vehicle data. Missing values are unknown. Confirm the exact component code and vehicle configuration with your supplier or installer; VIN decoding does not confirm part compatibility.',
  })
  assert.equal(f.calls.length, 1)
  const [url, config] = f.calls[0]
  assert.equal(url, `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${VIN}?format=json`)
  assert.equal(config.redirect, 'error'); assert.equal(config.cache, 'no-store'); assert.equal(config.method, 'GET')
  assert.deepEqual(config.headers, { accept: 'application/json' }); assert.ok(config.signal instanceof AbortSignal)
})

test('missing optional specifications remain null and explicitly partial, never default invented values', async () => {
  const f = fixture(async () => response({ Trim: '', EngineModel: '', DisplacementL: '', EngineCylinders: '', EngineConfiguration: '', TransmissionStyle: 'Not Applicable', BodyClass: null, DriveType: undefined }))
  const result = await f.service(VIN)
  assert.equal(result.partial, true); assert.equal(result.vehicle.partial, true)
  for (const field of ['trim', 'engine', 'transmission', 'body_type', 'drive_type']) assert.equal(result.vehicle[field], null)
  assert.equal(result.vehicle.model, 'Test Model'); assert.match(result.vehicle.notice, /Missing values are unknown/)
})

test('provider error codes and incomplete identity are partial errors without a fabricated vehicle', async () => {
  for (const changes of [{ ErrorCode: '1' }, { ErrorCode: '0, 6, 7' }, { Make: '' }, { Model: '' }, { ModelYear: '1900' }, { ModelYear: '2099' }]) {
    const f = fixture(async () => response(changes)), result = await f.route.POST(request())
    assert.equal(result.status, 422)
    const body = await result.json()
    assert.equal(body.code, 'VIN_PARTIAL'); assert.equal(body.partial, true); assert.equal(body.decoded, false); assert.equal(body.vehicle, undefined)
    assert.equal(f.calls.length, 1)
  }
})

test('mismatched VIN, malformed fields and ambiguous provider results fail closed', async () => {
  for (const body of [
    { Results: [row({ VIN: '2TEST123456789012' })] },
    { Results: [] }, { Results: [row(), row()] }, { Results: 'private-error-data' },
    { Results: [row({ ErrorCode: '' })] }, { Results: [row({ ErrorCode: 'ok' })] },
    { Results: [row({ Make: { text: 'forged' } })] }, { Results: [row({ Model: 'x'.repeat(121) })] },
    { Results: [row({ EngineCylinders: 'four' })] }, { Results: [row({ DisplacementL: '-2.5' })] },
  ]) {
    const f = fixture(async () => Response.json(body))
    await assert.rejects(f.service(VIN), error => error.status === 502 && error.code === 'VIN_PROVIDER_INVALID')
    assert.equal(f.calls.length, 1)
  }
})

test('provider failures return unavailable without raw secrets, retry or random fallback', async () => {
  for (const fetcher of [
    async () => new Response('private-provider-body-token', { status: 429 }),
    async () => new Response('private-provider-body-token', { status: 500 }),
    async () => { throw new Error('secret-provider-key https://internal.test') },
  ]) {
    const f = fixture(fetcher), result = await f.route.POST(request()), body = await result.json()
    assert.equal(result.status, 503); assert.equal(body.decoded, false); assert.equal(body.vehicle, undefined)
    assert.doesNotMatch(JSON.stringify(body), /secret|private-provider|internal\.test|TEST MAKE/)
    assert.equal(f.calls.length, 1)
  }
})

test('malformed, non-JSON and oversized upstream bodies are refused including chunked bodies', async () => {
  for (const fetcher of [
    async () => new Response('<html>private failure</html>', { headers: { 'content-type': 'text/html' } }),
    async () => new Response('{bad', { headers: { 'content-type': 'application/json' } }),
    async () => new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': '65537' } }),
    async () => new Response(JSON.stringify({ Results: [row()], padding: 'x'.repeat(65537) }), { headers: { 'content-type': 'application/json' } }),
  ]) {
    const f = fixture(fetcher)
    await assert.rejects(f.service(VIN), error => error.status === 502)
    assert.equal(f.calls.length, 1)
  }
})

test('provider fetch has an enforced timeout and cancellation stops the current lookup', async () => {
  const waiting = async (_url, { signal }) => new Promise((_resolve, reject) => {
    if (signal.aborted) reject(new Error('cancelled'))
    else signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true })
  })
  const f = fixture(waiting, { timeoutMs: 5 })
  await assert.rejects(f.service(VIN), error => error.status === 503 && error.code === 'VIN_LOOKUP_INTERRUPTED')
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0][1].signal.aborted, true)
  const other = fixture(waiting), controller = new AbortController(), pending = other.service(VIN, controller.signal)
  controller.abort()
  await assert.rejects(pending, error => error.code === 'VIN_LOOKUP_INTERRUPTED')
  assert.equal(other.calls.length, 1)
})

test('public HTTP lookup requires a bounded same-origin JSON envelope before any provider call', async () => {
  const f = fixture()
  const cases = [
    [request({ vin: VIN }, { origin: 'https://untrusted.test' }), 403],
    [request({ vin: VIN }, { 'content-type': 'text/plain' }), 415],
    [request('{malformed'), 400], [request({ vin: VIN, url: 'https://internal.test' }), 400],
    [request({ vin: VIN, modelYear: 1999 }), 400], [request([]), 400],
    [request(' '.repeat(1025)), 413], [request({ vin: VIN }, { 'content-length': '1025' }), 413],
  ]
  for (const [input, status] of cases) {
    const result = await f.route.POST(input)
    assert.equal(result.status, status); assert.match(result.headers.get('cache-control'), /private, no-store/)
  }
  assert.equal(f.calls.length, 0)
})

test('successful HTTP lookup preserves the form contract and disables shared caching', async () => {
  const f = fixture(), result = await f.route.POST(request()), body = await result.json()
  assert.equal(result.status, 200); assert.equal(body.decoded, true); assert.equal(body.vin, VIN)
  assert.equal(body.vehicle.make, 'TEST MAKE'); assert.equal(body.vehicle.source, 'NHTSA vPIC')
  assert.equal(result.headers.get('cache-control'), 'private, no-store')
  assert.equal(result.headers.get('x-content-type-options'), 'nosniff')
})

test('actual NextRequest loopback normalization preserves the exact browser origin, scheme and port', async () => {
  const { NextRequest } = require('next/server')
  const f = fixture()
  const input = (host, originValue, extra = {}) => new NextRequest('http://127.0.0.1:3100/api/vin-decode', { method: 'POST', headers: { host, origin: originValue, 'content-type': 'application/json', ...extra }, body: '{}' })
  const valid = input('127.0.0.1:3100', 'http://127.0.0.1:3100')
  assert.equal(valid.url, 'http://localhost:3100/api/vin-decode', 'installed Next normalizes loopback in request.url')
  assert.equal(origin.isSameOriginRequest(valid), true)
  assert.equal((await f.route.POST(valid)).status, 400, 'the valid local request reaches payload validation, not the provider')
  for (const candidate of [
    input('127.0.0.1:3100', 'http://localhost:3100'),
    input('127.0.0.1:3100', 'https://127.0.0.1:3100'),
    input('127.0.0.1:3100', 'http://127.0.0.1:3101'),
    input('127.0.0.1:3101', 'http://127.0.0.1:3101'),
    input('evil.test:3100', 'http://evil.test:3100'),
    input('127.0.0.1:3100@evil.test', 'http://evil.test'),
    input('127.0.0.1:3100/path', 'http://127.0.0.1:3100'),
    input('127.0.0.1:3100', 'http://evil.test', { 'x-forwarded-host': 'evil.test', 'x-forwarded-proto': 'http' }),
  ]) { assert.equal(origin.isSameOriginRequest(candidate), false); assert.equal((await f.route.POST(candidate)).status, 403) }
  for (const host of ['localhost:3100', '[::1]:3100', '127.0.0.2:3100']) assert.equal(origin.isSameOriginRequest(input(host, `http://${host}`)), true)
  for (const header of ['null', '', 'https://untrusted.test']) assert.equal(origin.isSameOriginRequest(input('127.0.0.1:3100', header)), false)
  const publicRequest = new NextRequest('https://portal.example.test/api/vin-decode', { headers: { host: 'internal.test', origin: 'https://portal.example.test', 'x-forwarded-host': 'untrusted.test' } })
  assert.equal(origin.isSameOriginRequest(publicRequest), true, 'normal public-domain matching remains based on the request URL')
  publicRequest.headers.set('origin', 'https://untrusted.test')
  assert.equal(origin.isSameOriginRequest(publicRequest), false)
  assert.equal(f.calls.length, 0)
})

test('vehicle result UI visibly distinguishes unknown data and candidate searches from confirmed fitment', () => {
  const jsx = (type, props) => ({ type, props })
  const { VehicleDetails } = load('components/vin/vehicle-details.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx }, '@/components/ui/button': { Button: 'button' }, '@/components/ui/card': { Card: 'card' }, 'next/link': { default: 'link' },
    '@/lib/data': { CAR_MAKES: ['Test Make'] }, '@/lib/parts-search-routing': { getPartsSearchUrl: ({ make, model, year }) => `/brands/test-make?model=${model}&q=${year}&make=${make}` },
  })
  const tree = VehicleDetails({ vehicle: { year: 2014, make: 'TEST MAKE', model: 'Test Model', trim: null, engine: null, transmission: null, body_type: null, drive_type: null, source: 'NHTSA vPIC', checkedAt: '2026-11-28T14:00:00Z', partial: true, notice: 'VIN decoding does not confirm part compatibility.' } })
  const rendered = JSON.stringify(tree)
  assert.match(rendered, /NHTSA vPIC/); assert.match(rendered, /Partial specifications/); assert.match(rendered, /Not provided by NHTSA/)
  assert.match(rendered, /Browse candidate parts/); assert.match(rendered, /Ask a parts specialist/)
  assert.doesNotMatch(rendered, /Find Compatible Parts|Save Vehicle/)
})
