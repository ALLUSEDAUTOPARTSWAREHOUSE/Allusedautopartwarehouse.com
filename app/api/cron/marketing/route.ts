import { createHash, timingSafeEqual } from 'node:crypto'
import { marketingFinance } from '@/lib/marketing-finance'

export const runtime = 'nodejs'
export const maxDuration = 120
const headers = { 'cache-control': 'no-store' }
const digest = (value: string) => createHash('sha256').update(value).digest()
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || !timingSafeEqual(digest(request.headers.get('authorization') || ''), digest(`Bearer ${secret}`))) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
  try {
    const result = await marketingFinance.runAutoSync()
    return Response.json(result, { headers, status: result.results.some(item => !item.ok) ? 503 : 200 })
  } catch { return Response.json({ error: 'Automatic marketing sync was not confirmed. Review the marketing workspace.' }, { status: 503, headers }) }
}
