import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { FulfillmentConsole } from '@/components/admin/fulfillment-console'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Shipment tracking | AUAPW Admin', robots: { index: false } }
export default async function FulfillmentPage() {
  if (!await getAdminSession()) redirect('/admin/login')
  return <main className="mx-auto max-w-6xl p-5"><FulfillmentConsole admin /></main>
}
