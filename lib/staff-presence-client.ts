import { PRESENCE_REASON_LABELS, type PresenceInput, type StaffPresenceResponse, type WorkAvailability } from '@/lib/work-routing-policy'

type Dependencies = {
  tabId: string
  visible: () => boolean
  now?: () => number
  fetcher?: typeof fetch
  onState: (state: StaffPresenceResponse) => void
  onError: (message: string) => void
  onAssignmentsChanged: () => void
}

export function isStaffPresenceResponse(value: unknown): value is StaffPresenceResponse {
  if (!value || typeof value !== 'object') return false
  const row = value as StaffPresenceResponse
  return typeof row.checkedAt === 'string' && Number.isFinite(Date.parse(row.checkedAt))
    && ['available', 'away'].includes(row.availability) && typeof row.eligible === 'boolean'
    && Object.hasOwn(PRESENCE_REASON_LABELS, row.reason) && typeof row.routingEnabled === 'boolean'
    && typeof row.assignmentVersion === 'string' && Boolean(row.assignments)
    && [row.assignments.orders, row.assignments.quotes, row.assignments.chats].every(value => Number.isSafeInteger(value) && value >= 0)
    && [row.heartbeatSeconds, row.ttlSeconds, row.idleSeconds].every(value => Number.isFinite(value) && value > 0)
}

/** Only visibility and elapsed interaction time leave the browser, never event contents. */
export function createStaffPresenceClient(deps: Dependencies) {
  const now = deps.now || Date.now, fetcher = deps.fetcher || fetch
  let lastInteraction = now(), sequence = 0, stopped = false
  let assignmentVersion: string | null = null
  let chain: Promise<void> = Promise.resolve()
  let heartbeatRunning: Promise<void> | null = null
  let heartbeatAgain = false
  const input = (action: 'heartbeat' | 'availability', availability?: WorkAvailability, visible = deps.visible()): PresenceInput => ({
    action, ...(action === 'availability' ? { availability: availability! } : {}),
    tabId: deps.tabId, sequence: ++sequence, visible,
    interactionAgeSeconds: Math.min(86400, Math.max(0, Math.floor((now() - lastInteraction) / 1000))),
  } as PresenceInput)
  function apply(value: unknown) {
    if (!isStaffPresenceResponse(value)) throw new Error('The availability response could not be verified.')
    if (stopped) return
    const changed = assignmentVersion !== null && assignmentVersion !== value.assignmentVersion
    assignmentVersion = value.assignmentVersion
    deps.onState(value)
    if (changed) deps.onAssignmentsChanged()
  }
  async function request(body?: PresenceInput) {
    if (stopped) return
    try {
      const response = await fetcher('/api/staff/presence', {
        credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15000),
        ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
      })
      const data: unknown = await response.json().catch(() => null)
      if (!response.ok) throw new Error(response.status === 401 ? 'Sign in again to confirm your availability.' : 'Availability could not be confirmed. Check your connection and retry.')
      apply(data)
    } catch (error) {
      if (!stopped) deps.onError(error instanceof Error && error.message.startsWith('Sign in') ? error.message : 'Availability could not be confirmed. Reconnect or refresh before relying on this status.')
    }
  }
  function enqueue(operation: () => Promise<void>) {
    chain = chain.catch(() => undefined).then(async () => { if (!stopped) await operation() })
    return chain
  }
  function hiddenSignal() {
    void fetcher('/api/staff/presence', {
      method: 'POST', credentials: 'include', cache: 'no-store', keepalive: true,
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(input('heartbeat', undefined, false)),
    }).catch(() => undefined)
  }
  const client = {
    interact() { lastInteraction = now() },
    refresh() { return enqueue(() => request()) },
    heartbeat(): Promise<void> {
      if (heartbeatRunning) { heartbeatAgain = true; return heartbeatRunning }
      const pending = enqueue(() => request(input('heartbeat')))
      heartbeatRunning = pending.finally(() => {
        heartbeatRunning = null
        if (heartbeatAgain && !stopped) { heartbeatAgain = false; void client.heartbeat() }
      })
      return heartbeatRunning
    },
    setAvailability(availability: WorkAvailability) {
      lastInteraction = now()
      return enqueue(() => request(input('availability', availability)))
    },
    hide() { if (!stopped) hiddenSignal() },
    stop() {
      if (stopped) return
      stopped = true
      // A newer sequence prevents an older in-flight visible heartbeat from
      // reviving this tab after its final hidden signal. The server TTL is the
      // fallback when the browser cannot deliver a keepalive request.
      hiddenSignal()
    },
  }
  return client
}
