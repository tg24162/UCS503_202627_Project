/**
 * Date helpers. Transaction dates are stored as local calendar dates in the
 * ISO form "YYYY-MM-DD" (a "date key"). This keeps day-level grouping correct
 * regardless of time zone and sorts lexicographically. Timestamps (created_at,
 * updated_at) are stored as ISO-8601 UTC strings.
 */

export type DateKey = string;

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateKey(d: Date): DateKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayKey(): DateKey {
  return toDateKey(new Date());
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Local midnight Date for a key. */
export function parseDateKey(key: DateKey): Date {
  const [y, m, d] = key.split('-').map((p) => parseInt(p, 10));
  return new Date(y, m - 1, d);
}

export function isValidDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [y, m, d] = key.split('-').map((p) => parseInt(p, 10));
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(y, m);
}

export function daysInMonth(year: number, month1to12: number): number {
  return new Date(year, month1to12, 0).getDate();
}

export function addDays(key: DateKey, n: number): DateKey {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + n);
  return toDateKey(d);
}

/**
 * Adds months keeping the anchor day where possible and clamping to month end
 * (31 Jan + 1 month = 28/29 Feb; with anchorDay 31, Feb 28 + 1 month = 31 Mar).
 */
export function addMonthsClamped(key: DateKey, n: number, anchorDay?: number): DateKey {
  const [y, m, d] = key.split('-').map((p) => parseInt(p, 10));
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const day = Math.min(anchorDay ?? d, daysInMonth(ny, nm));
  return `${ny}-${pad(nm)}-${pad(day)}`;
}

export function monthKeyOf(key: DateKey): string {
  return key.slice(0, 7);
}

export function startOfMonth(key: DateKey): DateKey {
  return `${key.slice(0, 7)}-01`;
}

export function endOfMonth(key: DateKey): DateKey {
  const [y, m] = key.split('-').map((p) => parseInt(p, 10));
  return `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`;
}

/** Monday-based week start. */
export function startOfWeek(key: DateKey): DateKey {
  const d = parseDateKey(key);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  return addDays(key, -dow);
}

export function daysBetween(from: DateKey, to: DateKey): number {
  const a = parseDateKey(from).getTime();
  const b = parseDateKey(to).getTime();
  return Math.round((b - a) / 86_400_000);
}

export function formatDate(key: DateKey): string {
  const d = parseDateKey(key);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatShortDate(key: DateKey): string {
  const d = parseDateKey(key);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

export function weekdayShort(key: DateKey): string {
  return DAYS_SHORT[parseDateKey(key).getDay()];
}

export function monthLabel(monthKey: string, withYear = false): string {
  const [y, m] = monthKey.split('-').map((p) => parseInt(p, 10));
  return withYear ? `${MONTHS_SHORT[m - 1]} ${y}` : MONTHS_SHORT[m - 1];
}

/** "Today", "Yesterday", "Mon, 3 Nov" or "3 Nov 2025" for older years. */
export function relativeDayLabel(key: DateKey, today: DateKey = todayKey()): string {
  if (key === today) return 'Today';
  if (key === addDays(today, -1)) return 'Yesterday';
  if (key === addDays(today, 1)) return 'Tomorrow';
  if (key.slice(0, 4) !== today.slice(0, 4)) return formatDate(key);
  return `${weekdayShort(key)}, ${formatShortDate(key)}`;
}

export function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return formatDate(toDateKey(d));
}

export const MONTH_NAMES_SHORT = MONTHS_SHORT;
