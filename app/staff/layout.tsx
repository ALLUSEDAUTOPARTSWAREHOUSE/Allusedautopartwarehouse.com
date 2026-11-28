import { PortalLogo } from '@/components/admin/portal-logo'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { getStaffSession, staffHome } from '@/lib/staff-auth'
import { AvailabilityBar } from '@/components/staff/availability-bar'
import { STAFF_ROLE_LABELS } from '@/lib/staff-access'
import { ThemeToggle } from '@/components/theme-toggle'
import { PortalBackdrop } from '@/components/admin/portal-backdrop'
import '@/components/admin/portal-shell.css'

export default async function StaffLayout({ children }: { children: ReactNode }) {
  const staff = await getStaffSession()
  return <div className="portal-shell staff-shell min-h-screen">
    <PortalBackdrop />
    <a href="#portal-main" className="portal-skip-link">Skip to workspace</a>
    <header className="portal-header relative z-10 flex flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
      <Link href={staff ? staffHome(staff.role, staff.accessLevel) : '/staff/login'} className="inline-flex items-center gap-3 text-foreground"><PortalLogo /><span className="portal-brand-copy"><strong>AUAPW</strong><small>Team operations portal</small></span></Link>
      <div className="flex min-w-0 items-center gap-3">{staff ? <div className="portal-account"><span className="portal-account-role">{STAFF_ROLE_LABELS[staff.role]}</span><span className="portal-account-email" title={staff.email}>{staff.email}</span></div> : null}<ThemeToggle /></div>
    </header>
    {staff && staff.accessLevel !== 'all' ? <nav aria-label="Staff workspace navigation" className="portal-staff-nav relative flex flex-wrap items-center gap-2 px-5 py-3 text-sm sm:px-8">
      <Link href={staffHome(staff.role, staff.accessLevel)} className="rounded-lg px-3 py-2 font-semibold text-primary hover:bg-muted">My workspace</Link>
      {staff.role !== 'developer_team' ? <Link href="/staff/operations" className="rounded-lg px-3 py-2 hover:bg-muted">My orders, buying & cases</Link> : null}
      <Link href="/staff/catalog" className="rounded-lg px-3 py-2 hover:bg-muted">Brand catalog</Link>
      <Link href="/staff/knowledge" className="rounded-lg px-3 py-2 hover:bg-muted">Parts knowledge & assistance</Link>
    </nav> : null}
    {staff && staff.accessLevel !== 'all' && staff.role !== 'developer_team' ? <AvailabilityBar workUrl={staffHome(staff.role, staff.accessLevel)} /> : null}
    <div id="portal-main" className="portal-content">{children}</div>
  </div>
}
