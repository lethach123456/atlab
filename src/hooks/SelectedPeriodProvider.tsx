import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentMonthYear, millisecondsUntilNextSaigonMonth } from '../utils/calendarMonth';
import {
  SELECTED_PERIOD_STORAGE_KEY,
  commitManualPeriod,
  parseStoredSelectedPeriod,
  readSelectedPeriod,
  reconcileSelectedPeriod,
  resolveSelectedPeriod,
  writeSelectedPeriod,
  type PeriodStorage,
  type ResolvedSelectedPeriod,
} from '../utils/selectedPeriod';

interface SelectedPeriodContextValue {
  monthYear: string;
  pickedAt: number | null;
  currentMonth: string;
  setSelectedPeriod: (monthYear: string) => void;
}

const SelectedPeriodContext = createContext<SelectedPeriodContextValue | null>(null);

function browserLocalStorage(): PeriodStorage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function memoryFallback(): PeriodStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

export function SelectedPeriodProvider({
  children,
  storage,
  now,
}: {
  children: React.ReactNode;
  storage?: PeriodStorage;
  now?: () => Date;
}) {
  const storageRef = useRef<PeriodStorage>(storage ?? browserLocalStorage() ?? memoryFallback());
  const nowRef = useRef(now ?? (() => new Date()));
  if (storage) storageRef.current = storage;
  if (now) nowRef.current = now;

  const [snapshot, setSnapshot] = useState<ResolvedSelectedPeriod>(() =>
    resolveSelectedPeriod(readSelectedPeriod(storageRef.current), nowRef.current()),
  );
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const persist = useCallback((next: ResolvedSelectedPeriod) => {
    const previous = snapshotRef.current;
    if (previous.monthYear === next.monthYear && previous.pickedAt === next.pickedAt) return;
    writeSelectedPeriod(storageRef.current, { monthYear: next.monthYear, pickedAt: next.pickedAt });
    snapshotRef.current = next;
    setSnapshot(next);
  }, []);

  const setSelectedPeriod = useCallback((monthYear: string) => {
    const next = commitManualPeriod(monthYear, nowRef.current());
    if (next) persist(next);
  }, [persist]);

  useEffect(() => {
    const stored = readSelectedPeriod(storageRef.current);
    const resolved = snapshotRef.current;
    if (!stored || stored.monthYear !== resolved.monthYear || stored.pickedAt !== resolved.pickedAt) {
      writeSelectedPeriod(storageRef.current, { monthYear: resolved.monthYear, pickedAt: resolved.pickedAt });
    }
    const syncFromClock = () => {
      persist(reconcileSelectedPeriod(snapshotRef.current, nowRef.current()));
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncFromClock();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SELECTED_PERIOD_STORAGE_KEY) return;
      const resolved = resolveSelectedPeriod(parseStoredSelectedPeriod(event.newValue), nowRef.current());
      snapshotRef.current = resolved;
      setSnapshot(resolved);
    };
    window.addEventListener('focus', syncFromClock);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('storage', onStorage);
    let timeoutId = 0;
    const schedule = () => {
      timeoutId = window.setTimeout(() => {
        syncFromClock();
        schedule();
      }, Math.min(millisecondsUntilNextSaigonMonth(nowRef.current()), 60 * 60 * 1000));
    };
    schedule();
    return () => {
      window.removeEventListener('focus', syncFromClock);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('storage', onStorage);
      window.clearTimeout(timeoutId);
    };
  }, [persist]);

  const currentMonth = getCurrentMonthYear(nowRef.current());
  const value = useMemo<SelectedPeriodContextValue>(
    () => ({
      monthYear: snapshot.monthYear,
      pickedAt: snapshot.pickedAt,
      currentMonth,
      setSelectedPeriod,
    }),
    [snapshot.monthYear, snapshot.pickedAt, currentMonth, setSelectedPeriod],
  );

  return <SelectedPeriodContext.Provider value={value}>{children}</SelectedPeriodContext.Provider>;
}

export function useSelectedPeriod(): SelectedPeriodContextValue {
  const value = useContext(SelectedPeriodContext);
  if (!value) {
    throw new Error('useSelectedPeriod must be used within SelectedPeriodProvider');
  }
  return value;
}
