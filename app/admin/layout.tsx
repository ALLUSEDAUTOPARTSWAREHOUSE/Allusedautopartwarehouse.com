import { PortalLogo } from '@/components/admin/portal-logo'
import { ReactNode } from 'react'
import Link from 'next/link'
import { LogOut } from 'lucide-react'
import { getAdminSession } from '@/lib/admin-auth'
import { AssistantPopup } from '@/components/admin/assistant-popup'
import { ThemeToggle } from '@/components/theme-toggle'
import { AdminSidebar } from '@/components/admin/admin-sidebar'
import { AdminNav } from '@/components/admin/admin-nav'
import { AvailabilityBar } from '@/components/staff/availability-bar'
import { PortalBackdrop } from '@/components/admin/portal-backdrop'
import '@/components/admin/portal-shell.css'

export const metadata = {
  title: 'Admin Portal | AUAPW',
  description: 'AUAPW Admin Dashboard',
  robots: { index: false, follow: false },
}

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const session = await getAdminSession()

  return (
    <div className={`portal-shell admin-shell min-h-screen ${session ? "lg:pl-60" : ""}`}>
      <PortalBackdrop />
      <a href="#portal-main" className="portal-skip-link">Skip to workspace</a>
      {session ? <AdminSidebar email={session.email} /> : null}
      <header className="portal-header sticky top-0 z-50">
        <div className="flex flex-col gap-2 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div className="flex items-center justify-between gap-3">
            <Link href={session ? '/admin/workspace' : '/admin'} className="inline-flex items-center gap-3 text-foreground">
              <PortalLogo />
              <span className="portal-brand-copy"><strong>AUAPW</strong><small>Admin operations portal</small></span>
            </Link>
            <ThemeToggle />
            {session ? (
              <div className="flex items-center gap-3 lg:hidden">
                <LogoutButton />
              </div>
            ) : null}
          </div>

          {session ? (
            <div className="flex min-w-0 items-center gap-4">
              <div className="min-w-0 lg:hidden"><AdminNav /></div>
              <div className="hidden items-center gap-3 lg:flex">
                <div className="portal-account"><span className="portal-account-role">ADMIN</span><span className="portal-account-email" title={session.email}>{session.email}</span></div>
                <LogoutButton />
              </div>
            </div>
          ) : null}
        </div>
      </header>

      {session?.source === 'staff' && session.staffRole !== 'developer_team' ? <AvailabilityBar workUrl="/admin/work-routing" /> : null}

      <main id="portal-main" className="portal-content w-full px-4 py-6 sm:px-6 sm:py-8 lg:px-8">{children}</main>
      {session ? <AssistantPopup /> : null}
    </div>
  )
}

function LogoutButton() {
  return (
    <form action="/api/admin/auth/logout" method="POST">
      <button
        type="submit"
        className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-destructive transition-colors hover:bg-destructive/10"
      >
        <LogOut className="h-4 w-4" aria-hidden="true" />
        Logout
      </button>
    </form>
  )
}
