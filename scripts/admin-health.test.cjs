const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const ts = require('typescript')

function load(database, file = 'lib/admin-health.ts') {
  const module = { exports: {} }
  const output = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'module', 'exports', output)(name => name === 'server-only' ? {} : name === '@/lib/db' ? { pool: database } : name === '@/lib/email-sender' ? load(database, 'lib/email-sender.ts') : require(name), module, module.exports)
  return module.exports
}
function environment(values, run) {
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]))
  for (const [key, value] of Object.entries(values)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  try { return run() } finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value } }
}
const health = load({})
const find = name => health.checkEnvironment().find(item => item.name === name)

test('AI readiness recognizes API key or OIDC configuration while never claiming provider verification', () => {
  for (const [apiKey, oidc, expected] of [[undefined, undefined, false], ['test-api-key', undefined, true], [undefined, 'test-oidc-token', true], ['test-api-key', 'test-oidc-token', true]]) {
    environment({ AI_GATEWAY_API_KEY: apiKey, VERCEL_OIDC_TOKEN: oidc }, () => {
      const item = find('AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN')
      assert.equal(item.set, expected); assert.match(item.purpose, /does not verify/)
      assert.doesNotMatch(JSON.stringify(health.checkEnvironment()), /test-api-key|test-oidc-token/)
    })
  }
})

test('owner bootstrap and cron requirements describe their actual runtime prerequisites', () => {
  environment({ ADMIN_PASSWORD: undefined, CRON_SECRET: undefined }, () => {
    const password = find('ADMIN_PASSWORD'), cron = find('CRON_SECRET')
    assert.equal(password.required, false); assert.match(password.purpose, /saved database password takes precedence/); assert.match(password.purpose, /does not verify sign-in/)
    assert.equal(cron.required, false); assert.match(cron.purpose, /Required when scheduled jobs or automation are enabled/); assert.match(cron.purpose, /reject requests/)
  })
})

test('health reveals account-email and upload prerequisites without treating whitespace or a test sender as ready', () => {
  environment({ ADMIN_RESET_SECRET: ' ', BLOB_READ_WRITE_TOKEN: ' ', ADMIN_RESET_FROM: undefined, EMAIL_FROM: 'onboarding@resend.dev', RESEND_EMAIL_DOMAIN: undefined }, () => {
    assert.equal(find('ADMIN_RESET_SECRET').set, false)
    assert.equal(find('BLOB_READ_WRITE_TOKEN').set, false)
    assert.equal(find('ADMIN_RESET_FROM, EMAIL_FROM or RESEND_EMAIL_DOMAIN').set, false)
  })
  environment({ ADMIN_RESET_SECRET: 'not-a-real-secret', BLOB_READ_WRITE_TOKEN: 'not-a-real-token', ADMIN_RESET_FROM: undefined, EMAIL_FROM: 'accounts@example.test' }, () => {
    assert.equal(find('ADMIN_RESET_SECRET').set, true)
    assert.equal(find('BLOB_READ_WRITE_TOKEN').set, true)
    assert.equal(find('ADMIN_RESET_FROM, EMAIL_FROM or RESEND_EMAIL_DOMAIN').set, true)
    assert.doesNotMatch(JSON.stringify(health.checkEnvironment()), /not-a-real|accounts@example/)
  })
})

test('invitation readiness validates the selected HTTPS URL and never treats an unsafe first-choice URL as configured', () => {
  for (const [primary, fallback, expected] of [
    [undefined, undefined, false], ['not a URL', undefined, false], ['http://portal.example.test', undefined, false],
    ['https://user:secret@portal.example.test', undefined, false], ['https://portal.example.test/path', undefined, true],
    [undefined, 'https://portal.example.test', true], ['http://invalid.example.test', 'https://portal.example.test', false],
  ]) environment({ AUAPW_PUBLIC_URL: primary, BETTER_AUTH_URL: fallback }, () => {
    const item = find('AUAPW_PUBLIC_URL or BETTER_AUTH_URL');assert.equal(item.set,expected);assert.match(item.purpose,/reachability are not verified/)
    assert.doesNotMatch(JSON.stringify(item), /user:secret/)
  })
})

test('metadata health detects missing command, activity, credential and provisioning storage without reading secret rows', async () => {
  const db = new DatabaseSync(':memory:'), calls = []
  db.exec(`CREATE TABLE staff_credentials(staff_id TEXT,password_hash TEXT,session_version INTEGER,updated_at TEXT);
    INSERT INTO staff_credentials VALUES('test-user','DO_NOT_READ_PASSWORD_HASH',1,'2026-11-28');
    CREATE TABLE admin_security_settings(id INTEGER,password_hash TEXT,session_version INTEGER,updated_at TEXT);
    INSERT INTO admin_security_settings VALUES(1,'DO_NOT_READ_OWNER_HASH',1,'2026-11-28');`)
  const module = load({ query: async sql => { calls.push(sql); return { rows: db.prepare(sql.replace(/public\./g, '').replace(/::int/g, '')).all() } } })
  const results = await module.checkDatabase()
  for (const table of ['admin_commands', 'admin_command_events', 'record_activity', 'staff_provisioning_requests']) {
    const item = results.find(result => result.table === table)
    assert.ok(item);assert.equal(item.ok,false);assert.equal(item.rows,null)
  }
  for (const table of ['staff_credentials', 'admin_security_settings']) {
    const item = results.find(result => result.table === table);assert.equal(item.ok,true);assert.equal(item.rows,1)
    assert.ok(calls.filter(sql => sql.includes(`public.${table}`)).every(sql => /LIMIT 0$|SELECT count\(\*\)::int AS n/.test(sql)))
  }
  assert.doesNotMatch(JSON.stringify(results),/DO_NOT_READ/)
  assert.match(calls.find(sql=>sql.includes('FROM public.orders LIMIT 0')),/checkout_details/)
  assert.ok(calls.every(sql=>sql.startsWith('SELECT ')));db.close()
})

test('a missing credential column is unavailable rather than a successful readable-table check', async () => {
  const db = new DatabaseSync(':memory:');db.exec('CREATE TABLE staff_credentials(staff_id TEXT,password_hash TEXT,updated_at TEXT)')
  const module = load({query:async sql=>({rows:db.prepare(sql.replace(/public\./g,'').replace(/::int/g,'')).all()})})
  const item=(await module.checkDatabase()).find(row=>row.table==='staff_credentials')
  assert.equal(item.ok,false);assert.match(item.error,/session_version/);db.close()
})
