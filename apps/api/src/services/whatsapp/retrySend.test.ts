import { beforeEach, describe, expect, it, vi } from "vitest";

// In-send provider retry: when the primary fails in a way that proves the
// message was never accepted, the send is immediately re-attempted on the
// route's configured fallback. These tests drive the factory end-to-end with
// controllable adapters, so they cover the wiring (`routedSend`) rather than
// the classifier, which is unit-tested in retry.test.ts.

const mocks = vi.hoisted(() => ({
  routeFindFirst: vi.fn(),
  healthGroupBy: vi.fn(),
  recordSample: vi.fn(),
  metaSendText: vi.fn(),
  gupshupSendText: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    providerRoute: { findFirst: mocks.routeFindFirst },
    providerHealthSample: { groupBy: mocks.healthGroupBy },
  },
  WhatsAppProviderKey: {
    META: "META",
    GUPSHUP: "GUPSHUP",
    DIALOG_360: "DIALOG_360",
    TWILIO: "TWILIO",
    HAPTIK: "HAPTIK",
  },
  WhatsAppSendKind: { TEXT: "TEXT", TEMPLATE: "TEMPLATE" },
}));

vi.mock("../providerRouter.service", () => ({
  recordSample: mocks.recordSample,
}));

vi.mock("./providers/meta", () => ({
  metaProvider: {
    key: "meta",
    supportsMedia: true,
    sendText: mocks.metaSendText,
  },
}));

vi.mock("./providers/gupshup", () => ({
  gupshupProvider: {
    key: "gupshup",
    supportsMedia: true,
    sendText: mocks.gupshupSendText,
  },
}));

/** A route with Meta primary and Gupshup fallback — the only shape in which
 *  an in-send retry is ever allowed. */
const ROUTE_WITH_FALLBACK = {
  tenantId: "t1",
  phoneNumberId: null,
  providerKey: "META",
  isActive: true,
  config: null,
  fallbackProviderKey: "GUPSHUP",
  fallbackConfig: null,
};

/** HTTP 503 — the provider refused outright, so the send definitely did not
 *  happen. The canonical retryable failure. */
function unsentError() {
  return Object.assign(new Error("Service Unavailable"), { statusCode: 503 });
}

async function sendText(args: Record<string, unknown> = {}) {
  const { sendWhatsAppText } = await import("./index");
  return sendWhatsAppText({
    tenantId: "t1",
    to: "+15550001111",
    body: "hi",
    ...args,
  } as never);
}

beforeEach(async () => {
  vi.clearAllMocks();
  const { resetCircuitCache } = await import("../providerCircuit.service");
  resetCircuitCache();
  // Default: no health samples → circuit closed → primary is chosen.
  mocks.healthGroupBy.mockResolvedValue([]);
  mocks.metaSendText.mockResolvedValue({ providerMessageId: "wamid.meta" });
  mocks.gupshupSendText.mockResolvedValue({ providerMessageId: "wamid.gup" });
});

describe("in-send retry — happy paths", () => {
  it("does not touch the fallback when the primary succeeds", async () => {
    mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
    await expect(sendText()).resolves.toBe("wamid.meta");
    expect(mocks.gupshupSendText).not.toHaveBeenCalled();
  });

  it("re-attempts on the fallback and returns ITS message id when the primary fails unsent", async () => {
    mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
    mocks.metaSendText.mockRejectedValue(unsentError());
    await expect(sendText()).resolves.toBe("wamid.gup");
    expect(mocks.metaSendText).toHaveBeenCalledTimes(1);
    expect(mocks.gupshupSendText).toHaveBeenCalledTimes(1);
  });

  it("passes the same message payload to the fallback", async () => {
    mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
    mocks.metaSendText.mockRejectedValue(unsentError());
    await sendText({ body: "exact text", to: "+15559998888" });
    expect(mocks.gupshupSendText).toHaveBeenCalledWith(
      expect.objectContaining({ body: "exact text", to: "+15559998888" }),
    );
  });
});

describe("in-send retry — the duplicate-message guard", () => {
  it("does NOT retry a 502 (adapters throw it after the provider accepted the message)", async () => {
    mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
    mocks.metaSendText.mockRejectedValue(
      Object.assign(new Error("No message id returned"), { statusCode: 502 }),
    );
    await expect(sendText()).rejects.toThrow("No message id returned");
    expect(mocks.gupshupSendText).not.toHaveBeenCalled();
  });

  it("does NOT retry a 400 (bad message — the fallback would fail identically)", async () => {
    mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
    mocks.metaSendText.mockRejectedValue(
      Object.assign(new Error("Invalid phone number"), { statusCode: 400 }),
    );
    await expect(sendText()).rejects.toThrow("Invalid phone number");
    expect(mocks.gupshupSendText).not.toHaveBeenCalled();
  });

  it("does NOT retry when the route configures no fallback", async () => {
    mocks.routeFindFirst.mockResolvedValue({
      ...ROUTE_WITH_FALLBACK,
      fallbackProviderKey: null,
    });
    mocks.metaSendText.mockRejectedValue(unsentError());
    await expect(sendText()).rejects.toThrow("Service Unavailable");
    expect(mocks.gupshupSendText).not.toHaveBeenCalled();
  });

  it("does NOT retry back onto the primary when the circuit already failed over to the fallback", async () => {
    mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
    // Primary's circuit is open → Gupshup becomes the primary for this send.
    mocks.healthGroupBy.mockResolvedValue([
      { success: false, _count: { _all: 20 } },
    ]);
    mocks.gupshupSendText.mockRejectedValue(unsentError());
    await expect(sendText()).rejects.toThrow("Service Unavailable");
    // Meta is known-unhealthy; retrying onto it would be pointless.
    expect(mocks.metaSendText).not.toHaveBeenCalled();
    expect(mocks.gupshupSendText).toHaveBeenCalledTimes(1);
  });
});

describe("in-send retry — when the fallback also fails", () => {
  it("surfaces the PRIMARY's error, not the fallback's", async () => {
    mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
    mocks.metaSendText.mockRejectedValue(unsentError());
    mocks.gupshupSendText.mockRejectedValue(
      new Error("gupshup credentials missing"),
    );
    // The tenant's configured path is Meta; that is the error worth debugging.
    await expect(sendText()).rejects.toThrow("Service Unavailable");
  });
});

describe("in-send retry — health telemetry", () => {
  it("records a sample for BOTH attempts so a degrading primary still trips its circuit", async () => {
    mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
    mocks.metaSendText.mockRejectedValue(unsentError());
    await sendText();
    const sampled = mocks.recordSample.mock.calls.map(([s]) => ({
      providerKey: s.providerKey,
      success: s.success,
    }));
    expect(sampled).toEqual(
      expect.arrayContaining([
        { providerKey: "META", success: false },
        { providerKey: "GUPSHUP", success: true },
      ]),
    );
  });

  it("attributes the retry's sample to the fallback provider, never the primary", async () => {
    mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
    mocks.metaSendText.mockRejectedValue(unsentError());
    mocks.gupshupSendText.mockRejectedValue(unsentError());
    await expect(sendText()).rejects.toThrow();
    const failures = mocks.recordSample.mock.calls
      .map(([s]) => s)
      .filter((s) => !s.success);
    expect(failures).toHaveLength(2);
    expect(failures.map((s) => s.providerKey)).toEqual(["META", "GUPSHUP"]);
  });
});

describe("in-send retry — kill switch", () => {
  it("PROVIDER_FAILOVER_ENABLED=false disables the retry entirely", async () => {
    const prev = process.env.PROVIDER_FAILOVER_ENABLED;
    process.env.PROVIDER_FAILOVER_ENABLED = "false";
    try {
      mocks.routeFindFirst.mockResolvedValue(ROUTE_WITH_FALLBACK);
      mocks.metaSendText.mockRejectedValue(unsentError());
      await expect(sendText()).rejects.toThrow("Service Unavailable");
      expect(mocks.gupshupSendText).not.toHaveBeenCalled();
    } finally {
      if (prev === undefined) delete process.env.PROVIDER_FAILOVER_ENABLED;
      else process.env.PROVIDER_FAILOVER_ENABLED = prev;
    }
  });
});

// These regression fixtures model an enabled channel rollout; dedicated rollout tests cover denial.
vi.mock("../channelAvailability.service", () => ({
  assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true),
  getEffectiveChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
}));
