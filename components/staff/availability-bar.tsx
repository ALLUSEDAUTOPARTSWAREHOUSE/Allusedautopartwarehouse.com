'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { CircleCheck, Clock3, PauseCircle, RefreshCw } from 'lucide-react'
import { createStaffPresenceClient } from '@/lib/staff-presence-client'
import { PRESENCE_REASON_LABELS, WORK_HEARTBEAT_SECONDS, type StaffPresenceResponse, type WorkAvailability } from '@/lib/work-routing-policy'

export function AvailabilityBar({ workUrl }: { workUrl: string }) {
  const router = useRouter()
  const [state, setState] = useState<StaffPresenceResponse | null>(null)
  const [error, setError] = useState('')
  const [changing, setChanging] = useState(false)
  const client = useRef<ReturnType<typeof createStaffPresenceClient> | null>(null)

  useEffect(() => {
    const monitor = createStaffPresenceClient({
      tabId: crypto.randomUUID(), visible: () => document.visibilityState === 'visible',
      onState: next => { setState(next); setError('') }, onError: setError,
      onAssignmentsChanged: () => router.refresh(),
    })
    client.current = monitor
    void monitor.refresh().then(() => monitor.heartbeat())
    const interact = () => monitor.interact()
    const visible = () => { if (document.visibilityState === 'visible') monitor.interact(); void monitor.heartbeat() }
    const pageHide = () => monitor.hide()
    const pageShow = () => { monitor.interact(); void monitor.heartbeat() }
    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll'] as const
    for (const event of events) window.addEventListener(event, interact, { passive: true })
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('pagehide', pageHide)
    window.addEventListener('pageshow', pageShow)
    const interval = window.setInterval(() => { void monitor.heartbeat() }, WORK_HEARTBEAT_SECONDS * 1000)
    return () => {
      window.clearInterval(interval)
      for (const event of events) window.removeEventListener(event, interact)
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('pagehide', pageHide)
      window.removeEventListener('pageshow', pageShow)
      monitor.stop(); client.current = null
    }
  }, [router])

  async function change(availability: WorkAvailability) {
    if (changing || !client.current) return
    setChanging(true)
    try { await client.current.setAvailability(availability) } finally { setChanging(false) }
  }
  const confirmed = state && !error
  return <section aria-label="My work availability" className="border-b border-border bg-muted/40 px-4 py-3 sm:px-6 lg:px-8">
    <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 text-sm">
        <p className="flex items-center gap-2 font-semibold" role="status">
          {confirmed && state.eligible ? <CircleCheck className="size-4 text-green-600" aria-hidden="true" /> : <Clock3 className="size-4 text-amber-600" aria-hidden="true" />}
          {error ? 'Availability unconfirmed' : state ? PRESENCE_REASON_LABELS[state.reason] : 'Checking work availability…'}
        </p>
        {error ? <p className="mt-1 max-w-xl text-xs text-destructive" role="alert">{error}</p> : state ? <p className="mt-1 text-xs text-muted-foreground">
          {state.routingEnabled ? 'Automatic assignment is enabled.' : 'Automatic assignment is currently paused.'}
          {' '}Source work: {state.assignments.orders} orders · {state.assignments.quotes} leads · {state.assignments.chats} chats. Purchase orders and cases appear in your order desk.
        </p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" disabled={!state || changing} aria-pressed={confirmed ? state.availability === 'available' : false} onClick={() => void change('available')} className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-2 font-medium disabled:opacity-50 ${confirmed && state.availability === 'available' ? 'border-green-600/30 bg-green-600/10 text-green-800 dark:text-green-300' : 'border-border bg-card hover:bg-muted'}`}><CircleCheck className="size-4" aria-hidden="true" />I&apos;m available</button>
        <button type="button" disabled={!state || changing} aria-pressed={confirmed ? state.availability === 'away' : false} onClick={() => void change('away')} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 font-medium hover:bg-muted disabled:opacity-50"><PauseCircle className="size-4" aria-hidden="true" />Set Away</button>
        <Link href={workUrl} className="rounded-lg px-3 py-2 font-medium text-primary underline">Open work</Link>
        <button type="button" aria-label="Refresh availability" onClick={() => void client.current?.refresh()} className="rounded-lg border border-border p-2 hover:bg-muted"><RefreshCw className="size-4" aria-hidden="true" /></button>
      </div>
    </div>
    <p className="mx-auto mt-2 max-w-7xl text-[11px] leading-4 text-muted-foreground">Availability uses your setting, a visible dashboard tab and recent interaction. It records timing signals, never screen contents or typed text. Missing heartbeats expire after {state?.ttlSeconds ?? 90} seconds.</p>
  </section>
}
