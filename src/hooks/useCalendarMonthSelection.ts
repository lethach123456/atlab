import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collectMonthYears,
  getCurrentMonthYear,
  millisecondsUntilNextSaigonMonth,
} from '../utils/calendarMonth';

/**
 * Default period is the current Asia/Saigon month. The picker always lists that
 * month, even with no data. If the user has not chosen a month themselves, the
 * selection rolls forward at the Saigon month boundary (and on focus / tab visible).
 */
export function useCalendarMonthSelection(
  sourceMonths: readonly (string | undefined | null)[],
  options?: { initialMonth?: string },
) {
  const initialMonth = options?.initialMonth;
  const hasExplicitInitial = Boolean(initialMonth && initialMonth !== '');
  const pickedRef = useRef(hasExplicitInitial);
  const [selectedMonth, setSelected] = useState<string>(
    () => (hasExplicitInitial ? initialMonth as string : getCurrentMonthYear()),
  );

  const setSelectedMonth = useCallback((month: string) => {
    pickedRef.current = true;
    setSelected(month);
  }, []);

  const previousInitial = useRef(initialMonth);
  useEffect(() => {
    if (initialMonth && initialMonth !== previousInitial.current) {
      pickedRef.current = true;
      setSelected(initialMonth);
    }
    previousInitial.current = initialMonth;
  }, [initialMonth]);

  useEffect(() => {
    const sync = () => {
      if (pickedRef.current) return;
      const current = getCurrentMonthYear();
      setSelected((previous) => (previous === current ? previous : current));
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', onVisible);
    let timeoutId = 0;
    const schedule = () => {
      timeoutId = window.setTimeout(() => {
        sync();
        schedule();
      }, Math.min(millisecondsUntilNextSaigonMonth(), 60 * 60 * 1000));
    };
    schedule();
    return () => {
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearTimeout(timeoutId);
    };
  }, []);

  const currentMonth = getCurrentMonthYear();
  const months = useMemo(
    () => collectMonthYears(sourceMonths, selectedMonth === 'ALL' ? [] : [selectedMonth]),
    [sourceMonths, selectedMonth, currentMonth],
  );

  return { selectedMonth, setSelectedMonth, months, currentMonth };
}
