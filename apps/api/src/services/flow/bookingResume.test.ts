import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  updateMany: vi.fn(),
  sendTimes: vi.fn(),
  sendConfirm: vi.fn(),
  listFreeSlots: vi.fn(),
  createHold: vi.fn(),
  releaseHold: vi.fn(),
  confirmHold: vi.fn(),
  settings: vi.fn(),
  webhook: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({ prisma: { flowRun: { updateMany: m.updateMany } } }));
vi.mock("./nodes", () => ({
  sendBookingTimes: m.sendTimes,
  sendBookingConfirm: m.sendConfirm,
  bookingSlotLabel: (d: string, t: string) => `${d} ${t}`,
}));
vi.mock("../booking.service", () => ({
  listFreeSlots: m.listFreeSlots,
  createBookingHold: m.createHold,
  releaseBookingHold: m.releaseHold,
  confirmBookingHold: m.confirmHold,
  getBookingSettings: m.settings,
}));
vi.mock("../webhook.service", () => ({ emitWebhookEvent: m.webhook }));
vi.mock("../notification.service", () => ({ createNotification: m.notify }));

import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { confirmChoice, pickOffer, resumeBookingRun, type BookingState } from "./bookingResume";
import type { FlowNode } from "./types";

const offers = [
  { startsAt: "2026-11-16T03:30:00.000Z", label: "Mon 16 Nov, 09:00" },
  { startsAt: "2026-11-16T04:00:00.000Z", label: "Mon 16 Nov, 09:30" },
];
const node: FlowNode = { id: "b", type: "BOOK_APPOINTMENT", config: { days: 7 }, branches: { booked: "thanks", no_time: "sorry", gave_up: "human" } };
const runWith = (state: BookingState) => ({
  id: "run1", flowId: "f1", currentNodeId: "b", resumeAt: null,
  context: JSON.stringify({ __booking: state }), trail: JSON.stringify([{ nodeId: "b", result: { waiting: true } }]),
});
const base = { tenantId: "t1", contactId: "c1", conversationId: "v1", node, receivedAt: new Date("2026-11-15T10:00:00Z") };
const choose: BookingState = { stage: "choose", offers, serviceId: "s1", attempts: 0 };
const lastData = () => m.updateMany.mock.calls.at(-1)?.[0].data;

beforeEach(() => {
  vi.clearAllMocks();
  m.updateMany.mockResolvedValue({ count: 1 });
  m.sendTimes.mockResolvedValue({});
  m.sendConfirm.mockResolvedValue({});
  m.settings.mockResolvedValue({ holdMinutes: 10, timezone: "Asia/Kolkata" });
  m.listFreeSlots.mockResolvedValue({ slots: [{ startsAt: "2026-11-16T05:00:00.000Z", localDate: "2026-11-16", localTime: "10:30" }] });
});

describe("reply parsing", () => {
  it("maps list ids, numbers and labels to offers", () => {
    expect(pickOffer(choose, `book:${offers[1].startsAt}`)).toBe(offers[1]);
    expect(pickOffer(choose, "1")).toBe(offers[0]);
    expect(pickOffer(choose, "mon 16 nov, 09:30")).toBe(offers[1]);
    expect(pickOffer(choose, "book:2030-01-01T00:00:00.000Z")).toBeNull();
    expect(pickOffer(choose, "tomorrow")).toBeNull();
  });
  it("understands confirm and change", () => {
    expect(confirmChoice("book:confirm")).toBe("confirm");
    expect(confirmChoice("Yes")).toBe("confirm");
    expect(confirmChoice("book:change")).toBe("change");
    expect(confirmChoice("maybe")).toBeNull();
  });
});

describe("resumeBookingRun", () => {
  it("holds the picked time and asks to confirm", async () => {
    m.createHold.mockResolvedValue({ id: "h1", expiresAt: new Date() });
    await expect(resumeBookingRun({ ...base, run: runWith(choose), text: `book:${offers[0].startsAt}`, execute: vi.fn() })).resolves.toBe(true);
    expect(m.createHold).toHaveBeenCalledWith("t1", expect.objectContaining({ serviceId: "s1", contactId: "c1", flowRunId: "run1" }));
    expect(JSON.parse(lastData().context).__booking).toMatchObject({ stage: "confirm", holdId: "h1" });
    expect(lastData().status).toBeUndefined();
    expect(m.sendConfirm).toHaveBeenCalledWith(node, expect.objectContaining({ tenantId: "t1" }), offers[0].label, 10);
  });

  it("re-offers fresh times when the picked one was just taken", async () => {
    m.createHold.mockRejectedValue(new ApiError(ErrorCodes.CONFLICT, 409, "taken"));
    await resumeBookingRun({ ...base, run: runWith(choose), text: "1", execute: vi.fn() });
    expect(m.listFreeSlots).toHaveBeenCalledWith("t1", { serviceId: "s1", days: 7 });
    expect(m.sendTimes).toHaveBeenCalledWith(node, expect.anything(), [{ startsAt: "2026-11-16T05:00:00.000Z", label: "2026-11-16 10:30" }], expect.stringMatching(/taken/));
  });

  it("books on confirm and continues on the booked output", async () => {
    m.confirmHold.mockResolvedValue({ id: "a1", scheduledAt: new Date("2026-11-16T03:30:00Z"), durationMinutes: 30, serviceId: "s1", serviceName: "Consultation" });
    const execute = vi.fn().mockResolvedValue(undefined);
    const state: BookingState = { ...choose, stage: "confirm", holdId: "h1", startsAt: offers[0].startsAt, label: offers[0].label };
    await resumeBookingRun({ ...base, run: runWith(state), text: "book:confirm", execute });
    expect(m.confirmHold).toHaveBeenCalledWith("t1", { holdId: "h1", contactId: "c1" });
    expect(lastData()).toMatchObject({ status: "RUNNING", currentNodeId: "thanks" });
    expect(JSON.parse(lastData().context)).toMatchObject({ appointmentId: "a1", appointment_time: "09:00", appointment_service: "Consultation", bookingOutcome: "booked" });
    expect(execute).toHaveBeenCalledWith("run1");
    expect(m.webhook).toHaveBeenCalledWith("t1", "APPOINTMENT_BOOKED", expect.objectContaining({ source: "WHATSAPP_FLOW" }));
  });

  it("releases the hold for another time, and gives up after two unclear replies", async () => {
    const confirming: BookingState = { ...choose, stage: "confirm", holdId: "h1", label: offers[0].label };
    await resumeBookingRun({ ...base, run: runWith(confirming), text: "book:change", execute: vi.fn() });
    expect(m.releaseHold).toHaveBeenCalledWith("t1", "h1");
    expect(m.sendTimes).toHaveBeenCalled();

    m.releaseHold.mockClear();
    await resumeBookingRun({ ...base, run: runWith({ ...confirming, attempts: 1 }), text: "what?", execute: vi.fn() });
    expect(m.releaseHold).toHaveBeenCalledWith("t1", "h1");
    expect(lastData()).toMatchObject({ currentNodeId: "human", status: "RUNNING" });
  });

  it("ends on no time when nothing is free any more", async () => {
    m.listFreeSlots.mockResolvedValue({ slots: [] });
    await resumeBookingRun({ ...base, run: runWith(choose), text: "nonsense", execute: vi.fn() });
    expect(lastData()).toMatchObject({ currentNodeId: "sorry" });
  });

  it("does nothing when another reply already moved the run", async () => {
    m.updateMany.mockResolvedValue({ count: 0 });
    m.createHold.mockResolvedValue({ id: "h2", expiresAt: new Date() });
    await expect(resumeBookingRun({ ...base, run: runWith(choose), text: "1", execute: vi.fn() })).resolves.toBe(false);
    expect(m.releaseHold).toHaveBeenCalledWith("t1", "h2");
    expect(m.sendConfirm).not.toHaveBeenCalled();
  });
});

describe("a step's fixed person (ADR-091)", () => {
  const withPerson: BookingState = { ...choose, staffUserId: "ua" };

  it("holds with the person, or with anyone free once they stop taking bookings", async () => {
    m.createHold
      .mockRejectedValueOnce(new ApiError(ErrorCodes.BAD_REQUEST, 400, "That person doesn't take bookings."))
      .mockResolvedValueOnce({ id: "h3", expiresAt: new Date() });
    await resumeBookingRun({ ...base, run: runWith(withPerson), text: "1", execute: vi.fn() });
    expect(m.createHold).toHaveBeenNthCalledWith(1, "t1", expect.objectContaining({ staffUserId: "ua", serviceId: "s1" }));
    expect(m.createHold.mock.calls[1][1]).not.toHaveProperty("staffUserId");
    expect(JSON.parse(lastData().context).__booking).toMatchObject({ stage: "confirm", holdId: "h3" });
  });

  it("re-offers the person's times while they take bookings, then anyone's", async () => {
    const confirming: BookingState = { ...withPerson, stage: "confirm", holdId: "h3" };
    m.listFreeSlots.mockResolvedValueOnce({ slots: [{ startsAt: "2026-11-16T05:00:00.000Z", localDate: "2026-11-16", localTime: "10:30" }], staff: [{ userId: "ua" }] });
    await resumeBookingRun({ ...base, run: runWith(confirming), text: "book:change", execute: vi.fn() });
    expect(m.listFreeSlots).toHaveBeenLastCalledWith("t1", { serviceId: "s1", days: 7, staffUserId: "ua" });
    expect(JSON.parse(lastData().context).__booking).toMatchObject({ stage: "choose", staffUserId: "ua" });

    m.listFreeSlots.mockResolvedValueOnce({ slots: [], staff: [] });
    await resumeBookingRun({ ...base, run: runWith(confirming), text: "book:change", execute: vi.fn() });
    expect(m.listFreeSlots).toHaveBeenLastCalledWith("t1", { serviceId: "s1", days: 7 });
    expect(JSON.parse(lastData().context).__booking).not.toHaveProperty("staffUserId");
  });

  it("names the person in the variables, the webhook and a notification", async () => {
    m.notify.mockResolvedValue({});
    m.confirmHold.mockResolvedValue({
      id: "a1", scheduledAt: new Date("2026-11-16T03:30:00Z"), durationMinutes: 30, serviceId: "s1", serviceName: "Consultation",
      staffUserId: "ub", staffName: "Dr Ben",
    });
    const state: BookingState = { ...choose, stage: "confirm", holdId: "h1", startsAt: offers[0].startsAt, label: offers[0].label };
    await resumeBookingRun({ ...base, run: runWith(state), text: "book:confirm", execute: vi.fn().mockResolvedValue(undefined) });
    expect(JSON.parse(lastData().context)).toMatchObject({ appointment_staff: "Dr Ben" });
    expect(m.webhook).toHaveBeenCalledWith("t1", "APPOINTMENT_BOOKED", expect.objectContaining({ staffUserId: "ub", staffName: "Dr Ben" }));
    await vi.waitFor(() => expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", userId: "ub", type: "APPOINTMENT_ASSIGNED" })));
  });
});
