import { notFound, redirect } from 'next/navigation'
import { getStaffSession, staffHome } from '@/lib/staff-auth'
import { OrderOperationsRecord } from '@/components/order-operations/order-record'
import { validOrderRouteId } from '@/components/order-operations/filters'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Assigned order operations | AUAPW Staff', robots: { index: false, follow: false } }

export default async function StaffOrderOperationsRecordPage({ params }: { params: Promise<{ orderId: string }> }) {
  const staff = await getStaffSession()
  if (!staff) redirect('/staff/login')
  const { orderId } = await params
  if (!validOrderRouteId(orderId)) notFound()
  if (staff.accessLevel === 'all') redirect(`/admin/order-operations/${encodeURIComponent(orderId)}`)
  if (staff.role === 'developer_team') redirect(staffHome(staff.role, staff.accessLevel))
  return <OrderOperationsRecord mode="staff" staffRole={staff.role} orderId={orderId} />
}
