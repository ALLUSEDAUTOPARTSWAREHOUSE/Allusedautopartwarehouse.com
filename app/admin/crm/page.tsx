import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { CrmClient } from '@/components/admin/crm-client'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Customer CRM | AUAPW Admin', robots: { index: false, follow: false } }

export default async function CrmPage() {
  if (!(await getAdminSession())) redirect('/admin/login')
  return <CrmClient />
}
