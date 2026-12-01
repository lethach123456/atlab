import { getCurrentMonthYear, isMonthYear } from './calendarMonth';

/**
 * Shared accounting period (`monthYear`, MM/YYYY) for every month-scoped screen:
 * Tổng quan, Đơn hàng, Doanh thu, Công nợ, Thu chi, Giao vận, Bảng lương,
 * Lợi nhuận, Nha khoa, and the demo dashboard.
 *
 * Persistence:
 * - Stored in `localStorage` under {@link SELECTED_PERIOD_STORAGE_KEY} so the kỳ
 *   survives screen switches and reloads in this browser.
 * - Other tabs of the same origin pick up changes via the `storage` event.
 *
 * Default and rollover (same rules as commit 8ba4ac3):
 * - If the user has not picked a month themselves, the kỳ is the current
 *   Asia/Saigon month and rolls forward at the month boundary, and again on
 *   window focus / tab visibility.
 *
 * Manual pick:
 * - Once they pick a month on any screen, every screen keeps that kỳ. The pick
 *   is not cleared just because the real calendar month changes (they can keep
 *   viewing November after 1 December).
 * - On load, focus, or when the tab becomes visible, if that stored manual pick
 *   is older than {@link MANUAL_PERIOD_MAX_AGE_MS} (12 hours) it expires and the
 *   kỳ resets to the current Asia/Saigon month. A new day / a session left
 *   overnight therefore opens on the current month, without undoing a pick
 *   made earlier the same day.
 *
 * "Tất cả các tháng":
 * - ALL is a per-screen view only and is never written to this shared kỳ.
 * - Screens without an all-months option always show the shared concrete month.
 * - Picking ALL on one screen does not change the others. Picking a concrete
 *   month (or a change arriving from another tab) exits that local ALL view.
 */
export const SELECTED_PERIOD_STORAGE_KEY = 'atlab.selectedPeriod.v1';
export const MANUAL_PERIOD_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface StoredSelectedPeriod {
  /** Concrete kỳ, always `MM/YYYY`. Never `ALL`. */
  monthYear: string;
  /** Epoch ms of the last manual pick; `null` means auto (follow the current month). */
  pickedAt: number | null;
}

export type SelectedPeriodSource = 'default' | 'manual' | 'expired' | 'rolled';

export interface ResolvedSelectedPeriod extends StoredSelectedPeriod {
  source: SelectedPeriodSource;
}

export interface PeriodStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export function parseStoredSelectedPeriod(raw: string | null | undefined): StoredSelectedPeriod | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { monthYear?: unknown; pickedAt?: unknown };
    if (!isMonthYear(typeof parsed?.monthYear === 'string' ? parsed.monthYear : '')) return null;
    const pickedAt = parsePickedAt(parsed.pickedAt);
    return { monthYear: parsed.monthYear as string, pickedAt };
  } catch {
    return null;
  }
}

function parsePickedAt(value: unknown): number | null {
  if (value == null || value === '') return null;
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  return numeric;
}

export function readSelectedPeriod(storage: PeriodStorage): StoredSelectedPeriod | null {
  try {
    return parseStoredSelectedPeriod(storage.getItem(SELECTED_PERIOD_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeSelectedPeriod(storage: PeriodStorage, value: StoredSelectedPeriod): void {
  try {
    storage.setItem(SELECTED_PERIOD_STORAGE_KEY, JSON.stringify({
      monthYear: value.monthYear,
      pickedAt: value.pickedAt,
    }));
  } catch {
    // Period selection still works in memory when browser storage is unavailable.
  }
}

export function resolveSelectedPeriod(
  stored: StoredSelectedPeriod | null | undefined,
  now: Date = new Date(),
): ResolvedSelectedPeriod {
  const current = getCurrentMonthYear(now);
  const nowMs = now.getTime();
  if (!stored || !isMonthYear(stored.monthYear)) {
    return { monthYear: current, pickedAt: null, source: 'default' };
  }
  const pickedAt = parsePickedAt(stored.pickedAt);
  if (pickedAt != null) {
    if (pickedAt > nowMs || nowMs - pickedAt >= MANUAL_PERIOD_MAX_AGE_MS) {
      return { monthYear: current, pickedAt: null, source: 'expired' };
    }
    return { monthYear: stored.monthYear, pickedAt, source: 'manual' };
  }
  if (stored.monthYear !== current) {
    return { monthYear: current, pickedAt: null, source: 'rolled' };
  }
  return { monthYear: current, pickedAt: null, source: 'default' };
}

export function reconcileSelectedPeriod(
  current: StoredSelectedPeriod,
  now: Date = new Date(),
): ResolvedSelectedPeriod {
  return resolveSelectedPeriod(current, now);
}

/** Returns `null` when the value is ALL, empty, or not a valid `MM/YYYY`. */
export function commitManualPeriod(monthYear: string, now: Date = new Date()): ResolvedSelectedPeriod | null {
  if (!isMonthYear(monthYear)) return null;
  return { monthYear, pickedAt: now.getTime(), source: 'manual' };
}

/**
 * Map a picker value onto the shared kỳ. ALL stays local and does not overwrite
 * the stored month.
 */
export function mapPickerValueToSharedPeriod(value: string): { viewAll: boolean; monthYear: string | null } {
  if (value === 'ALL') return { viewAll: true, monthYear: null };
  if (!isMonthYear(value)) return { viewAll: false, monthYear: null };
  return { viewAll: false, monthYear: value };
}
