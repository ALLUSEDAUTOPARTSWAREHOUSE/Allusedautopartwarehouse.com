import Link from 'next/link'
import type { EnvCheck } from '@/lib/admin-health'

const INTEGRATIONS = [
  { title: 'JustCall phone line', names: ['JUSTCALL_API_KEY', 'JUSTCALL_API_SECRET'], description: 'Check configuration and load a recent read-only call index with agent, contact, line, time and outcome metadata.', href: '/admin/communications', label: 'Configure & check phone connection' },
  { title: 'Resend email', names: ['RESEND_API_KEY', 'EMAIL_FROM or RESEND_EMAIL_DOMAIN'], description: 'Existing notification provider. Check sender-domain status and index sent email. Received email requires Resend receiving setup and explicit enablement.', href: '/admin/communications', label: 'Configure & check email connection' },
  { title: 'Payments', names: ['STRIPE_SECRET_KEY', 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'STRIPE_WEBHOOK_SECRET'], description: 'Existing checkout configuration. Verify webhook delivery and test payments before accepting orders.', href: '/admin/payments', label: 'Review payment configuration' },
  { title: 'AI assistant', names: ['AI_GATEWAY_API_KEY'], description: 'Existing assistant tools. Authentication presence does not confirm model access or available credit.', href: '/admin/ai-chat', label: 'Open the AI assistant' },
  { title: 'Scheduled reports', names: ['CRON_SECRET'], description: 'Existing scheduler authentication. Review deployed schedules and test report delivery.', href: '/admin/settings', label: 'Review scheduler settings' },
] as const

export function IntegrationSetup({ checks }: { checks: EnvCheck[] }) {
  return (
    <section aria-labelledby="integration-heading" className="space-y-4">
      <h2 id="integration-heading" className="text-xl font-semibold">API & integration setup</h2>
      <p className="text-sm text-muted-foreground">Credentials stay in protected hosting settings. This dashboard never displays secret values. Configuration presence is separate from a successful provider check.</p>
      <div className="grid gap-4 md:grid-cols-2">
        {INTEGRATIONS.map(service => (
          <article key={service.title} className="rounded-xl border border-l-4 border-l-indigo-500 bg-card p-5">
            <h3 className="font-semibold">{service.title}</h3>
            <p className="my-2 text-sm leading-6 text-muted-foreground">{service.description}</p>
            <ul className="space-y-2 text-sm">
              {service.names.map(name => {
                const check = checks.find(item => item.name === name)
                return <li key={name}><code className="break-all">{name}</code><span className={`ml-2 inline-block rounded px-2 py-1 text-xs ${check?.set ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-800 dark:text-amber-300'}`}>{check ? check.set ? 'Present · untested' : 'Not configured' : 'Presence not checked here'}</span></li>
              })}
            </ul>
            <Link href={service.href} className="mt-4 inline-block rounded-lg border px-3 py-2 text-sm font-medium">{service.label} →</Link>
          </article>
        ))}
        <article className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">User creation & portal access</h3>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Create individual users with Limited or All access. Department roles are separate. Full admin grants require confirmation; password setup and invitations are explicit actions.</p>
          <Link href="/admin/team" className="mt-4 inline-block rounded-lg border px-3 py-2 text-sm font-medium">Manage users & access →</Link>
        </article>
        <article className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">Customer CRM</h3>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Manage customer contacts, the lead pipeline, assigned follow-up tasks, and notes inside this dashboard. Phone and email connection checks have their own workspace.</p>
          <Link href="/admin/crm" className="mt-4 inline-block rounded-lg border px-3 py-2 text-sm font-medium">Open customer CRM →</Link>
        </article>
        {['Google Merchant direct upload', 'Google Business Profile reviews', 'Social account publishing', 'Saved AI memory & knowledge indexing'].map(title => (
          <article key={title} className="rounded-xl border bg-card p-5">
            <h3 className="font-semibold">{title}</h3>
            <span className="mt-2 inline-block rounded bg-muted px-2 py-1 text-xs">Integration not implemented</span>
            <p className="mt-2 text-sm text-muted-foreground">Credentials alone do not enable this feature. Provider authorization, backend implementation and testing are still required.</p>
          </article>
        ))}
      </div>
      <div className="rounded-xl border p-5">
        <h3 className="font-semibold">Code & page changes</h3>
        <p className="mt-2 text-sm text-muted-foreground">Code changes belong in reviewed repository changes. Use AI planning for draft requirements; it cannot execute code or deploy. A page builder and API endpoint editor are not implemented.</p>
        <Link href="/admin/ai-chat" className="mt-3 inline-block rounded-lg border px-3 py-2 text-sm">Open AI planning</Link>
      </div>
    </section>
  )
}
