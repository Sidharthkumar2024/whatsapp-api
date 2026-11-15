import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ updateMany: vi.fn(), dispatch: vi.fn(), emit: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { contact: { updateMany: m.updateMany } } }));
vi.mock("./flow/flowTrigger.service", () => ({ dispatchFlowTriggers: m.dispatch }));
vi.mock("./webhook.service", () => ({ emitWebhookEvent: m.emit }));

import { detectInboundOptIn, handleInboundOptIn, isOptOutKeyword, optInSourceLabel, recordOptIn } from "./optIn.service";

beforeEach(() => {
  vi.clearAllMocks();
  m.updateMany.mockResolvedValue({ count: 1 });
});

describe("detectInboundOptIn", () => {
  it("finds START keywords, the widget marker and opt-in links", () => {
    expect(detectInboundOptIn(" start ")).toEqual({ source: "replied_start" });
    expect(detectInboundOptIn("शुरू करो")).toEqual({ source: "replied_start" });
    expect(detectInboundOptIn("Hi, I want the menu #optin-web")).toEqual({ source: "widget" });
    expect(detectInboundOptIn("Hello #optin-Diwali_Poster")).toEqual({ source: "link:diwali_poster" });
    expect(detectInboundOptIn("#optin")).toEqual({ source: "link" });
  });

  it("ignores ordinary messages and look-alikes", () => {
    expect(detectInboundOptIn("can we start tomorrow?")).toBeNull();
    expect(detectInboundOptIn("my email is a#optinb@x.test")).toBeNull();
    expect(detectInboundOptIn("")).toBeNull();
  });

  it("knows the opt-out keywords, including Hindi", () => {
    for (const k of ["stop", "UNSUBSCRIBE", "opt-out", "बंद करो"]) expect(isOptOutKeyword(k)).toBe(true);
    expect(isOptOutKeyword("stop by the shop")).toBe(false);
  });

  it("labels link references", () => {
    expect(optInSourceLabel("link:poster")).toBe("Opt-in link (poster)");
    expect(optInSourceLabel("widget")).toBe("Website chat button");
  });
});

describe("recordOptIn", () => {
  it("records a first message only once and never over an opt-out", async () => {
    await recordOptIn({ tenantId: "t1", contactId: "c1", source: "inbound_message" });
    expect(m.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", tenantId: "t1", optedOut: false, optedInAt: null },
      data: { optedInAt: expect.any(Date), optInSource: "inbound_message" },
    });
    expect(m.updateMany).toHaveBeenCalledTimes(1);
  });

  it("re-subscribes an opted-out contact on an explicit opt-in", async () => {
    const r = await recordOptIn({ tenantId: "t1", contactId: "c1", source: "replied_start" });
    expect(r).toEqual({ changed: true, resubscribed: true });
    expect(m.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: "c1", tenantId: "t1", optedOut: true },
      data: { optedOut: false, optedOutAt: null, optInSource: "replied_start" },
    });
  });

  it("updates the source when the contact was already subscribed", async () => {
    m.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    expect(await recordOptIn({ tenantId: "t1", contactId: "c1", source: "widget" })).toEqual({ changed: true, resubscribed: false });
    expect(m.updateMany.mock.calls[1][0].data).toMatchObject({ optInSource: "widget" });
  });
});

describe("handleInboundOptIn", () => {
  it("starts Opt-in chatbots and notifies webhooks only for explicit opt-ins", async () => {
    await handleInboundOptIn({ tenantId: "t1", contactId: "c1", text: "hello" });
    await new Promise((r) => setTimeout(r, 0));
    expect(m.dispatch).not.toHaveBeenCalled();
    expect(m.emit).not.toHaveBeenCalled();

    await handleInboundOptIn({ tenantId: "t1", contactId: "c1", text: "START" });
    await new Promise((r) => setTimeout(r, 0));
    expect(m.dispatch).toHaveBeenCalledWith(expect.objectContaining({ trigger: "opt_in", contactId: "c1" }));
    expect(m.emit).toHaveBeenCalledWith("t1", "CONTACT_OPTED_IN", expect.objectContaining({ source: "replied_start", resubscribed: true }));
  });

  it("never throws into message handling", async () => {
    m.updateMany.mockRejectedValueOnce(new Error("db down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(handleInboundOptIn({ tenantId: "t1", contactId: "c1", text: "START" })).resolves.toBeNull();
    warn.mockRestore();
  });
});
