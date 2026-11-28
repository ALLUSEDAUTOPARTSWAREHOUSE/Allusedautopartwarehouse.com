import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { CommunicationsClient } from '@/components/admin/communications-client'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Phone & Email | AUAPW Admin', robots: { index: false, follow: false } }

export default async function CommunicationsPage() {
  if (!(await getAdminSession())) redirect('/admin/login')
  return <CommunicationsClient />
}
