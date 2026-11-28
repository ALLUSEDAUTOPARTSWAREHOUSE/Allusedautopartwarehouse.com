import { readFile } from 'node:fs/promises'
import pg from 'pg'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the reviewed target database before running this migration.')
const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
try {
  await client.query('BEGIN')
  await client.query(await readFile(new URL('./crm-sync.sql', import.meta.url), 'utf8'))
  await client.query('COMMIT')
  console.log('CRM matching, explicit test classification and request/audit storage is ready. Source commerce records were not changed.')
} catch (error) {
  await client.query('ROLLBACK')
  throw error
} finally { await client.end() }
