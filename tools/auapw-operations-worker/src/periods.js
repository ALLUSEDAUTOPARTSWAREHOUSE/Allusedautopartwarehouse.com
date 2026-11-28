// All portal calendar filters use the existing India reporting timezone.
// Asia/Kolkata is UTC+05:30 throughout these reporting periods (no DST).
export const REPORTING_TIMEZONE = 'Asia/Kolkata';
const OFFSET_MS = 330 * 60000;

export function reportingPeriods(now = Date.now()) {
  const instant = new Date(now);
  if (!Number.isFinite(instant.getTime())) throw new Error('Invalid reporting date.');
  const local = new Date(instant.getTime() + OFFSET_MS);
  const year = local.getUTCFullYear(), month = local.getUTCMonth();
  const start = (y, m) => Date.UTC(y, m, 1) - OFFSET_MS;
  const format = new Intl.DateTimeFormat('en-GB', {timeZone: REPORTING_TIMEZONE, month: 'long', year: 'numeric'});
  const window = (key, from, to) => ({key, label: format.format(new Date(from)), from: new Date(from).toISOString(), to: new Date(to).toISOString()});
  const current = {...window('this_month', start(year, month), instant.getTime()), calendarEnd: new Date(start(year, month + 1)).toISOString()};
  const previous = window('last_month', start(year, month - 1), start(year, month));
  const comparable = Date.UTC(year, month - 1, local.getUTCDate(), local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds(), local.getUTCMilliseconds()) - OFFSET_MS;
  return {timezone: REPORTING_TIMEZONE, asOf: instant.toISOString(), current, previous,
    comparisonPreviousTo: new Date(Math.min(comparable, Date.parse(previous.to))).toISOString()};
}

export function recordPeriod(value = 'all', now = Date.now()) {
  if (!['all', 'this_month', 'last_month'].includes(value)) {
    const error = new Error('Choose All time, This month or Last month.'); error.status = 400; throw error;
  }
  if (value === 'all') return {key: 'all', label: 'All time', from: null, to: null, timezone: REPORTING_TIMEZONE};
  const periods = reportingPeriods(now);
  return {...(value === 'this_month' ? periods.current : periods.previous), timezone: REPORTING_TIMEZONE};
}
