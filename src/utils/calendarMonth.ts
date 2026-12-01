/** Business calendar for period defaults and pickers. Vietnam has no DST. */
export const APP_TIME_ZONE = 'Asia/Saigon';
const SAIGON_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface TimeZoneDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function getTimeZoneDateParts(date: Date, timeZone = APP_TIME_ZONE): TimeZoneDateParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

/** Current accounting month (MM/YYYY) in Asia/Saigon, not the machine's local or UTC month. */
export function getCurrentMonthYear(date = new Date()): string {
  const { month, year } = getTimeZoneDateParts(date);
  return `${String(month).padStart(2, '0')}/${year}`;
}

/** Calendar day in Asia/Saigon as DD/MM/YYYY. */
export function formatSaigonDate(date = new Date()): string {
  const { day, month, year } = getTimeZoneDateParts(date);
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

export function millisecondsUntilNextSaigonMonth(now = new Date()): number {
  const { year, month } = getTimeZoneDateParts(now);
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const nextStartUtc = Date.UTC(nextYear, nextMonth - 1, 1) - SAIGON_OFFSET_MS;
  return Math.max(250, nextStartUtc - now.getTime() + 250);
}

export function isMonthYear(value: string | undefined | null): value is string {
  return Boolean(value && value !== 'ALL' && /^(0[1-9]|1[0-2])\/\d{4}$/.test(value));
}

/** Descending month list that always includes the current Asia/Saigon month. */
export function collectMonthYears(
  ...groups: Array<Iterable<string | undefined | null> | undefined>
): string[] {
  const values = new Set<string>([getCurrentMonthYear()]);
  for (const group of groups) {
    if (!group) continue;
    for (const value of group) {
      if (isMonthYear(value)) values.add(value);
    }
  }
  return [...values].sort((a, b) => {
    const [mA, yA] = a.split('/').map((n) => parseInt(n, 10));
    const [mB, yB] = b.split('/').map((n) => parseInt(n, 10));
    return ((yB || 0) * 100 + (mB || 0)) - ((yA || 0) * 100 + (mA || 0));
  });
}
