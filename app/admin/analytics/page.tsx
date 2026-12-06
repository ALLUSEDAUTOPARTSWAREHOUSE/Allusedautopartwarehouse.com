import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { AnalyticsClient } from '@/components/admin/analytics-client'
import { analyticsDays } from '@/components/admin/analytics-data'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'AI Analytics | AUAPW Admin', robots: { index: false, follow: false } }

export default async function AdminAnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string | string[] }> }) {
  if (!(await getAdminSession())) redirect('/admin/login')
  const query = await searchParams
  return <AnalyticsClient days={analyticsDays(query.days)} />
}
