import { describe, expect, it } from "vitest";
import { peopleForService, staffSummary, weekProblem } from "./bookingStaff";

const closed = { open: false, ranges: [] };
const week = (monday: { open: boolean; ranges: Array<{ start: string; end: string }> }) => [closed, monday, closed, closed, closed, closed, closed];

describe("booking staff helpers", () => {
  it("summarises hours, services and capacity", () => {
    const names = new Map([["s1", "Haircut"]]);
    expect(staffSummary({ ownHours: false, serviceIds: [], capacity: 1 }, names)).toBe("Business hours · All services · 1 at a time");
    expect(staffSummary({ ownHours: true, serviceIds: ["s1"], capacity: 2 }, names)).toBe("Own hours · Haircut · 2 at a time");
    expect(staffSummary({ ownHours: true, serviceIds: ["s1", "s2"], capacity: 1 }, names)).toBe("Own hours · 2 services · 1 at a time");
  });

  it("finds the first problem in a week of hours", () => {
    expect(weekProblem(week({ open: true, ranges: [{ start: "09:00", end: "13:00" }, { start: "14:00", end: "18:00" }] }))).toBeNull();
    expect(weekProblem(week({ open: true, ranges: [] }))).toBe("Monday is open but has no hours.");
    expect(weekProblem(week({ open: true, ranges: [{ start: "18:00", end: "09:00" }] }))).toBe("Monday needs an end time after each start time.");
    expect(weekProblem(week({ open: true, ranges: [{ start: "12:00", end: "15:00" }, { start: "09:00", end: "13:00" }] }))).toBe("Monday hours overlap.");
  });

  it("lists people who take a service", () => {
    const staff = [{ id: "a", serviceIds: [] }, { id: "b", serviceIds: ["s2"] }];
    expect(peopleForService(staff, "s1").map((p) => p.id)).toEqual(["a"]);
    expect(peopleForService(staff, "s2").map((p) => p.id)).toEqual(["a", "b"]);
  });
});
