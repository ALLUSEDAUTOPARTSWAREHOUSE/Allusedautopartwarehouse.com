import { FulfillmentConsole } from '@/components/admin/fulfillment-console'
import { AssistantPanel } from '@/components/admin/assistant-panel'
import { AssignedChatWorkspace } from '@/components/staff/assigned-chat-workspace'
import { notFound, redirect } from 'next/navigation'
import { getStaffSession, staffHome } from '@/lib/staff-auth'
import { staffChatIdSchema } from '@/lib/work-routing-policy'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Support workspace | AUAPW', robots: { index: false, follow: false } }

export default async function SupportWorkspace({ searchParams }: { searchParams?: Promise<{ chatId?: string | string[] }> }) {
  const staff = await getStaffSession()
  if (!staff) redirect('/staff/login')
  if (staff.accessLevel === 'all' || staff.role !== 'support_team') redirect(staffHome(staff.role, staff.accessLevel))
  const query = await searchParams
  const selectedChatId = query?.chatId === undefined ? null : staffChatIdSchema.safeParse(query.chatId)
  if (selectedChatId && !selectedChatId.success) notFound()

  return <main className="mx-auto max-w-6xl px-5 py-10">
    <p className="text-sm text-muted-foreground">AUAPW · Support workspace</p>
    <h1 className="mt-2 text-3xl font-bold">Welcome, {staff.name}</h1>
    <p className="mt-2 text-muted-foreground">Support Team · {staff.email}</p>
    <a href="#support-ai" className="mt-4 inline-flex rounded-lg border border-primary/30 bg-primary/5 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/10">Support AI assistant</a>
    <div className="mt-8"><AssignedChatWorkspace staffId={staff.id} selectedChatId={selectedChatId?.data ?? null} /></div>
    <section className="mt-8" aria-label="Assigned shipment tracking"><FulfillmentConsole /></section>
    <section id="support-ai" className="mt-8 scroll-mt-6" aria-label="Team AI assistant"><AssistantPanel staffRole="support_team" layout="full" /></section>
    <p className="mt-6 text-sm text-muted-foreground">Your workspace shows your assigned customer work. Individual account access is checked for every request.</p>
    <form action="/api/admin/auth/logout" method="post" className="mt-8"><button className="rounded-lg border border-border px-4 py-2 text-sm">Sign out</button></form>
  </main>
}
