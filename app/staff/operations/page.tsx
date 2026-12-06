import { notFound, redirect } from 'next/navigation'
import { getStaffSession, staffHome } from '@/lib/staff-auth'
import { OrderDesk } from '@/components/order-operations/order-desk'
import { deskPageQuery, parseDeskQuery, type OrderDeskQuery } from '@/components/order-operations/filters'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Order desk | AUAPW Staff', robots: { index: false, follow: false } }

export default async function StaffOrderDeskPage({ searchParams }: { searchParams: Promise<OrderDeskQuery> }) {
  const staff = await getStaffSession()
  if (!staff) redirect('/staff/login')
  const filters = parseDeskQuery(await searchParams)
  if (!filters) notFound()
  if (staff.accessLevel === 'all') redirect(`/admin/order-operations?${deskPageQuery(filters)}`)
  if (staff.role === 'developer_team') redirect(staffHome(staff.role, staff.accessLevel))
  return <OrderDesk mode="staff" staffRole={staff.role} initialFilters={filters} />
}
