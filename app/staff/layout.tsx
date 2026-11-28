import type { ReactNode } from 'react'
import Link from 'next/link'
import { getStaffSession, staffHome } from '@/lib/staff-auth'
import { AvailabilityBar } from '@/components/staff/availability-bar'

export default async function StaffLayout({ children }: { children: ReactNode }) {
  const staff = await getStaffSession()
  return <>
    {staff && staff.accessLevel !== 'all' ? <nav aria-label="Staff workspace navigation" className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-5 py-3 text-sm">
      <Link href={staffHome(staff.role, staff.accessLevel)} className="rounded-lg px-3 py-2 font-semibold text-primary hover:bg-muted">My workspace</Link>
      {staff.role !== 'developer_team' ? <Link href="/staff/operations" className="rounded-lg px-3 py-2 hover:bg-muted">My orders, buying & cases</Link> : null}
      <Link href="/staff/catalog" className="rounded-lg px-3 py-2 hover:bg-muted">Brand catalog</Link>
      <Link href="/staff/knowledge" className="rounded-lg px-3 py-2 hover:bg-muted">Parts knowledge & AI</Link>
    </nav> : null}
    {staff && staff.accessLevel !== 'all' && staff.role !== 'developer_team' ? <AvailabilityBar workUrl={staffHome(staff.role, staff.accessLevel)} /> : null}
    {children}
  </>
}
