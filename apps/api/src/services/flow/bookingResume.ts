import { prisma } from "@nexaflow/db";
import { ApiError } from "@nexaflow/shared";
import type { FlowExecutionContext, FlowNode } from "./types";

/**
 * Replies to a BOOK_APPOINTMENT step. The step keeps its state in the run
 * variable `__booking`:
 *   choose  → the customer picks a time from the list (or types its number)
 *   confirm → the time is held; Confirm books it, Other time re-offers times
 * Two unusable replies in a row end on the gave_up output.
 */

export interface BookingState {
  stage: "choose" | "confirm";
  offers: Array<{ startsAt: string; label: string }>;
  serviceId: string | null;
  attempts: number;
  /** ADR-091: the step's fixed person; absent = anyone free. */
  staffUserId?: string;
  holdId?: string;
  startsAt?: string;
  label?: string;
}

const MAX_ATTEMPTS = 2;

/** Which offered time does a reply mean? Exported for tests. */
export function pickOffer(state: BookingState, reply: string): BookingState["offers"][number] | null {
  const text = reply.trim();
  if (text.startsWith("book:")) {
    const startsAt = text.slice(5);
    return state.offers.find((o) => o.startsAt === startsAt) ?? null;
  }
  if (/^\d{1,2}$/.test(text)) return state.offers[Number(text) - 1] ?? null;
  return state.offers.find((o) => o.label.toLowerCase() === text.toLowerCase()) ?? null;
}

/** Confirm or change? Buttons send ids; typed yes/no also work. Exported for tests. */
export function confirmChoice(reply: string): "confirm" | "change" | null {
  const text = reply.trim().toLowerCase();
  if (text === "book:confirm" || ["yes", "y", "confirm", "ok", "haan", "ha", "हाँ"].includes(text)) return "confirm";
  if (text === "book:change" || ["no", "n", "change", "other time", "nahi", "नहीं"].includes(text)) return "change";
  return null;
}

export interface WaitingBookingRun {
  id: string;
  flowId: string;
  currentNodeId: string | null;
  resumeAt: Date | null;
  context: string;
  trail: string;
}

export async function resumeBookingRun(args: {
  tenantId: string;
  contactId: string;
  conversationId: string;
  run: WaitingBookingRun;
  node: FlowNode;
  text: string;
  receivedAt: Date;
  execute: (runId: string) => Promise<void>;
}): Promise<boolean> {
  const { run, node, tenantId } = args;
  let vars: Record<string, unknown>;
  try {
    vars = JSON.parse(run.context) as Record<string, unknown>;
  } catch {
    return false;
  }
  const state = vars.__booking as BookingState | undefined;
  if (!state || !Array.isArray(state.offers)) return false;
  const trail = JSON.parse(run.trail) as unknown[];
  const at = args.receivedAt.toISOString();
  const where = { id: run.id, tenantId, status: "WAITING" as const, currentNodeId: run.currentNodeId, resumeAt: run.resumeAt, trail: run.trail };
  const ctx: FlowExecutionContext = {
    tenantId, flowId: run.flowId, runId: run.id, contactId: args.contactId, conversationId: args.conversationId, vars,
  };
  const nodes = await import("./nodes");
  const booking = await import("../booking.service");

  /** Stay on this step with a new state. Returns false if another reply won. */
  const stay = async (next: BookingState, note: Record<string, unknown>) => {
    trail.push({ nodeId: node.id, type: node.type, at, result: { waiting: true, ...note } });
    const claim = await prisma.flowRun.updateMany({
      where, data: { context: JSON.stringify({ ...vars, __booking: next, lastReplyText: args.text }), trail: JSON.stringify(trail) },
    });
    return claim.count > 0;
  };
  /** Leave the step through an output and continue the run. */
  const leave = async (output: string, nextNodeId: string | null, extra: Record<string, unknown>) => {
    trail.push({ nodeId: node.id, type: node.type, at, result: { outcome: output } });
    const nextVars = { ...vars, ...extra, __booking: undefined, bookingOutcome: output, waitingForReply: false, lastReplyText: args.text };
    const claim = await prisma.flowRun.updateMany({
      where,
      data: {
        status: nextNodeId ? "RUNNING" : "COMPLETED", currentNodeId: nextNodeId, resumeAt: null,
        context: JSON.stringify(nextVars), trail: JSON.stringify(trail), ...(nextNodeId ? {} : { completedAt: args.receivedAt }),
      },
    });
    if (claim.count && nextNodeId) void Promise.resolve().then(() => args.execute(run.id)).catch((err) => console.error("[flow-booking:execute]", err));
    return claim.count > 0;
  };
  /** Fresh free times; used after a conflict or "Other time". */
  const reoffer = async (intro: string, attempts: number) => {
    const days = Number(node.config?.days ?? 7) || 7;
    let person = state.staffUserId;
    let found = await booking.listFreeSlots(tenantId, { serviceId: state.serviceId, days, ...(person ? { staffUserId: person } : {}) });
    // The step's person stopped taking bookings: offer anyone free (ADR-091).
    if (person && !(found.staff ?? []).some((s) => s.userId === person)) {
      person = undefined;
      found = await booking.listFreeSlots(tenantId, { serviceId: state.serviceId, days });
    }
    const { slots } = found;
    if (slots.length === 0) return leave("no_time", node.branches?.no_time ?? null, {});
    const offers = slots.slice(0, 10).map((s) => ({ startsAt: s.startsAt, label: nodes.bookingSlotLabel(s.localDate, s.localTime) }));
    if (!(await stay({ stage: "choose", offers, serviceId: state.serviceId, attempts, ...(person ? { staffUserId: person } : {}) }, { reoffered: true }))) return false;
    await nodes.sendBookingTimes(node, ctx, offers, intro).catch((err) => console.error("[flow-booking:send]", err));
    return true;
  };
  const gaveUp = () => leave("gave_up", node.branches?.gave_up ?? null, {});

  if (state.stage === "choose") {
    const offer = pickOffer(state, args.text);
    if (!offer) {
      if (state.attempts + 1 >= MAX_ATTEMPTS) return gaveUp();
      return reoffer("Please pick one of these times.", state.attempts + 1);
    }
    let hold: { id: string; expiresAt: Date };
    const holdInput = { startsAt: new Date(offer.startsAt), serviceId: state.serviceId, contactId: args.contactId, flowRunId: run.id };
    try {
      hold = await booking.createBookingHold(tenantId, state.staffUserId ? { ...holdInput, staffUserId: state.staffUserId } : holdInput)
        .catch((err: unknown) => {
          // The step's person stopped taking bookings: anyone free (ADR-091).
          if (state.staffUserId && err instanceof ApiError && err.statusCode === 400) return booking.createBookingHold(tenantId, holdInput);
          throw err;
        });
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) return reoffer("Sorry, that time was just taken. Here are the free times now.", state.attempts);
      throw err;
    }
    const settings = await booking.getBookingSettings(tenantId);
    const ok = await stay({ ...state, stage: "confirm", holdId: hold.id, startsAt: offer.startsAt, label: offer.label }, { held: offer.startsAt });
    if (!ok) {
      await booking.releaseBookingHold(tenantId, hold.id);
      return false;
    }
    await nodes.sendBookingConfirm(node, ctx, offer.label, settings.holdMinutes).catch((err) => console.error("[flow-booking:send]", err));
    return true;
  }

  // stage === "confirm"
  const choice = confirmChoice(args.text);
  if (choice === "change" || (choice === null && pickOffer(state, args.text))) {
    if (state.holdId) await booking.releaseBookingHold(tenantId, state.holdId);
    return reoffer("No problem. Choose another time.", state.attempts);
  }
  if (choice !== "confirm" || !state.holdId) {
    if (state.attempts + 1 >= MAX_ATTEMPTS) {
      if (state.holdId) await booking.releaseBookingHold(tenantId, state.holdId);
      return gaveUp();
    }
    if (!(await stay({ ...state, attempts: state.attempts + 1 }, { unclear: true }))) return false;
    await nodes.sendBookingConfirm(node, ctx, state.label ?? "This time", (await booking.getBookingSettings(tenantId)).holdMinutes).catch(() => undefined);
    return true;
  }
  try {
    const appointment = await booking.confirmBookingHold(tenantId, { holdId: state.holdId, contactId: args.contactId });
    const settings = await booking.getBookingSettings(tenantId);
    const local = new Intl.DateTimeFormat("en-GB", { timeZone: settings.timezone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })
      .formatToParts(appointment.scheduledAt);
    const part = (t: string) => local.find((p) => p.type === t)?.value ?? "";
    const done = await leave("booked", node.branches?.booked ?? node.next ?? null, {
      appointmentId: appointment.id,
      appointment_day: `${part("weekday")} ${part("day")} ${part("month")}`,
      appointment_time: `${part("hour")}:${part("minute")}`,
      appointment_service: appointment.serviceName,
      // ADR-091: who the booking is with ("" without booking staff).
      appointment_staff: appointment.staffName ?? "",
    });
    if (done && appointment.staffUserId) {
      const { createNotification } = await import("../notification.service");
      void createNotification({
        tenantId, userId: appointment.staffUserId, type: "APPOINTMENT_ASSIGNED",
        title: `New appointment: ${appointment.serviceName}`, body: "Booked in a WhatsApp chat", linkUrl: "/agent/appointments",
      }).catch(() => undefined);
    }
    if (done) {
      const { emitWebhookEvent } = await import("../webhook.service");
      void emitWebhookEvent(tenantId, "APPOINTMENT_BOOKED", {
        appointmentId: appointment.id, contactId: args.contactId, serviceId: appointment.serviceId,
        serviceName: appointment.serviceName, scheduledAt: appointment.scheduledAt.toISOString(), source: "WHATSAPP_FLOW",
        // ADR-091: who the booking is with.
        staffUserId: appointment.staffUserId ?? null, staffName: appointment.staffName ?? null,
      });
    }
    return done;
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 409) return reoffer("Sorry, that time is no longer free. Here are the free times now.", state.attempts);
    throw err;
  }
}
