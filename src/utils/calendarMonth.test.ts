import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectMonthYears,
  formatSaigonDate,
  getCurrentMonthYear,
  millisecondsUntilNextSaigonMonth,
} from './calendarMonth';

test('getCurrentMonthYear uses Asia/Saigon, not UTC', () => {
  // 01/12/2026 00:00 Saigon == 30/11/2026 17:00 UTC
  assert.equal(getCurrentMonthYear(new Date('2026-11-30T17:00:00.000Z')), '12/2026');
  assert.equal(getCurrentMonthYear(new Date('2026-11-30T16:59:59.000Z')), '11/2026');
  assert.equal(getCurrentMonthYear(new Date('2026-12-01T05:05:00.000Z')), '12/2026');
});

test('formatSaigonDate and the next-month timer follow Saigon midnight', () => {
  assert.equal(formatSaigonDate(new Date('2026-11-30T17:00:00.000Z')), '01/12/2026');
  assert.equal(formatSaigonDate(new Date('2026-11-30T16:59:59.000Z')), '30/11/2026');
  const justBefore = new Date('2026-11-30T16:59:59.000Z');
  const wait = millisecondsUntilNextSaigonMonth(justBefore);
  assert.ok(wait > 250 && wait < 2000);
  const midDecember = new Date('2026-12-15T05:00:00.000Z');
  const untilJanuary = millisecondsUntilNextSaigonMonth(midDecember);
  assert.ok(untilJanuary > 16 * 24 * 60 * 60 * 1000);
});

test('collectMonthYears always includes the current Saigon month even with no data', () => {
  const current = getCurrentMonthYear();
  const months = collectMonthYears(['10/2026', '11/2026']);
  assert.equal(months[0], current);
  assert.ok(months.includes('11/2026'));
  assert.ok(months.includes('10/2026'));
  const onlyCurrent = collectMonthYears(undefined, ['ALL', '', '13/2026']);
  assert.deepEqual(onlyCurrent, [current]);
});
