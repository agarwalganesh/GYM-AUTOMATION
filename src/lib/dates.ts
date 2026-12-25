/**
 * Timezone-aware & Calendar-safe Date Math for VyayamOS.
 * All DB timestamps are UTC; daily buckets and 9 PM cron triggers run in the gym's local timezone (e.g. Asia/Kolkata).
 */

export function getLocalDateString(
  date: Date = new Date(),
  timeZone = "Asia/Kolkata"
): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function getLocalMonthPrefix(
  date: Date = new Date(),
  timeZone = "Asia/Kolkata"
): string {
  return getLocalDateString(date, timeZone).slice(0, 7); // YYYY-MM
}

export function getLocalHour(
  date: Date = new Date(),
  timeZone = "Asia/Kolkata"
): number {
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    hour12: false,
  }).format(date);
  const parsed = Number.parseInt(hourStr, 10);
  return parsed === 24 ? 0 : parsed;
}

function parseIsoDate(isoDate: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error(`Invalid ISO date string: ${isoDate}`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

/**
 * Adds calendar months cleanly without month-end overflow bugs.
 * Example: 2026-01-31 + 1 month -> 2026-02-28 (or 2024-02-29 in leap years).
 */
export function addCalendarMonths(isoDate: string, months: number): string {
  const { year, month, day } = parseIsoDate(isoDate);
  const zeroIndexedMonth = month - 1 + months;
  const targetYear = year + Math.floor(zeroIndexedMonth / 12);
  const targetMonth = ((zeroIndexedMonth % 12) + 12) % 12 + 1;
  const maxDay = daysInMonth(targetYear, targetMonth);
  return formatIsoDate(targetYear, targetMonth, Math.min(day, maxDay));
}

export function addCalendarDays(isoDate: string, days: number): string {
  const { year, month, day } = parseIsoDate(isoDate);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function diffDays(fromIsoDate: string, toIsoDate: string): number {
  const a = parseIsoDate(fromIsoDate);
  const b = parseIsoDate(toIsoDate);
  const msA = Date.UTC(a.year, a.month - 1, a.day);
  const msB = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((msB - msA) / 86_400_000);
}

/**
 * Renewal Date Math:
 * - Early Renewal (currentEndDate >= todayLocal): stack starting from currentEndDate + 1 day.
 * - Late Renewal (currentEndDate < todayLocal): start from todayLocal unless `backdate` is true.
 * - Inclusive end date is computed using calendar months (minus 1 day so Jan 1 + 1 month = Jan 31) or exact days.
 */
export function computeRenewalWindow(params: {
  currentEndDate?: string | null;
  todayLocal: string;
  durationMonths?: number | null;
  durationDays?: number | null;
  backdate?: boolean;
}): { startDate: string; endDate: string } {
  const { currentEndDate, todayLocal, durationMonths, durationDays, backdate } = params;

  let startDate = todayLocal;
  if (currentEndDate) {
    const isActiveOrFuture = currentEndDate >= todayLocal;
    if (isActiveOrFuture || backdate) {
      startDate = addCalendarDays(currentEndDate, 1);
    }
  }

  let endDate: string;
  if (durationMonths && durationMonths > 0) {
    // End date is inclusive: e.g., start 2026-01-31 + 1 month -> 2026-02-28; subtract 1 day only if not clamped
    const nextCycleStart = addCalendarMonths(startDate, durationMonths);
    endDate = addCalendarDays(nextCycleStart, -1);
  } else if (durationDays && durationDays > 0) {
    endDate = addCalendarDays(startDate, durationDays - 1);
  } else {
    throw new Error("Plan must specify either durationMonths or durationDays");
  }

  return { startDate, endDate };
}

/**
 * Unfreeze shifts plan_end_date forward by exact freeze days.
 */
export function computeUnfreezeEndDate(
  currentEndDate: string,
  freezeDays: number
): string {
  if (freezeDays <= 0) return currentEndDate;
  return addCalendarDays(currentEndDate, freezeDays);
}
