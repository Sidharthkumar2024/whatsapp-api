import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setWhatsAppBlocked } from "./whatsappBlock.service";
import { applyUserIdChange, resolveWhatsAppContact } from "./whatsappIdentity.service";

describe.skipIf(process.env.NEXAFLOW_ACCOUNT_UPDATE_DB_TEST !== "1")("WhatsApp username contacts on isolated PostgreSQL", () => {
  const prefix = `username-fixture-${randomUUID()}`;
  const userId = "IN.13491208655302741918";
  const phone = "919000010001";
  let tenantId: string;
  const sender = (over: object = {}) => ({ phone: null, userId, username: "asha.k", name: "Asha", ...over });
  const all = () => prisma.contact.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" } });

  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !/^\/nexaflow_account_update_[a-z\d_]+$/.test(url.pathname)) throw new Error("An isolated local database is required.");
  });
  beforeEach(async () => { tenantId = (await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", wabaPhoneNumber: "10001", wabaAccessToken: "fixture-token-never-sent" } })).id; });
  afterEach(async () => { vi.unstubAllGlobals(); await prisma.tenant.deleteMany({ where: { name: prefix } }); });
  afterAll(() => prisma.$disconnect());

  it("keeps one contact when several first messages arrive together", async () => {
    await Promise.all(Array.from({ length: 5 }, () => resolveWhatsAppContact(tenantId, sender(), "WHATSAPP")));
    expect(await all()).toMatchObject([{ phoneNumber: `whatsapp:${userId}`, name: "Asha", whatsappUsername: "asha.k", channel: "WHATSAPP" }]);
  });

  it("adds the number to the same contact once it is shared, and finds it by ID later", async () => {
    const first = await resolveWhatsAppContact(tenantId, sender(), "WHATSAPP");
    const shared = await resolveWhatsAppContact(tenantId, sender({ phone }), "WHATSAPP");
    const later = await resolveWhatsAppContact(tenantId, sender(), "WHATSAPP");
    expect([shared.contact.id, later.contact.id]).toEqual([first.contact.id, first.contact.id]);
    expect(await all()).toMatchObject([{ phoneNumber: `+${phone}` }]);
  });

  it("links to an existing contact with that number and keeps the opt-out", async () => {
    const known = await prisma.contact.create({ data: { tenantId, phoneNumber: `+${phone}`, name: "VIP Asha", tags: [] } });
    const anonymous = await resolveWhatsAppContact(tenantId, sender(), "WHATSAPP");
    await prisma.contact.update({ where: { id: anonymous.contact.id }, data: { optedOut: true, optedOutAt: new Date() } });
    const { contact } = await resolveWhatsAppContact(tenantId, sender({ phone }), "WHATSAPP");
    expect(contact).toMatchObject({ id: known.id, name: "VIP Asha", optedOut: true, whatsappUserId: userId });
    expect((await prisma.contact.findUniqueOrThrow({ where: { id: anonymous.contact.id } })).mergedIntoId).toBe(known.id);
    expect((await resolveWhatsAppContact(tenantId, sender(), "WHATSAPP")).contact.id).toBe(known.id);
  });

  it("follows a changed ID and never crosses workspaces", async () => {
    const other = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS" } });
    const mine = await resolveWhatsAppContact(tenantId, sender(), "WHATSAPP");
    const theirs = await resolveWhatsAppContact(other.id, sender(), "WHATSAPP");
    await applyUserIdChange(tenantId, { type: "system", system: { type: "user_changed_user_id", previous_user_id: userId, user_id: "IN.999" } });
    expect((await resolveWhatsAppContact(tenantId, sender({ userId: "IN.999" }), "WHATSAPP")).contact.id).toBe(mine.contact.id);
    expect(await prisma.contact.findUniqueOrThrow({ where: { id: theirs.contact.id } })).toMatchObject({ whatsappUserId: userId, phoneNumber: `whatsapp:${userId}` });
  });

  it("blocks by user ID, and changes nothing when Meta refuses", async () => {
    const { contact } = await resolveWhatsAppContact(tenantId, sender(), "WHATSAPP");
    const chat = await prisma.conversation.create({ data: { tenantId, contactId: contact.id, channel: "WHATSAPP" } });
    const meta = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ block_users: { failed_users: [{ errors: [{ code: 131047 }] }] }, error: { code: 139100 } }), { status: 400 }));
    vi.stubGlobal("fetch", meta);
    const blockedAt = async () => (await prisma.contact.findUniqueOrThrow({ where: { id: contact.id } })).whatsappBlockedAt;
    await expect(setWhatsAppBlocked(tenantId, chat.id, true)).rejects.toMatchObject({ statusCode: 400 });
    expect(await blockedAt()).toBeNull();
    meta.mockImplementation(async () => new Response(JSON.stringify({ block_users: { added_users: [{ input: userId, user_id: userId }] } })));
    await setWhatsAppBlocked(tenantId, chat.id, true);
    expect(await blockedAt()).toBeInstanceOf(Date);
    expect(JSON.parse(meta.mock.calls[1][1].body as string)).toEqual({ messaging_product: "whatsapp", block_users: [{ user_id: userId }] });
    await expect(setWhatsAppBlocked("another-workspace", chat.id, false)).rejects.toMatchObject({ statusCode: 404 });
  });
});
