import { readFile } from 'node:fs/promises'
import pg from 'pg'

let client, connected = false, committing = false
try {
  if (!process.env.DATABASE_URL) throw Object.assign(new Error(), { code: 'DATABASE_URL_REQUIRED' })
  client = new pg.Client({ connectionString: process.env.DATABASE_URL })
  await client.connect(); connected = true; await client.query('BEGIN')
  await client.query(await readFile(new URL('./order-operations.sql', import.meta.url), 'utf8'))
  committing = true; await client.query('COMMIT')
  console.log('Order operations storage is ready. No source workbook records, money movements or messages were imported or executed.')
} catch (error) {
  if (connected) await client.query('ROLLBACK').catch(() => undefined)
  const code = typeof error?.code === 'string' && /^[A-Z0-9_]{2,64}$/.test(error.code) ? error.code : 'MIGRATION_FAILED'
  console.error(`Order operations migration not confirmed (${code}). ${committing ? 'Inspect the target before retrying; the commit result is uncertain.' : 'Check the reviewed database target and schema access.'}`)
  process.exitCode = 1
} finally { await client?.end().catch(() => undefined) }
