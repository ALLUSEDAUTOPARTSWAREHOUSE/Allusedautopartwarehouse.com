const { createHash } = require('node:crypto')

// Execute the real production joins, scopes, grouping and mutations in SQLite.
// Only PostgreSQL-specific syntax/functions and row-lock syntax are adapted.
function installCrmSqliteFunctions(db, now = () => new Date().toISOString()) {
  db.function('test_now', now)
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
module.exports = { installCrmSqliteFunctions, crmSqliteQuery }
