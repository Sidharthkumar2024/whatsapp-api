import { availableInboxChannels, visibleInboxChannels, channelComposerCapabilities, channelInfo, enabledInboxRows, inboxEndpoint, isInboxChannelEnabled, parseChannelAvailability, type ChannelAvailability } from "./inboxChannels";
import { isMetaSocialPublicEnabled } from "./metaPublicAvailability";

jest.mock("./metaPublicAvailability", () => ({ isMetaSocialPublicEnabled: jest.fn(() => true) }));
beforeEach(() => jest.mocked(isMetaSocialPublicEnabled).mockReturnValue(true));

it("hides deferred social choices without hiding saved chats or changing send eligibility", () => {
  jest.mocked(isMetaSocialPublicEnabled).mockReturnValue(false);
  const state: ChannelAvailability = { channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true }, updatedAt: null };
  expect(visibleInboxChannels(state).map(channel => channel.key)).toEqual(["WHATSAPP", "WEBCHAT"]);
  expect(visibleInboxChannels(state, "INSTAGRAM").map(channel => channel.key)).toEqual(["WHATSAPP", "INSTAGRAM", "WEBCHAT"]);
  expect(availableInboxChannels(state)).toHaveLength(4);
  expect(enabledInboxRows([{ channel: "WHATSAPP" }, { channel: "INSTAGRAM" }, { channel: "FACEBOOK" }], state, "ALL")).toHaveLength(3);
  expect(isInboxChannelEnabled(state, "INSTAGRAM")).toBe(true);
  expect(visibleInboxChannels(null)).toEqual([]);
  expect(visibleInboxChannels({ ...state, channels: { ...state.channels, INSTAGRAM: false } }, "INSTAGRAM").map(channel => channel.key)).toEqual(["WHATSAPP", "WEBCHAT"]);
});

describe("Inbox channels", () => {
  it("fails closed until availability is known and omits disabled or unimplemented channels", () => {
    expect(availableInboxChannels(null)).toEqual([]);
    const result: ChannelAvailability = { updatedAt: null, channels: { WHATSAPP: false, INSTAGRAM: true, FACEBOOK: false, WEBCHAT: true, TELEGRAM: false } };
    expect(availableInboxChannels(result).map(c => c.key)).toEqual(["INSTAGRAM", "WEBCHAT"]);
    expect(channelInfo("TELEGRAM")).toBeUndefined();
  });
  it("retains agent assignment and applies the exact channel scope", () => {
    const url = new URL(inboxEndpoint("INSTAGRAM", "AGENT"), "https://local.example");
    expect(url.searchParams.get("channel")).toBe("INSTAGRAM");
    expect(url.searchParams.get("assignedToMe")).toBe("true");
    expect(url.searchParams.has("wabaNumberId")).toBe(false);
    expect(new URL(inboxEndpoint("ALL", "BUSINESS_ADMIN"), "https://local.example").searchParams.has("channel")).toBe(false);
  });
  it("offers only the supported composer actions for each channel", () => {
    expect(channelComposerCapabilities("WHATSAPP")).toMatchObject({ voice: true, location: true, templates: true, reactions: true });
    for (const channel of ["INSTAGRAM", "FACEBOOK"]) expect(channelComposerCapabilities(channel)).toMatchObject({ text: true, image: true, richMedia: false, voice: false, location: false, templates: false, reactions: false, quotedReply: false });
    expect(channelComposerCapabilities("WEBCHAT")).toMatchObject({ text: true, richMedia: true, voice: false, templates: false });
    expect(Object.values(channelComposerCapabilities("TELEGRAM")).some(Boolean)).toBe(false);
  });
  it("rejects malformed availability and never promotes unknown or missing channels to WhatsApp", () => {
    for (const value of [null, {}, { channels: {} }, { channels: { WHATSAPP: "true" }, updatedAt: null }]) expect(parseChannelAvailability(value)).toBeNull();
    const state: ChannelAvailability = { channels: { WHATSAPP: true, INSTAGRAM: false, FACEBOOK: true, WEBCHAT: false }, updatedAt: "2026-11-27T12:00:00Z" };
    expect(parseChannelAvailability(state)).toEqual(state);
    expect(parseChannelAvailability({ ...state, updatedAt: "invalid" })).toBeNull();
    expect(parseChannelAvailability({ ...state, channels: { ...state.channels, TELEGRAM: true } })).toEqual(state);
    expect(parseChannelAvailability({ ...state, channels: { ...state.channels, TELEGRAM: "true" } })).toBeNull();
    expect(isInboxChannelEnabled(state, undefined)).toBe(false);
    expect(isInboxChannelEnabled(state, "TELEGRAM")).toBe(false);
    expect(enabledInboxRows([{ channel: undefined }, { channel: "TELEGRAM" }, { channel: "INSTAGRAM" }, { channel: "FACEBOOK" }, { channel: "WHATSAPP" }], state, "ALL")).toEqual([{ channel: "FACEBOOK" }, { channel: "WHATSAPP" }]);
    expect(enabledInboxRows([{ channel: "WHATSAPP" }, { channel: "FACEBOOK" }], state, "FACEBOOK")).toEqual([{ channel: "FACEBOOK" }]);
  });
  it("sends bounded search and unread scope before pagination while retaining Agent and channel restrictions", () => {
    const url = new URL(inboxEndpoint("INSTAGRAM", "AGENT", { search: "  customer reply  ", unread: true }), "https://local.example");
    expect(Object.fromEntries(url.searchParams)).toEqual({ limit: "100", isActive: "true", channel: "INSTAGRAM", assignedToMe: "true", q: "customer reply", unreadOnly: "true" });
    expect(new URL(inboxEndpoint("ALL", "BUSINESS_ADMIN", { search: " ", unread: false }), "https://local.example").searchParams.has("q")).toBe(false);
    expect(new URL(inboxEndpoint("ALL", "AGENT", { search: "x".repeat(250) }), "https://local.example").searchParams.get("q")).toHaveLength(200);
  });
});

it("encodes the server cursor without changing the number/channel/search scope", () => {
  const params = new URL(inboxEndpoint("WEBCHAT", "AGENT", { cursor: "opaque+/=", search: "name", unread: true }), "https://local.example").searchParams;
  expect(params.get("cursor")).toBe("opaque+/="); expect(params.get("channel")).toBe("WEBCHAT"); expect(params.get("q")).toBe("name"); expect(params.get("unreadOnly")).toBe("true"); expect(params.get("assignedToMe")).toBe("true");
});
