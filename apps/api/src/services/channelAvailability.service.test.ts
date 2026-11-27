import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ setting: vi.fn(), tenant: vi.fn(), marketplace: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { platformSetting: { findUnique: m.setting }, tenant: { findUnique: m.tenant } } }));
vi.mock("./productAccess.service", () => ({ getTenantProductFeatureAccess: m.marketplace }));
import { applyGlobalChannelFeatures, assertChannelAvailable, getEffectiveChannelAvailability, getGlobalChannelAvailability, parseChannelAvailability } from "./channelAvailability.service";
import { getTenantFeatures } from "./features.service";

beforeEach(() => {
  vi.resetAllMocks(); m.setting.mockResolvedValue(null);
  m.tenant.mockResolvedValue({ featuresEnabled: null, parentTenantId: null, subscriptions: [] }); m.marketplace.mockResolvedValue({});
});

describe("channel rollout intersection", () => {
  it("preserves supported legacy defaults but never advertises Telegram", async () => {
    expect(await getGlobalChannelAvailability()).toEqual({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null });
    expect(parseChannelAvailability('{"WHATSAPP":false}')).toMatchObject({ WHATSAPP: false, INSTAGRAM: true, TELEGRAM: false });
  });
  it.each(['{', '[]', 'null', '{"INSTAGRAM":"yes"}', '{"TELEGRAM":true}'])("fails closed for malformed saved configuration %s", raw => {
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
    m.setting.mockClear(); await expect(assertChannelAvailable("TELEGRAM", "tenant-a")).rejects.toMatchObject({ statusCode: 403 });
    expect(m.setting).not.toHaveBeenCalled();
  });
});
