import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { WorkRoutingClient } from '@/components/admin/work-routing-client'
import { OrderRoutingSummary } from '@/components/admin/order-routing-summary'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Team availability & automatic assignment | AUAPW', robots: { index: false, follow: false } }
export default async function WorkRoutingPage() {
  if (!await getAdminSession()) redirect('/admin/login')
  return <div className="mx-auto max-w-7xl space-y-6"><WorkRoutingClient /><OrderRoutingSummary /></div>
}
