/** Calendar days follow the browser zone, matching datetime-local scheduling. */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function localCalendarDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  return localDateKey(date) === value ? date : null;
}

export function addCalendarDays(value: string, count: number): string {
  const date = localCalendarDate(value);
  if (!date) return value;
  // setDate, rather than 24-hour milliseconds, keeps local days across DST.
  date.setDate(date.getDate() + count);
  return localDateKey(date);
}

export function scheduledDateKey(timestamp: string | null): string | null {
  if (!timestamp) return null;
  const date = new Date(timestamp);
  return Number.isFinite(date.getTime()) ? localDateKey(date) : null;
}

export function scheduleForCalendarDay(day: string, current: string, now = new Date()): string {
  const existingTime = /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})$/.exec(current)?.[1];
  let time = existingTime ?? "09:00";
  if (!existingTime && day === localDateKey(now)) {
    const nextHour = new Date(now);
    nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0);
    if (localDateKey(nextHour) === day) time = `${String(nextHour.getHours()).padStart(2, "0")}:00`;
  }
  return `${day}T${time}`;
}
