// Booking links: the public booking page narrowed to one service and/or one
// person through `?service=` and `?person=`. Everything shown is already
// public; the API still checks every choice when the booking is made.

export interface LinkService { id: string }
export interface LinkPerson { id: string; serviceIds: string[] }

export interface BookingLinkChoice { service?: string | null; person?: string | null }

export interface AppliedBookingLink<S extends LinkService, P extends LinkPerson> {
  services: S[];
  staff: P[];
  /** Person fixed by the link ("" = anyone). */
  personId: string;
  /** True when the link asked for a service or person that is no longer offered. */
  stale: boolean;
}

const doesService = (person: LinkPerson, serviceId: string) => person.serviceIds.length === 0 || person.serviceIds.includes(serviceId);

export function readBookingLink(search: string): BookingLinkChoice {
  const params = new URLSearchParams(search);
  const clean = (value: string | null) => (value && /^[a-z0-9]{1,40}$/i.test(value) ? value : null);
  return { service: clean(params.get("service")), person: clean(params.get("person")) };
}

export function applyBookingLink<S extends LinkService, P extends LinkPerson>(
  services: S[], staff: P[], choice: BookingLinkChoice,
): AppliedBookingLink<S, P> {
  let stale = false;
  let shownServices = services;
  let shownStaff = staff;
  let personId = "";

  if (choice.person) {
    const person = staff.find((p) => p.id === choice.person);
    if (person) {
      shownStaff = [person];
      personId = person.id;
      shownServices = services.filter((s) => doesService(person, s.id));
    } else {
      stale = true;
    }
  }
  if (choice.service) {
    const service = shownServices.find((s) => s.id === choice.service);
    if (service) {
      shownServices = [service];
      if (!personId) shownStaff = staff.filter((p) => doesService(p, service.id));
    } else {
      stale = true;
    }
  }
  // Never leave the page empty because of an old link.
  if (shownServices.length === 0) return { services, staff, personId: "", stale: true };
  return { services: shownServices, staff: shownStaff, personId, stale };
}

export function bookingLinkUrl(origin: string, tenantId: string, choice: BookingLinkChoice = {}) {
  const query = new URLSearchParams();
  if (choice.service) query.set("service", choice.service);
  if (choice.person) query.set("person", choice.person);
  const tail = query.toString();
  return `${origin}/book/${encodeURIComponent(tenantId)}${tail ? `?${tail}` : ""}`;
}
