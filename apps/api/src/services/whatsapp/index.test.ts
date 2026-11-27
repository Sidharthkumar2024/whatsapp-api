import { beforeEach, describe, expect, it, vi } from "vitest";

// T-005b: prove the factory picks the right provider based on the
// ProviderRoute row, and falls back to Meta in the no-row + unknown-key
// cases. We mock @nexaflow/db so the tests don't need a live Postgres.

const mocks = vi.hoisted(() => ({
  routeFindFirst: vi.fn(),
  healthGroupBy: vi.fn(),
  tenantFindUnique: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: mocks.tenantFindUnique },
    providerRoute: {
      findFirst: mocks.routeFindFirst,
    },
    providerHealthSample: {
      groupBy: mocks.healthGroupBy,
    },
  },
  WhatsAppProviderKey: {
    META: "META",
    GUPSHUP: "GUPSHUP",
    DIALOG_360: "DIALOG_360",
    TWILIO: "TWILIO",
    HAPTIK: "HAPTIK",
  },
  WhatsAppSendKind: { TEXT: "TEXT" },
}));

import { resetCircuitCache } from "../providerCircuit.service";
import { stampVerifiedMetaBusinessId } from "../../lib/metaDirectBilling";

describe("whatsapp factory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCircuitCache();
    // Default: no health samples → circuit closed → primary used. Failover
    // tests override this per-case.
    mocks.healthGroupBy.mockResolvedValue([]);
  });

  it("returns Meta when no selector is given", async () => {
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider();
    expect(provider.key).toBe("meta");
    expect(mocks.routeFindFirst).not.toHaveBeenCalled();
  });

  it("refuses a disabled rollout before selecting or sending through any provider", async () => {
    const { assertChannelAvailable } = await import("../channelAvailability.service");
    const { sendWhatsAppText } = await import("./index");
    vi.mocked(assertChannelAvailable).mockRejectedValueOnce(new Error("WhatsApp disabled"));
    await expect(sendWhatsAppText({ tenantId: "tenant1", phoneNumberId: "phone1", accessToken: "private-token", to: "15550000000", body: "Blocked" })).rejects.toThrow("WhatsApp disabled");
    expect(assertChannelAvailable).toHaveBeenCalledWith("WHATSAPP", "tenant1"); expect(mocks.routeFindFirst).not.toHaveBeenCalled();
  });

  it("pins the matched customer Meta credentials and preserves routing for other senders", async () => {
    const { resolveWhatsAppRoute } = await import("./index");
    mocks.tenantFindUnique.mockResolvedValue({
      metaBusinessId: stampVerifiedMetaBusinessId("1234"),
      wabaId: "waba1",
      wabaPhoneNumber: "phone1",
      wabaAccessToken: "customer-token",
    });
    mocks.routeFindFirst.mockResolvedValue({ providerKey: "GUPSHUP" });

    const selector = { tenantId: "tenant1", phoneNumberId: "phone1", accessToken: "customer-token" };
    const direct = await resolveWhatsAppRoute(selector);
    expect(direct.provider.key).toBe("meta");
    expect(direct.retryTarget).toBeNull();
    expect(mocks.tenantFindUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "tenant1" } }));
    expect(mocks.routeFindFirst).not.toHaveBeenCalled();

    const otherNumber = await resolveWhatsAppRoute({ ...selector, phoneNumberId: "phone2" });
    const otherToken = await resolveWhatsAppRoute({ ...selector, accessToken: "other-token" });
    expect(otherNumber.provider.key).toBe("gupshup");
    expect(otherToken.provider.key).toBe("gupshup");

    mocks.tenantFindUnique.mockResolvedValue({
      metaBusinessId: "1234",
      wabaId: "waba1",
      wabaPhoneNumber: "phone1",
      wabaAccessToken: "customer-token",
    });
    const legacy = await resolveWhatsAppRoute(selector);
    expect(legacy.provider.key).toBe("gupshup");
  });

  it("returns Meta when the tenant has no ProviderRoute row", async () => {
    mocks.routeFindFirst.mockResolvedValue(null);
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("meta");
    // We only look up the default route (no phoneNumberId given).
    expect(mocks.routeFindFirst).toHaveBeenCalledTimes(1);
  });

  it("matches a phone-scoped route before the default route", async () => {
    // First lookup (phone-scoped) wins — default lookup never runs.
    mocks.routeFindFirst.mockResolvedValueOnce({
      tenantId: "t1",
      phoneNumberId: "PN-123",
      providerKey: "META",
      isActive: true,
    });
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({
      tenantId: "t1",
      phoneNumberId: "PN-123",
    });
    expect(provider.key).toBe("meta");
    expect(mocks.routeFindFirst).toHaveBeenCalledTimes(1);
  });

  it("falls back to Meta when the routed providerKey has no registered adapter (defensive path — all 5 real enum values are registered today, so this simulates a future enum value added ahead of its adapter)", async () => {
    mocks.routeFindFirst.mockResolvedValue({
      tenantId: "t1",
      phoneNumberId: null,
      providerKey: "SOME_FUTURE_PROVIDER",
      isActive: true,
    });
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("meta");
  });

  it("returns the Gupshup adapter when the route picks it", async () => {
    mocks.routeFindFirst.mockResolvedValue({
      tenantId: "t1",
      phoneNumberId: null,
      providerKey: "GUPSHUP",
      isActive: true,
    });
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("gupshup");
  });

  it.each([
    ["DIALOG_360", "360dialog"],
    ["TWILIO", "twilio"],
    ["HAPTIK", "haptik"],
  ] as const)(
    "returns the %s adapter when the route picks it (Tier 4)",
    async (providerKey, expectedKey) => {
      mocks.routeFindFirst.mockResolvedValue({
        tenantId: "t1",
        phoneNumberId: null,
        providerKey,
        isActive: true,
      });
      const { getWhatsAppProvider } = await import("./index");
      const provider = await getWhatsAppProvider({ tenantId: "t1" });
      expect(provider.key).toBe(expectedKey);
    },
  );

  it("falls back to Meta when the ProviderRoute lookup throws", async () => {
    mocks.routeFindFirst.mockRejectedValue(new Error("db down"));
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("meta");
  });

  it("binds decrypted ProviderRoute.config into the adapter's ctx (T-005d)", async () => {
    // Stored config is plaintext JSON (decryptTokenIfNeeded passes legacy
    // plaintext through). Factory parses + binds it; the adapter then
    // reads ctx instead of process.env.
    mocks.routeFindFirst.mockResolvedValue({
      tenantId: "t1",
      phoneNumberId: null,
      providerKey: "GUPSHUP",
      isActive: true,
      config: JSON.stringify({
        apiKey: "sk_bound_test",
        appName: "BoundApp",
        source: "919999999999",
      }),
    });

    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("gupshup");

    const originalFetch = global.fetch;
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: "submitted", messageId: "x1" }), {
        status: 200,
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    // Wipe env so a regression that ignores ctx fails loudly.
    const env = { ...process.env };
    delete process.env.GUPSHUP_API_KEY;
    delete process.env.GUPSHUP_APP_NAME;
    delete process.env.GUPSHUP_SOURCE;

    try {
      await provider.sendText({
        phoneNumberId: "n/a",
        accessToken: "n/a",
        to: "919999999999",
        body: "bound",
      });
      const [, init] = fetchMock.mock.calls[0];
      expect((init?.headers as Record<string, string>).apikey).toBe(
        "sk_bound_test",
      );
      const form = new URLSearchParams(init?.body as string);
      expect(form.get("src.name")).toBe("BoundApp");
      expect(form.get("source")).toBe("919999999999");
    } finally {
      global.fetch = originalFetch;
      process.env = env;
    }
  });

  it("falls back to env-only adapter behaviour when route.config is malformed JSON", async () => {
    mocks.routeFindFirst.mockResolvedValue({
      tenantId: "t1",
      phoneNumberId: null,
      providerKey: "GUPSHUP",
      isActive: true,
      config: "{ not valid json :(",
    });
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    // Still returns Gupshup — config-parse failure doesn't demote the
    // provider; the adapter just falls through to env at send time.
    expect(provider.key).toBe("gupshup");
  });
});

// ---------------------------------------------------------------------------
// Health-based failover (provider smart-selection "Slice 2").
// ---------------------------------------------------------------------------
describe("whatsapp factory — health-based failover", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetCircuitCache();
    delete process.env.PROVIDER_FAILOVER_ENABLED;
    // Tight, deterministic thresholds for the tests.
    process.env.PROVIDER_CIRCUIT_MIN_SAMPLES = "10";
    process.env.PROVIDER_CIRCUIT_FAILURE_THRESHOLD = "0.5";
  });

  const primaryGupshupWithMetaFallback = {
    tenantId: "t1",
    phoneNumberId: null,
    providerKey: "GUPSHUP",
    isActive: true,
    config: null,
    fallbackProviderKey: "META",
    fallbackConfig: null,
  };

  it("stays on the primary while the circuit is closed (healthy samples)", async () => {
    mocks.routeFindFirst.mockResolvedValue(primaryGupshupWithMetaFallback);
    // 20 sends, 1 failure → 5% failure rate → closed.
    mocks.healthGroupBy.mockResolvedValue([
      { success: true, _count: { _all: 19 } },
      { success: false, _count: { _all: 1 } },
    ]);
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("gupshup");
  });

  it("fails over to the configured fallback when the primary circuit is open", async () => {
    mocks.routeFindFirst.mockResolvedValue(primaryGupshupWithMetaFallback);
    // 20 sends, 15 failures → 75% failure rate over ≥min samples → open.
    mocks.healthGroupBy.mockResolvedValue([
      { success: true, _count: { _all: 5 } },
      { success: false, _count: { _all: 15 } },
    ]);
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("meta");
  });

  it("does NOT fail over below the minimum sample volume, even at 100% failure", async () => {
    mocks.routeFindFirst.mockResolvedValue(primaryGupshupWithMetaFallback);
    // Only 3 samples, all failures — too little signal to trip.
    mocks.healthGroupBy.mockResolvedValue([
      { success: false, _count: { _all: 3 } },
    ]);
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("gupshup");
  });

  it("does NOT fail over when no fallback is configured, even with an open circuit", async () => {
    mocks.routeFindFirst.mockResolvedValue({
      ...primaryGupshupWithMetaFallback,
      fallbackProviderKey: null,
    });
    mocks.healthGroupBy.mockResolvedValue([
      { success: false, _count: { _all: 20 } },
    ]);
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("gupshup");
    // No fallback → the circuit is never even consulted.
    expect(mocks.healthGroupBy).not.toHaveBeenCalled();
  });

  it("respects the PROVIDER_FAILOVER_ENABLED=false kill switch", async () => {
    process.env.PROVIDER_FAILOVER_ENABLED = "false";
    mocks.routeFindFirst.mockResolvedValue(primaryGupshupWithMetaFallback);
    mocks.healthGroupBy.mockResolvedValue([
      { success: false, _count: { _all: 20 } },
    ]);
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    expect(provider.key).toBe("gupshup");
    expect(mocks.healthGroupBy).not.toHaveBeenCalled();
  });

  it("stays on the primary (fail-safe) when the health query throws", async () => {
    mocks.routeFindFirst.mockResolvedValue(primaryGupshupWithMetaFallback);
    mocks.healthGroupBy.mockRejectedValue(new Error("db down"));
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    // A telemetry failure must never *cause* a failover.
    expect(provider.key).toBe("gupshup");
  });

  it("does not fail over to an unregistered fallback provider key", async () => {
    mocks.routeFindFirst.mockResolvedValue({
      ...primaryGupshupWithMetaFallback,
      fallbackProviderKey: "SOME_FUTURE_PROVIDER",
    });
    mocks.healthGroupBy.mockResolvedValue([
      { success: false, _count: { _all: 20 } },
    ]);
    const { getWhatsAppProvider } = await import("./index");
    const provider = await getWhatsAppProvider({ tenantId: "t1" });
    // Fallback adapter missing → the guard skips failover, primary is used.
    expect(provider.key).toBe("gupshup");
  });
});

// These regression fixtures model an enabled channel rollout; dedicated rollout tests cover denial.
vi.mock("../channelAvailability.service", () => ({
  assertChannelAvailable: vi.fn(async () => {}), isChannelAvailable: vi.fn(async () => true),
  getEffectiveChannelAvailability: vi.fn(async () => ({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null })),
}));
