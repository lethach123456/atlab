import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collectMonthYears, isMonthYear } from '../utils/calendarMonth';
import { mapPickerValueToSharedPeriod } from '../utils/selectedPeriod';
import { useSelectedPeriod } from './SelectedPeriodProvider';

/**
 * Screen-level month picker bound to the shared kỳ in SelectedPeriodProvider.
 *
 * The shared period is always a concrete MM/YYYY (see selectedPeriod.ts).
 * "Tất cả các tháng" is a local view on this screen only: it does not overwrite
 * the shared kỳ, and it is cleared when a concrete month is chosen here or the
 * shared kỳ changes (another screen or tab).
 *
 * `initialMonth`:
 * - `ALL` opens this screen on the local all-months view without changing the kỳ.
 * - A valid `MM/YYYY` writes that month to the shared kỳ (used for navigation).
 */
export function useCalendarMonthSelection(
  sourceMonths: readonly (string | undefined | null)[],
  options?: { initialMonth?: string },
) {
  const { monthYear, setSelectedPeriod, currentMonth } = useSelectedPeriod();
  const initialMonth = options?.initialMonth;
  const [viewAll, setViewAll] = useState(() => initialMonth === 'ALL');
  const previousInitial = useRef(initialMonth);
  const previousShared = useRef(monthYear);

  useEffect(() => {
    if (initialMonth === previousInitial.current) return;
    previousInitial.current = initialMonth;
    if (initialMonth === 'ALL') {
      setViewAll(true);
      return;
    }
    if (isMonthYear(initialMonth)) {
      setViewAll(false);
      setSelectedPeriod(initialMonth);
    }
  }, [initialMonth, setSelectedPeriod]);

  useEffect(() => {
    if (previousShared.current !== monthYear) {
      previousShared.current = monthYear;
      setViewAll(false);
    }
  }, [monthYear]);

  // A concrete initialMonth on first mount (navigation) should update the shared kỳ.
  const appliedInitialRef = useRef(false);
  useEffect(() => {
    if (appliedInitialRef.current) return;
    appliedInitialRef.current = true;
    if (isMonthYear(initialMonth)) {
      setViewAll(false);
      setSelectedPeriod(initialMonth);
    }
  }, [initialMonth, setSelectedPeriod]);

  const selectedMonth = viewAll ? 'ALL' : monthYear;

  const setSelectedMonth = useCallback((month: string) => {
    const mapped = mapPickerValueToSharedPeriod(month);
    if (mapped.viewAll) {
      setViewAll(true);
      return;
    }
    if (mapped.monthYear) {
      setViewAll(false);
      setSelectedPeriod(mapped.monthYear);
    }
  }, [setSelectedPeriod]);

  const months = useMemo(
    () => collectMonthYears(sourceMonths, selectedMonth === 'ALL' ? [] : [selectedMonth]),
    [sourceMonths, selectedMonth, currentMonth],
  );

  return { selectedMonth, setSelectedMonth, months, currentMonth };
}
