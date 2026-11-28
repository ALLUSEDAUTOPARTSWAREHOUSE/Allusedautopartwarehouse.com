import { redirect } from 'next/navigation'
import { getAdminSession } from '@/lib/admin-auth'
import { TeamDirectoryClient } from '@/components/admin/team-directory-client'

export const dynamic = 'force-dynamic'
export const metadata = {
  title: 'Users & Team Access | Admin',
  description: 'Create users and manage department roles, limited access, and full admin access',
}

export default async function AdminTeamPage() {
  if (!(await getAdminSession())) redirect('/admin/login')
  return <TeamDirectoryClient />
}
