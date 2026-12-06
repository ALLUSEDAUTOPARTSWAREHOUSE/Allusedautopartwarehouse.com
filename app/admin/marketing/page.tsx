import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { MarketingClient } from '@/components/admin/marketing-client'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Marketing Budgets & Expenses | AUAPW Admin', robots: { index: false, follow: false } }

export default async function MarketingPage() {
  if (!(await getAdminSession())) redirect('/admin/login')
  return <MarketingClient />
}
