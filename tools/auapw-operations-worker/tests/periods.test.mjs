import test from 'node:test';
import assert from 'node:assert/strict';
import { reportingPeriods, recordPeriod } from '../src/periods.js';

test('month boundaries use India midnight rather than UTC midnight', () => {
  const before = reportingPeriods('2026-11-30T18:29:59.999Z');
  const after = reportingPeriods('2026-11-30T18:30:00.000Z');
  assert.equal(before.current.label, 'November 2026');
  assert.equal(before.current.from, '2026-10-31T18:30:00.000Z');
  assert.equal(after.current.label, 'December 2026');
  assert.equal(after.current.from, '2026-11-30T18:30:00.000Z');
  assert.equal(after.previous.to, after.current.from);
});

test('previous-month comparisons clamp shorter months and cross a year correctly', () => {
  const march = reportingPeriods('2026-03-31T08:45:00Z');
  assert.equal(march.comparisonPreviousTo, march.previous.to);
  const leap = reportingPeriods('2024-03-29T08:45:00Z');
  assert.equal(leap.comparisonPreviousTo, '2024-02-29T08:45:00.000Z');
  const january = reportingPeriods('2027-01-15T06:00:00Z');
  assert.equal(january.previous.label, 'December 2026');
  assert.equal(january.comparisonPreviousTo, '2026-12-15T06:00:00.000Z');
});

test('record filters have explicit empty all-time bounds and reject unknown periods', () => {
  assert.equal(recordPeriod().from, null);
  assert.equal(recordPeriod('last_month', '2026-11-29T00:00:00Z').label, 'October 2026');
  assert.throws(() => recordPeriod('tomorrow'), error => error.status === 400);
});
