import { readFile } from 'node:fs/promises'
import pg from 'pg'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL for the reviewed target database before running this migration.')
const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
await client.connect()
try {
  await client.query('BEGIN')
  await client.query(await readFile(new URL('./work-routing.sql', import.meta.url), 'utf8'))
  await client.query('COMMIT')
  console.log('Staff presence and work routing storage is ready. Automatic routing remains off until enabled by an administrator.')
} catch (error) {
  await client.query('ROLLBACK')
  throw error
} finally {
  await client.end()
}
