import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { CrmSyncClient } from '@/components/admin/crm-sync-client'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'CRM Sync & Matching | AUAPW', robots: { index: false, follow: false } }

export default async function CrmSyncPage() {
  if (!await getAdminSession()) redirect('/admin/login')
  return <CrmSyncClient />
}
