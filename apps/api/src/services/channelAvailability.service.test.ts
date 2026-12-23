import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ setting: vi.fn(), tenant: vi.fn(), active: vi.fn(), marketplace: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { platformSetting: { findUnique: m.setting }, tenant: { findUnique: m.tenant, findFirst: m.active } } }));
vi.mock("./productAccess.service", () => ({ getTenantProductFeatureAccess: m.marketplace }));
import { applyGlobalChannelFeatures, assertChannelAvailable, getEffectiveChannelAvailability, getConversationHistoryChannelAvailability, getGlobalChannelAvailability, parseChannelAvailability } from "./channelAvailability.service";
import { getTenantFeatures } from "./features.service";

beforeEach(() => {
  vi.resetAllMocks(); m.setting.mockResolvedValue(null); m.active.mockResolvedValue({ id: "tenant-a" });
  m.tenant.mockResolvedValue({ featuresEnabled: null, parentTenantId: null, subscriptions: [] }); m.marketplace.mockResolvedValue({});
});

describe("channel rollout intersection", () => {
  it("preserves supported legacy defaults but keeps Telegram off without explicit configuration", async () => {
    expect(await getGlobalChannelAvailability()).toEqual({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null });
    expect(parseChannelAvailability('{"WHATSAPP":false}')).toMatchObject({ WHATSAPP: false, INSTAGRAM: true, TELEGRAM: false });
  });
  it.each(['{', '[]', 'null', '{"INSTAGRAM":"yes"}', '{"SLACK":true}'])("fails closed for malformed saved configuration %s", raw => {
    expect(Object.values(parseChannelAvailability(raw))).not.toContain(true);
  });
  it("does not let marketplace grants reopen globally disabled or tenant-restricted channels", async () => {
    m.setting.mockResolvedValue({ channelAvailability: '{"INSTAGRAM":false}', updatedAt: new Date("2026-11-27T00:00:00Z") });
    m.tenant.mockResolvedValue({ featuresEnabled: '{"channelMessenger":false}', parentTenantId: null, subscriptions: [] });
    m.marketplace.mockResolvedValue({ channelInstagram: true, channelMessenger: true, channelWhatsApp: true });
    expect(await getTenantFeatures("tenant-a")).toMatchObject({ channelInstagram: false, channelMessenger: false, channelWhatsApp: true });
    expect((await getEffectiveChannelAvailability("tenant-a")).channels).toMatchObject({ INSTAGRAM: false, FACEBOOK: false, TELEGRAM: false });
    expect(m.tenant).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "tenant-a" } }));
  });
  it("fails closed on settings read failure and rejects unsupported channels before querying", async () => {
    m.setting.mockRejectedValue(new Error("Database unavailable"));
    const flags = { channelWhatsApp: true, channelInstagram: true, channelMessenger: true, channelWebchat: true };
    await applyGlobalChannelFeatures(flags); expect(Object.values(flags)).not.toContain(true);
    await expect(getGlobalChannelAvailability()).rejects.toThrow("Database unavailable");
    m.setting.mockClear(); await expect(assertChannelAvailable("SLACK", "tenant-a")).rejects.toMatchObject({ statusCode: 403 });
    expect(m.setting).not.toHaveBeenCalled();
  });
  it("retains saved history when only the plan disables the channel, without allowing send", async () => {
    m.tenant.mockResolvedValue({ featuresEnabled: null, parentTenantId: null, subscriptions: [{ plan: { partnerLevel: null, entitlements: { version: 1, channels: { INSTAGRAM: { enabled: false } } } } }] });
    expect((await getConversationHistoryChannelAvailability("tenant-a")).channels.INSTAGRAM).toBe(true);
    expect((await getEffectiveChannelAvailability("tenant-a")).channels.INSTAGRAM).toBe(false);
    await expect(assertChannelAvailable("INSTAGRAM", "tenant-a")).rejects.toMatchObject({ statusCode: 403 });
  });
  it("history still obeys global, marketplace, tenant and active-parent restrictions", async () => {
    m.setting.mockResolvedValue({ channelAvailability: '{"INSTAGRAM":false}', updatedAt: new Date() });
    m.marketplace.mockResolvedValue({ channelMessenger: false });
    m.tenant.mockResolvedValue({ featuresEnabled: '{"channelWebchat":false}', subscriptions: [], parentTenantId: null });
    expect((await getConversationHistoryChannelAvailability("tenant-a")).channels).toMatchObject({ INSTAGRAM: false, FACEBOOK: false, WEBCHAT: false });
    m.active.mockResolvedValue(null);
    expect(Object.values((await getConversationHistoryChannelAvailability("tenant-a")).channels)).not.toContain(true);
  });

});

it("requires explicit global, tenant and plan opt-in for new Telegram while preserving four legacy channels", async () => {
  m.setting.mockResolvedValue({ channelAvailability: '{"TELEGRAM":true}', updatedAt: new Date() });
  expect((await getEffectiveChannelAvailability("tenant-a")).channels.TELEGRAM).toBe(false);
  m.tenant.mockResolvedValue({ featuresEnabled: '{"channelTelegram":true}', parentTenantId: null, subscriptions: [] });
  expect((await getEffectiveChannelAvailability("tenant-a")).channels.TELEGRAM).toBe(false);
  m.tenant.mockResolvedValue({ featuresEnabled: '{"channelTelegram":true}', parentTenantId: null, subscriptions: [{ plan: { partnerLevel: null, entitlements: { version: 1, channels: { TELEGRAM: { enabled: true } } } } }] });
  expect((await getEffectiveChannelAvailability("tenant-a")).channels).toEqual({ WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: true });
});
