// Month calendar maths on plain "YYYY-MM-DD" dates (no time zones involved):
// the grid starts on the Monday on or before the 1st and runs whole weeks
// until the month ends, so it is 4 to 6 weeks long.

const DAY_MS = 86_400_000;

function toUtc(date: string) {
  return Date.parse(`${date}T00:00:00Z`);
}

function fromUtc(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** First day of the month that holds `date`. */
export function monthStart(date: string) {
  return `${date.slice(0, 7)}-01`;
}

/** First day of the month `delta` months away. */
export function shiftMonth(month: string, delta: number) {
  const d = new Date(toUtc(monthStart(month)));
  d.setUTCMonth(d.getUTCMonth() + delta);
  return fromUtc(d.getTime());
}

export interface MonthGrid {
  /** First day shown (a Monday). */
  start: string;
  /** Every day shown, in order; a multiple of 7. */
  days: string[];
}

export function monthGrid(month: string): MonthGrid {
  const first = toUtc(monthStart(month));
  const firstDate = new Date(first);
  const daysInMonth = new Date(Date.UTC(firstDate.getUTCFullYear(), firstDate.getUTCMonth() + 1, 0)).getUTCDate();
  const offset = (firstDate.getUTCDay() + 6) % 7; // Monday = 0
  const length = Math.ceil((offset + daysInMonth) / 7) * 7;
  const start = first - offset * DAY_MS;
  return { start: fromUtc(start), days: Array.from({ length }, (_, i) => fromUtc(start + i * DAY_MS)) };
}

/** True when `date` falls inside the month that starts at `month`. */
export function inMonth(date: string, month: string) {
  return date.slice(0, 7) === month.slice(0, 7);
}
