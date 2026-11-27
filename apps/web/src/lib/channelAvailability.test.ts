import { describe, expect, it } from "vitest";
import { channelRouteEnabled, enabledChannels } from "./channelAvailability";

describe("effective channel navigation", () => {
  it("preserves older supported channels and never adds Telegram", () => {
    expect(enabledChannels({})).toEqual(["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT"]);
    expect(enabledChannels({ channelWhatsApp: false, channelInstagram: false, channelMessenger: false, channelWebchat: false })).toEqual([]);
  });
  it("keeps Facebook comment tools available while Instagram is disabled", () => {
    expect(channelRouteEnabled({ channelInstagram: false, channelMessenger: true }, "/instagram")).toBe(true);
    expect(channelRouteEnabled({ channelInstagram: false, channelMessenger: false }, "/instagram")).toBe(false);
  });
  it("hides channel-specific settings while leaving the shared Inbox and commerce available", () => {
    const flags = { channelWhatsApp: false, channelWebchat: false };
    for (const route of ["/whatsapp-settings", "/whatsapp-numbers", "/dashboard/templates", "/canned-replies", "/webchat"]) expect(channelRouteEnabled(flags, route)).toBe(false);
    for (const route of ["/inbox", "/channels", "/commerce", "/integrations/shopify"]) expect(channelRouteEnabled(flags, route)).toBe(true);
  });
});
