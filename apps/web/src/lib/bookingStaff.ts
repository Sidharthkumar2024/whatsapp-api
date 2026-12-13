// Pure helpers for booking staff (ADR-091), shared by the Booking staff
// dialog and the public booking page.

export interface WeeklyHours { open: boolean; ranges: ReadonlyArray<{ start: string; end: string }> }

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Short summary for one person, e.g. "Own hours · 2 services · 1 at a time". */
export function staffSummary(
  person: { ownHours: boolean; serviceIds: readonly string[]; capacity: number },
  serviceNames: ReadonlyMap<string, string>,
): string {
  const services = person.serviceIds.length === 0 ? "All services"
    : person.serviceIds.length === 1 ? serviceNames.get(person.serviceIds[0]) ?? "1 service"
      : `${person.serviceIds.length} services`;
  return `${person.ownHours ? "Own hours" : "Business hours"} · ${services} · ${person.capacity} at a time`;
}

/** First problem with a week of hours, or null. Mirrors the server's rules. */
export function weekProblem(weekly: readonly WeeklyHours[]): string | null {
  for (const [index, day] of weekly.entries()) {
    if (!day.open) continue;
    const ranges = [...day.ranges].sort((a, b) => a.start.localeCompare(b.start));
    if (ranges.length === 0) return `${DAYS[index]} is open but has no hours.`;
    if (ranges.some(({ start, end }) => !start || !end || start >= end)) return `${DAYS[index]} needs an end time after each start time.`;
    if (ranges.some(({ start }, i) => i > 0 && start < ranges[i - 1].end)) return `${DAYS[index]} hours overlap.`;
  }
  return null;
}

/** People who take this service (an empty list of services means every service). */
export function peopleForService<T extends { serviceIds: readonly string[] }>(staff: readonly T[], serviceId: string): T[] {
  return staff.filter((person) => person.serviceIds.length === 0 || person.serviceIds.includes(serviceId));
}
