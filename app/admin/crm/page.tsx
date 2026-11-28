import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { CrmClient } from '@/components/admin/crm-client'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Customer CRM | AUAPW Admin', robots: { index: false, follow: false } }

export default async function CrmPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await getAdminSession())) redirect('/admin/login')
  const params = await searchParams, query = new URLSearchParams()
  for (const name of ['contactKey', 'taskId', 'scope']) if (typeof params[name] === 'string') query.set(name, params[name])
  const initialQuery = query.toString()
  return <CrmClient key={initialQuery} initialQuery={initialQuery} />
}
