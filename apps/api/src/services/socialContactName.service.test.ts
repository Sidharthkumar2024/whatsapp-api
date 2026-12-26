import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ contact: vi.fn(), update: vi.fn(), social: vi.fn(), instagram: vi.fn(), emit: vi.fn(), fetch: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  SocialPlatform: { FACEBOOK: "FACEBOOK" }, SocialAccountStatus: { CONNECTED: "CONNECTED" },
  prisma: { contact: { findFirst: mocks.contact, updateMany: mocks.update }, socialAccount: { findFirst: mocks.social }, instagramAccount: { findFirst: mocks.instagram } },
}));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: (value: string) => value }));
vi.mock("../lib/realtime", () => ({ emitToConversation: mocks.emit }));

import { fillListedSocialContactNames, fillSocialContactName } from "./socialContactName.service";

const input = { tenantId: "t1", channel: "FACEBOOK" as const, accountId: "PAGE", externalId: "USER", contactId: "c1", conversationId: "v1" };
const reply = (body: unknown, ok = true) => ({ ok, json: async () => body });

describe("fillSocialContactName", () => {
  beforeEach(() => {
    vi.clearAllMocks(); vi.stubGlobal("fetch", mocks.fetch);
    mocks.contact.mockResolvedValue({ name: "Messenger contact", phoneNumber: "facebook:PAGE:USER" });
    mocks.social.mockResolvedValue({ accessToken: "page-token" }); mocks.instagram.mockResolvedValue({ accessToken: "ig-token" });
    mocks.update.mockResolvedValue({ count: 1 }); mocks.fetch.mockResolvedValue(reply({ name: " Asha Rao ", id: "USER" }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("saves the Messenger name inside the workspace and refreshes the inbox", async () => {
    expect(await fillSocialContactName(input)).toBe(true);
    expect(mocks.social).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "t1", externalId: "PAGE" }) }));
    expect(mocks.fetch.mock.calls[0][0]).toMatch(/\/USER\?fields=name$/);
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: "c1", tenantId: "t1", name: "Messenger contact" }, data: { name: "Asha Rao" } });
    expect(mocks.emit).toHaveBeenCalled();
  });
  it("also names contacts saved earlier under their raw ID", async () => {
    mocks.contact.mockResolvedValue({ name: "facebook:PAGE:USER", phoneNumber: "facebook:PAGE:USER" });
    expect(await fillSocialContactName(input)).toBe(true);
  });
  it("uses the Instagram username when there is no name", async () => {
    mocks.contact.mockResolvedValue({ name: "Instagram contact", phoneNumber: "instagram:IG:USER" });
    mocks.fetch.mockResolvedValue(reply({ username: "asha.rao" }));
    expect(await fillSocialContactName({ ...input, channel: "INSTAGRAM", accountId: "IG" })).toBe(true);
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: { name: "asha.rao" } }));
  });
  it("keeps a name the team typed, without asking Meta", async () => {
    mocks.contact.mockResolvedValue({ name: "Asha (VIP)", phoneNumber: "facebook:PAGE:USER" });
    expect(await fillSocialContactName(input)).toBe(false);
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("leaves the label when Meta refuses or fails", async () => {
    mocks.fetch.mockResolvedValueOnce(reply({ error: {} }, false)).mockRejectedValueOnce(new Error("down"));
    expect(await fillSocialContactName(input)).toBe(false);
    expect(await fillSocialContactName(input)).toBe(false);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("fillListedSocialContactNames", () => {
  const chat = (id: string, name: string, phoneNumber = `instagram:IG:${id}`, channel = "INSTAGRAM") => ({ id: `v-${id}`, channel, contact: { id, name, phoneNumber } });
  beforeEach(() => {
    vi.clearAllMocks(); vi.stubGlobal("fetch", mocks.fetch);
    mocks.contact.mockResolvedValue(null);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("looks up only unnamed Messenger and Instagram contacts, inside the workspace", () => {
    fillListedSocialContactNames("t1", [
      chat("a", "instagram:IG:a"), chat("b", "Messenger contact", "facebook:PAGE:b", "FACEBOOK"),
      chat("c", "Asha"), chat("d", "+911", "+911", "WHATSAPP"), chat("e", "instagram:e", "instagram:e"),
    ]);
    expect(mocks.contact.mock.calls.map(([query]) => query.where)).toEqual([{ id: "a", tenantId: "t1" }, { id: "b", tenantId: "t1" }]);
  });
  it("waits ten minutes before trying the same contact again", () => {
    const list = [chat("w", "Instagram contact")];
    fillListedSocialContactNames("t1", list, 1_000);
    fillListedSocialContactNames("t1", list, 300_000);
    expect(mocks.contact).toHaveBeenCalledTimes(1);
    fillListedSocialContactNames("t1", list, 700_000);
    expect(mocks.contact).toHaveBeenCalledTimes(2);
  });
  it("starts at most five lookups for one list", () => {
    fillListedSocialContactNames("t1", Array.from({ length: 9 }, (_, i) => chat(`m${i}`, "Instagram contact")));
    expect(mocks.contact).toHaveBeenCalledTimes(5);
  });
});
