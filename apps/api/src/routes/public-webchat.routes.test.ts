import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ ingest: vi.fn(), contact: vi.fn(), conversation: vi.fn(), messages: vi.fn(), available: vi.fn(), subscribe: vi.fn(), closed: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { contact: { findUnique: m.contact }, conversation: { findFirst: m.conversation }, message: { findMany: m.messages } }, ConversationChannel: { WEBCHAT: "WEBCHAT" }, MessageDirection: { INBOUND: "INBOUND", OUTBOUND: "OUTBOUND" } }));
vi.mock("../services/channelIngest.service", () => ({ ingestInboundChannelMessage: m.ingest, channelContactKey: (_channel: string, id: string) => `webchat:${id}` }));
vi.mock("../services/webchatWidget.service", () => ({ buildWebchatWidgetJs: vi.fn() }));
vi.mock("../services/webchatStream.service", () => ({ subscribeWebchat: m.subscribe }));
vi.mock("../services/channelAvailability.service", () => ({ assertChannelAvailable: m.available }));
import router from "./public-webchat.routes";
let server: Server;
let origin: string;
beforeAll(async () => {
  const app = express(); app.use(express.json());
  app.use((_req: Request, res: Response, next: NextFunction) => { res.on("close", m.closed); next(); });
  app.use(router);
  app.use((_error: unknown, _req: Request, res: Response, _next: NextFunction) => res.sendStatus(400));
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture did not start.");
  origin = `http://127.0.0.1:${address.port}/owned`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks(); m.available.mockResolvedValue(undefined); m.contact.mockResolvedValue({ id: "contact" });
  m.conversation.mockResolvedValue({ id: "thread" }); m.ingest.mockResolvedValue({ messageId: "inbound" });
});

it("only shows confirmed outbound content and uses finalization time as the poll cursor", async () => {
  const createdAt = new Date("2026-12-01T12:00:00Z"), confirmedAt = new Date("2026-12-01T12:01:00Z");
  m.messages.mockResolvedValue([{ id: "confirmed", direction: "OUTBOUND", content: "Visible reply", mediaUrl: null, createdAt, updatedAt: confirmedAt }]);
  const response = await fetch(`${origin}/messages?sessionId=visitor1&since=2026-12-01T12%3A00%3A30.000Z`);
  expect(response.status).toBe(200);
  expect(m.messages).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ conversationId: "thread", OR: [
    { direction: "INBOUND" }, { direction: "OUTBOUND", status: { in: ["SENT", "DELIVERED", "READ"] } },
  ], updatedAt: { gt: new Date("2026-12-01T12:00:30Z") } }), orderBy: [{ updatedAt: "asc" }, { id: "asc" }] }));
  expect((await response.json()).data).toEqual([{ id: "confirmed", from: "business", text: "Visible reply", mediaUrl: null, at: confirmedAt.toISOString(), cursorAt: confirmedAt.toISOString() }]);
  expect(m.conversation).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "owned", contactId: "contact", channel: "WEBCHAT" }) }));
});

it("uses a stable validated widget message ID for native opt-in and preserves legacy human chat", async () => {
  const body = { sessionId: "visitor1", text: "Hello", clientMessageId: "413ecb7a-af66-459a-9426-f989999e1dc6" };
  await fetch(`${origin}/message`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  expect(m.ingest).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "owned", clientMessageId: body.clientMessageId, nativeReplyEligible: true, inboundAt: expect.any(Date) }));
  m.ingest.mockClear();
  await fetch(`${origin}/message`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: "visitor1", text: "Legacy" }) });
  expect(m.ingest).toHaveBeenCalledWith({ tenantId: "owned", channel: "WEBCHAT", externalId: "visitor1", displayName: undefined, text: "Legacy" });
});

it("releases a subscription that resolves after the visitor disconnects", async () => {
  let resolveSubscription!: (release: () => Promise<void>) => void;
  m.subscribe.mockReturnValue(new Promise<() => Promise<void>>(resolve => { resolveSubscription = resolve; }));
  const release = vi.fn().mockResolvedValue(undefined);
  const controller = new AbortController();
  const response = await fetch(`${origin}/stream?sessionId=visitor1`, { signal: controller.signal });
  expect(response.status).toBe(200);
  await vi.waitFor(() => expect(m.subscribe).toHaveBeenCalledOnce());
  controller.abort();
  await vi.waitFor(() => expect(m.closed).toHaveBeenCalledOnce());
  resolveSubscription(release);
  await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());
});

it("releases an established subscription once when the stream closes", async () => {
  const release = vi.fn().mockResolvedValue(undefined);
  m.subscribe.mockResolvedValue(release);
  const controller = new AbortController();
  const response = await fetch(`${origin}/stream?sessionId=visitor1`, { signal: controller.signal });
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  controller.abort();
  await vi.waitFor(() => expect(release).toHaveBeenCalledOnce());
});
