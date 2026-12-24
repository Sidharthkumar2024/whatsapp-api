import { describe, expect, it } from "vitest";
import { applyPlanChannelFeatures, intersectWhatsAppPlanLimit, parsePlanEntitlements, planEntitlementsRevision, planEntitlementsSchema } from "./planEntitlements.service";

describe("supported plan entitlements", () => {
  it("retains the legacy null policy and explicit unlimited caps", () => {
    expect(parsePlanEntitlements(null)).toBeNull();
    expect(parsePlanEntitlements(undefined)).toBeNull();
    expect(intersectWhatsAppPlanLimit(null, null)).toBeNull();
    const policy = parsePlanEntitlements({ version: 1, channels: { WHATSAPP: { connectionLimit: null } } });
    expect(intersectWhatsAppPlanLimit(5, policy)).toBe(5);
  });
  it.each([{}, { version: 2 }, { version: 1, channels: { SLACK: { enabled: true } } }, { version: 1, channels: { WEBCHAT: { connectionLimit: 2 } } }, { version: 1, integrations: { allowedTypes: ["UNKNOWN_CRM"] } }, { version: 1, integrations: { allowedTypes: ["SHOPIFY", "SHOPIFY"] } }, { version: 1, channels: { INSTAGRAM: { connectionLimit: -1 } } }])("fails closed for unsupported or corrupt policy %j", value => {
    expect(() => parsePlanEntitlements(value)).toThrow();
    expect(planEntitlementsSchema.safeParse(value).success).toBe(false);
  });
  it("intersects enabled flags without overriding existing product/global restrictions", () => {
    const flags = { channelWhatsApp: true, channelInstagram: true, channelMessenger: false, channelWebchat: true };
    applyPlanChannelFeatures(flags, parsePlanEntitlements({ version: 1, channels: { WHATSAPP: { enabled: false }, FACEBOOK: { enabled: true }, WEBCHAT: { enabled: false } } }));
    expect(flags).toEqual({ channelWhatsApp: false, channelInstagram: true, channelMessenger: false, channelWebchat: false, channelTelegram: false });
  });
  it("uses the stricter WhatsApp cap and distinguishes zero from legacy", () => {
    const policy = parsePlanEntitlements({ version: 1, channels: { WHATSAPP: { connectionLimit: 2 } } });
    expect(intersectWhatsAppPlanLimit(5, policy)).toBe(2);
    expect(intersectWhatsAppPlanLimit(1, policy)).toBe(1);
    expect(intersectWhatsAppPlanLimit(null, policy)).toBe(2);
    expect(intersectWhatsAppPlanLimit(5, parsePlanEntitlements({ version: 1, channels: { WHATSAPP: { connectionLimit: 0 } } }))).toBe(0);
  });
  it("hashes equivalent object/allowlist order equally, but detects an empty or changed policy", () => {
    const a = { version: 1, channels: { INSTAGRAM: { enabled: true, connectionLimit: 1 } }, integrations: { allowedTypes: ["SHOPIFY", "GOOGLE_SHEETS"] } };
    const b = { integrations: { allowedTypes: ["GOOGLE_SHEETS", "SHOPIFY"] }, channels: { INSTAGRAM: { connectionLimit: 1, enabled: true } }, version: 1 };
    expect(planEntitlementsRevision(a)).toBe(planEntitlementsRevision(b));
    expect(planEntitlementsRevision(a)).not.toBe(planEntitlementsRevision(null));
    expect(planEntitlementsRevision(a)).not.toBe(planEntitlementsRevision({ ...a, version: 2 }));
  });
});
