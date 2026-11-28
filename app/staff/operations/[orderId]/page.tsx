import { notFound, redirect } from 'next/navigation'
import { getStaffSession, staffHome } from '@/lib/staff-auth'
import { OrderOperationsRecord } from '@/components/order-operations/order-record'
import { parseRecordQuery, recordLocationQuery, validOrderRouteId } from '@/components/order-operations/filters'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Assigned order operations | AUAPW Staff', robots: { index: false, follow: false } }

export default async function StaffOrderOperationsRecordPage({ params, searchParams }: { params: Promise<{ orderId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const staff = await getStaffSession()
  if (!staff) redirect('/staff/login')
  const { orderId } = await params
  if (!validOrderRouteId(orderId)) notFound()
  if (staff.accessLevel === 'all') {
    const requested = new URLSearchParams()
    for (const [key, value] of Object.entries(await searchParams || {})) for (const item of Array.isArray(value) ? value : value ? [value] : []) requested.append(key, item)
    const location = parseRecordQuery(requested)
    if (!location) notFound()
    redirect(`/admin/order-operations/${encodeURIComponent(orderId)}?${recordLocationQuery(location)}`)
  }
  if (staff.role === 'developer_team') redirect(staffHome(staff.role, staff.accessLevel))
  return <OrderOperationsRecord mode="staff" staffRole={staff.role} orderId={orderId} />
}
