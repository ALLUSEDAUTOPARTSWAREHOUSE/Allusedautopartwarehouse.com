// Callback and snooze scheduling for CRM follow-ups. Times are chosen as a preset or a local
// wall-clock time in an explicit IANA timezone, then stored as UTC instants.
export const CRM_SCHEDULE_PRESETS = ['m15', 'm30', 'm60', 'm120', 'tomorrow', 'custom'] as const
export type CrmSchedulePreset = typeof CRM_SCHEDULE_PRESETS[number]
export const CRM_SNOOZE_PRESETS = ['m15', 'm30', 'm60', 'm120', 'tomorrow'] as const
const MINUTES: Partial<Record<CrmSchedulePreset, number>> = { m15: 15, m30: 30, m60: 60, m120: 120 }
// "Tomorrow" is the next calendar day in the chosen timezone, at this local hour.
export const CRM_TOMORROW_HOUR = 10
const MAX_SCHEDULE_MS = 366 * 86400000, PAST_TOLERANCE_MS = 60000

export interface CrmScheduleRequest { preset: CrmSchedulePreset; timezone: string; localDateTime?: string }
export interface CrmResolvedSchedule { preset: CrmSchedulePreset; timezone: string; dueAt: string }
export class CrmScheduleError extends Error {
  constructor(message: string) { super(message); this.name = 'CrmScheduleError' }
}
type Wall = { year: number; month: number; day: number; hour: number; minute: number; second?: number }

/** Accepts IANA zone names the runtime recognises, such as America/New_York, and UTC. */
export function isCrmTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 64 || !/^(?:UTC|[A-Za-z]+(?:\/[A-Za-z0-9_+-]+){1,2})$/.test(value)) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true } catch { return false }
}
function wallClock(instant: number, zone: string): Required<Wall> {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(instant))
  const value = Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]))
  return { year: value.year, month: value.month, day: value.day, hour: value.hour % 24, minute: value.minute, second: value.second }
}
function offsetAt(instant: number, zone: string) {
  const wall = wallClock(instant, zone)
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second) - Math.floor(instant / 1000) * 1000
}
/** Converts a local wall-clock time in a timezone to a UTC instant, refusing times a daylight-saving change skips. */
export function crmZonedToUtc({ year, month, day, hour, minute }: Wall, zone: string) {
  const wall = Date.UTC(year, month - 1, day, hour, minute)
  let instant = wall - offsetAt(wall, zone)
  instant = wall - offsetAt(instant, zone)
  const check = wallClock(instant, zone)
  if (check.year !== year || check.month !== month || check.day !== day || check.hour !== hour || check.minute !== minute) throw new CrmScheduleError('That local time does not exist in the chosen timezone because of a daylight-saving change. Choose another time.')
  return instant
}
function parseLocal(value: unknown): Wall {
  const match = typeof value === 'string' ? value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/) : null
  if (!match) throw new CrmScheduleError('Enter the custom time as a local date and time.')
  const [year, month, day, hour, minute] = match.slice(1).map(Number), leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  if (year < 2000 || month < 1 || month > 12 || day < 1 || day > days[month - 1] || hour > 23 || minute > 59) throw new CrmScheduleError('Choose a real calendar date and time.')
  return { year, month, day, hour, minute }
}

/** Resolves a validated schedule request to a UTC due time at `now`. */
export function resolveCrmSchedule(request: CrmScheduleRequest, now: number, { allowCustom = true } = {}): CrmResolvedSchedule {
  const { preset, timezone } = request
  if (!CRM_SCHEDULE_PRESETS.includes(preset) || (!allowCustom && preset === 'custom')) throw new CrmScheduleError(allowCustom ? 'Choose 15, 30, 60 or 120 minutes, tomorrow, or a custom time.' : 'Snooze for 15, 30, 60 or 120 minutes, or until tomorrow.')
  if (!isCrmTimeZone(timezone)) throw new CrmScheduleError('Choose a valid timezone, such as America/New_York.')
  if (preset !== 'custom' && request.localDateTime !== undefined) throw new CrmScheduleError('Only a custom time includes a local date and time.')
  let instant: number
  const minutes = MINUTES[preset]
  if (minutes) instant = now + minutes * 60000
  else if (preset === 'tomorrow') {
    const today = wallClock(now, timezone), next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1))
    instant = crmZonedToUtc({ year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate(), hour: CRM_TOMORROW_HOUR, minute: 0 }, timezone)
  } else {
    instant = crmZonedToUtc(parseLocal(request.localDateTime), timezone)
    if (instant < now - PAST_TOLERANCE_MS) throw new CrmScheduleError('Choose a time that has not already passed.')
  }
  if (instant > now + MAX_SCHEDULE_MS) throw new CrmScheduleError('Schedule follow-ups within the next year.')
  return { preset, timezone, dueAt: new Date(instant).toISOString() }
}
