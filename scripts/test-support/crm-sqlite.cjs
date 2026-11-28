const { createHash } = require('node:crypto')

// Execute the real production joins, scopes, grouping and mutations in SQLite.
// Only PostgreSQL-specific syntax/functions and row-lock syntax are adapted.
function installCrmSqliteFunctions(db, now = () => new Date().toISOString()) {
  db.function('test_now', now)
  db.function('to_char', (value, format) => {
    if (value === null) return null
    if (format !== 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') throw Error('Unsupported test timestamp format')
    return String(value).replace(/(?:\.(\d+))?Z$/, (_, fraction = '') => `.${fraction.padEnd(6, '0')}Z`)
  })
  db.function('crm_next_version', value => {
    const fresh = now(), current = String(value)
    const micros = text => BigInt(Date.parse(text)) * 1000n + BigInt((text.match(/\.(\d+)Z$/)?.[1] || '').padEnd(6, '0').slice(3))
    if (micros(fresh) > micros(current)) return fresh
    const next = micros(current) + 1n
    return new Date(Number(next / 1000n)).toISOString().replace(/\.\d+Z$/, `.${String(next % 1000000n).padStart(6, '0')}Z`)
  })
  db.function('md5', value => createHash('md5').update(String(value)).digest('hex'))
  db.function('regexp_replace', (value, pattern, replacement, flags) => String(value ?? '').replace(new RegExp(pattern, flags), replacement))
  db.function('jsonb_build_array', { varargs: true }, (...values) => JSON.stringify(values))
  db.aggregate('crm_email_signature', {
    start: '', step: (acc, value) => value ? `${acc}\u0001${value}` : acc,
    result: value => [...new Set(value.split('\u0001').filter(Boolean))].sort().join(','),
  })
}
function crmSqliteQuery(sql, args = [], today = '2026-11-28') {
  const values = []
  const translated = sql.replace(/public\./g, '')
    .replace(/ AT TIME ZONE 'UTC'/g, '')
    .replace(/GREATEST\(clock_timestamp\(\),updated_at\+INTERVAL '1 microsecond'\)/g, 'crm_next_version(updated_at)')
    .replace(/(RETURNING[\s\S]*)$/g, value => value.replace(/\bm\./g, ''))
    .replace(/\s+FOR (UPDATE|SHARE)(?: OF [\w,]+)?/g, '')
    .replace(/coalesce\(to_jsonb\(s\)->>'access_level','limited'\)/g, "coalesce(s.access_level,'limited')")
    .replace(/string_agg\(DISTINCT nullif\(match_email,''\),',' ORDER BY nullif\(match_email,''\)\)/g, 'crm_email_signature(match_email)')
    .replace(/([A-Za-z_]\w*(?:\.\w+)?|\$\d+)::text/g, 'CAST($1 AS TEXT)')
    .replace(/::(?:text|numeric|timestamptz|timestamp|int|jsonb|boolean)/g, '')
    .replace(/bool_or\(/g, 'max(').replace(/NOW\(\)/gi, 'test_now()')
    .replace(/CURRENT_DATE/g, `'${today}'`)
    .replace(/ILIKE (\$\d+)/g, 'LIKE $1 ESCAPE char(92)')
    .replace(/\$(\d+)/g, (_, n) => { const value = args[Number(n) - 1] ?? null; values.push(typeof value === 'boolean' ? Number(value) : value); return '?' })
  return { sql: translated, values }
}
function prepareCrmSqliteQuery(db, sql, args = []) {
  const statement = crmSqliteQuery(sql, args), boundary = statement.sql.indexOf(', source_contacts AS (')
  if (boundary !== -1) {
    // SQLite recursively expands this reused graph beyond its view-depth limit
    // before applying CTE materialization hints. Run the exact production identity
    // SQL once into a transaction-local fixture table, then execute the unchanged
    // contact/alias/ownership/task SQL against those real result rows. No matching,
    // classification, mutation, or authorization decision is stubbed here.
    const identity = statement.sql.slice(0, boundary)
    db.exec('DROP TABLE IF EXISTS temp.crm_identity_fixture')
    db.exec(`CREATE TEMP TABLE crm_identity_fixture AS ${identity} SELECT * FROM crm_identity_records`)
    statement.sql = `WITH crm_identity_records AS (SELECT * FROM temp.crm_identity_fixture)${statement.sql.slice(boundary)}`
  }
  return statement
}
module.exports = { installCrmSqliteFunctions, crmSqliteQuery, prepareCrmSqliteQuery }
