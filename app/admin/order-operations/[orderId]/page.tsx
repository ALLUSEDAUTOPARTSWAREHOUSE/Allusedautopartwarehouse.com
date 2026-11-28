import { notFound, redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { OrderOperationsRecord } from '@/components/order-operations/order-record'
import { validOrderRouteId } from '@/components/order-operations/filters'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Order operations record | AUAPW Admin', robots: { index: false, follow: false } }

export default async function AdminOrderOperationsRecordPage({ params }: { params: Promise<{ orderId: string }> }) {
  if (!(await getAdminSession())) redirect('/admin/login')
  const { orderId } = await params
  if (!validOrderRouteId(orderId)) notFound()
  return <OrderOperationsRecord mode="admin" orderId={orderId} />
}
