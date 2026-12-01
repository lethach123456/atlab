import assert from 'node:assert/strict';
import test from 'node:test';
import { getCurrentMonthYear } from './calendarMonth';
import {
  MANUAL_PERIOD_MAX_AGE_MS,
  SELECTED_PERIOD_STORAGE_KEY,
  commitManualPeriod,
  mapPickerValueToSharedPeriod,
  parseStoredSelectedPeriod,
  readSelectedPeriod,
  resolveSelectedPeriod,
  writeSelectedPeriod,
  type PeriodStorage,
} from './selectedPeriod';

function memoryStorage(initial: Record<string, string> = {}): PeriodStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem(key: string) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem(key: string, value: string) { data[key] = value; },
    removeItem(key: string) { delete data[key]; },
  };
}

test('missing or invalid storage falls back to the current Asia/Saigon month', () => {
  const now = new Date('2026-12-01T05:05:00.000Z');
  assert.equal(getCurrentMonthYear(now), '12/2026');
  assert.deepEqual(resolveSelectedPeriod(null, now), { monthYear: '12/2026', pickedAt: null, source: 'default' });
  assert.deepEqual(resolveSelectedPeriod(parseStoredSelectedPeriod('not-json'), now), {
    monthYear: '12/2026', pickedAt: null, source: 'default',
  });
  assert.deepEqual(resolveSelectedPeriod(parseStoredSelectedPeriod(JSON.stringify({ monthYear: 'ALL', pickedAt: 1 })), now), {
    monthYear: '12/2026', pickedAt: null, source: 'default',
  });
  assert.deepEqual(resolveSelectedPeriod(parseStoredSelectedPeriod(JSON.stringify({ monthYear: '13/2026', pickedAt: 1 })), now), {
    monthYear: '12/2026', pickedAt: null, source: 'default',
  });
});

test('an unpicked stored month rolls to the current Saigon month', () => {
  const now = new Date('2026-12-01T05:05:00.000Z');
  assert.deepEqual(
    resolveSelectedPeriod({ monthYear: '11/2026', pickedAt: null }, now),
    { monthYear: '12/2026', pickedAt: null, source: 'rolled' },
  );
  assert.deepEqual(
    resolveSelectedPeriod({ monthYear: '12/2026', pickedAt: null }, now),
    { monthYear: '12/2026', pickedAt: null, source: 'default' },
  );
});

test('a recent manual pick is kept even after the calendar month changes', () => {
  const now = new Date('2026-12-01T05:05:00.000Z');
  const pickedAt = now.getTime() - 3 * 60 * 60 * 1000;
  assert.deepEqual(
    resolveSelectedPeriod({ monthYear: '11/2026', pickedAt }, now),
    { monthYear: '11/2026', pickedAt, source: 'manual' },
  );
});

test('a manual pick older than 12 hours expires to the current month on load', () => {
  const now = new Date('2026-12-01T05:05:00.000Z');
  const justExpired = now.getTime() - MANUAL_PERIOD_MAX_AGE_MS;
  const almostExpired = justExpired + 1;
  assert.deepEqual(
    resolveSelectedPeriod({ monthYear: '11/2026', pickedAt: justExpired }, now),
    { monthYear: '12/2026', pickedAt: null, source: 'expired' },
  );
  assert.deepEqual(
    resolveSelectedPeriod({ monthYear: '11/2026', pickedAt: almostExpired }, now),
    { monthYear: '11/2026', pickedAt: almostExpired, source: 'manual' },
  );
  assert.deepEqual(
    resolveSelectedPeriod({ monthYear: '11/2026', pickedAt: now.getTime() + 60_000 }, now),
    { monthYear: '12/2026', pickedAt: null, source: 'expired' },
  );
});

test('commitManualPeriod records a pick and rejects ALL or invalid months', () => {
  const now = new Date('2026-12-01T05:05:00.000Z');
  assert.deepEqual(commitManualPeriod('11/2026', now), {
    monthYear: '11/2026', pickedAt: now.getTime(), source: 'manual',
  });
  assert.equal(commitManualPeriod('ALL', now), null);
  assert.equal(commitManualPeriod('', now), null);
  assert.equal(commitManualPeriod('13/2026', now), null);
});

test('ALL stays a local view and does not overwrite the shared kỳ', () => {
  assert.deepEqual(mapPickerValueToSharedPeriod('ALL'), { viewAll: true, monthYear: null });
  assert.deepEqual(mapPickerValueToSharedPeriod('11/2026'), { viewAll: false, monthYear: '11/2026' });
  assert.deepEqual(mapPickerValueToSharedPeriod(''), { viewAll: false, monthYear: null });
});

test('read/write uses the versioned localStorage key', () => {
  const storage = memoryStorage();
  const now = new Date('2026-12-01T05:05:00.000Z');
  writeSelectedPeriod(storage, { monthYear: '11/2026', pickedAt: now.getTime() });
  assert.ok(storage.data[SELECTED_PERIOD_STORAGE_KEY]);
  assert.deepEqual(readSelectedPeriod(storage), { monthYear: '11/2026', pickedAt: now.getTime() });
  const resolved = resolveSelectedPeriod(readSelectedPeriod(storage), now);
  assert.equal(resolved.source, 'manual');
  assert.equal(resolved.monthYear, '11/2026');
});
