import { notFound, redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { OrderDesk } from '@/components/order-operations/order-desk'
import { parseDeskQuery, type OrderDeskQuery } from '@/components/order-operations/filters'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Order desk | AUAPW Admin', robots: { index: false, follow: false } }

export default async function AdminOrderDeskPage({ searchParams }: { searchParams: Promise<OrderDeskQuery> }) {
  if (!(await getAdminSession())) redirect('/admin/login')
  const filters = parseDeskQuery(await searchParams)
  if (!filters) notFound()
  return <OrderDesk mode="admin" initialFilters={filters} />
}
