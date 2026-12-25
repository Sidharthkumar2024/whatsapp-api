// Runs only against a throwaway PostgreSQL: NEXAFLOW_MEDIA_DB_TEST=1 and a
// DATABASE_URL on 127.0.0.1 whose database name starts with nexaflow_media_.
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@nexaflow/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listStoredMedia, storeMedia } from "../lib/mediaStorage";
import { deleteMediaFile, listMediaLibrary } from "./mediaLibrary.service";

describe.skipIf(process.env.NEXAFLOW_MEDIA_DB_TEST !== "1")("media library on isolated PostgreSQL", () => {
  let tenantId: string; let otherId: string; let userId: string; let dir: string;
  const list = async (id = tenantId) => (await listMediaLibrary(id, { page: 1, limit: 15 })).files;
  const upload = async (resource: string, tenant = tenantId) => {
    const file = await storeMedia({ tenantId: tenant, ext: "png", buffer: Buffer.from("png") });
    await prisma.auditLog.create({ data: { tenantId: tenant, userId, action: "CREATE", resource, resourceId: file.id,
      newValues: JSON.stringify({ kind: "image", url: file.url, fileName: `${resource}.png`, mimeType: "image/png", sizeBytes: 3 }) } });
    return file;
  };
  const template = (url: string | null, name: string) => prisma.whatsAppTemplate.create({ data: {
    tenantId, name, category: "MARKETING", bodyText: "Hello", headerType: "IMAGE", headerMediaUrl: url } });

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !/^\/nexaflow_media_[a-z\d_]+$/.test(url.pathname)) throw new Error("An isolated media database is required.");
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "nexaflow-media-test-"));
    process.env.MEDIA_STORAGE_DIR = dir;
    const make = () => prisma.tenant.create({ data: { name: "Media" } });
    tenantId = (await make()).id;
    otherId = (await make()).id;
    userId = (await prisma.user.create({ data: { tenantId, email: `${randomUUID()}@example.test`, password: "x", name: "Media", role: "BUSINESS_ADMIN" } })).id;
  });
  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: [tenantId, otherId] } } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantId, otherId] } } });
    await fs.rm(dir, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  it("deletes an unused file and keeps other workspaces' files out of reach", async () => {
    const mine = await upload("TemplateMedia");
    const theirs = await upload("TemplateMedia", otherId);
    expect((await list()).map((file) => file.id)).toEqual([mine.id]);
    await expect(deleteMediaFile(tenantId, theirs.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(deleteMediaFile(tenantId, "../../etc/passwd")).rejects.toMatchObject({ statusCode: 404 });
    await deleteMediaFile(tenantId, mine.id);
    expect(await list()).toEqual([]);
    expect((await listStoredMedia(otherId)).map((file) => file.id)).toEqual([theirs.id]);
  });

  it("refuses a file a template, draft bot or unknown part still uses", async () => {
    const file = await upload("TemplateMedia");
    const saved = await template(`https://api.example.test${file.url}`, "diwali_offer");
    expect((await list()).find((item) => item.id === file.id)?.usedIn).toEqual(["Template: diwali_offer"]);
    await expect(deleteMediaFile(tenantId, file.id)).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("diwali_offer") });
    await prisma.whatsAppTemplate.delete({ where: { id: saved.id } });
    const bot = await prisma.chatbotFlow.create({ data: { tenantId, name: "Welcome", trigger: "keyword", nodes: "[]", draft: { nodes: [{ url: file.url }] } } });
    await expect(deleteMediaFile(tenantId, file.id)).rejects.toMatchObject({ statusCode: 409 });
    await prisma.chatbotFlow.delete({ where: { id: bot.id } });
    await prisma.tenant.update({ where: { id: tenantId }, data: { logoUrl: file.url } });
    await expect(deleteMediaFile(tenantId, file.id)).rejects.toMatchObject({ statusCode: 409 });
    await prisma.tenant.update({ where: { id: tenantId }, data: { logoUrl: null } });
    await deleteMediaFile(tenantId, file.id);
  });

  it("holds a file for a scheduled campaign but not for a finished one", async () => {
    const file = await upload("ChatMedia");
    const base = await template(null, "plain");
    const campaign = await prisma.campaign.create({ data: { tenantId, name: "Sale", type: "BROADCAST", status: "SCHEDULED", templateId: base.id,
      targetContacts: JSON.stringify({ headerMediaUrl: file.url }) } });
    await expect(deleteMediaFile(tenantId, file.id)).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("Campaign: Sale") });
    await prisma.campaign.update({ where: { id: campaign.id }, data: { status: "COMPLETED" } });
    await deleteMediaFile(tenantId, file.id);
  });

  it("counts files customers sent without offering to delete them", async () => {
    const file = await storeMedia({ tenantId, ext: "jpg", buffer: Buffer.from("photo") });
    const contact = await prisma.contact.create({ data: { tenantId, name: "Asha", phoneNumber: "+919900000001", tags: [] } });
    const chat = await prisma.conversation.create({ data: { tenantId, contactId: contact.id } });
    await prisma.message.create({ data: { conversationId: chat.id, direction: "INBOUND", content: "", mediaUrl: `https://api.example.test${file.url}`, mediaType: "image" } });
    const library = await listMediaLibrary(tenantId, { page: 1, limit: 15 });
    expect(library.files.map((item) => item.id)).not.toContain(file.id);
    expect(library.summary.received).toEqual({ files: 1, bytes: 5 });
    await expect(deleteMediaFile(tenantId, file.id)).rejects.toMatchObject({ statusCode: 404 });
  });
});
