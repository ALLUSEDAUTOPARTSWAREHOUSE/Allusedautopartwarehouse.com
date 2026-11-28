import { readFile } from 'node:fs/promises'
import pg from 'pg'

let client, connected = false, committing = false
try {
  if (!process.env.DATABASE_URL) throw Object.assign(new Error(), { code: 'DATABASE_URL_REQUIRED' })
  client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect(); connected = true; await client.query('BEGIN')
  await client.query(await readFile(new URL('./product-editor.sql', import.meta.url), 'utf8'))
  committing = true; await client.query('COMMIT')
  console.log('Product drafts, publication mapping and audit storage are ready. Existing catalog publication is unchanged.')
} catch (error) {
  if (connected) await client.query('ROLLBACK').catch(() => undefined)
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{2,64}$/.test(error.code) ? error.code : 'MIGRATION_FAILED'
  console.error(`Product editor migration not confirmed (${code}). ${committing ? 'Inspect the target before retrying; the commit result is uncertain.' : 'Check the reviewed target database and prior manual-products/merchant migrations.'}`)
  process.exitCode = 1
} finally { await client?.end().catch(() => undefined) }
