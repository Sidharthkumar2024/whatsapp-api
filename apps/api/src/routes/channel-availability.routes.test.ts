import express, { type ErrorRequestHandler } from "express";
import type { Server } from "node:http";
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ setting: vi.fn(), upsert: vi.fn(), transaction: vi.fn(), lock: vi.fn(), audit: vi.fn(), features: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { platformSetting: { findUnique: m.setting, upsert: m.upsert }, $transaction: m.transaction, $executeRaw: m.lock } }));
vi.mock("../services/audit.service", () => ({ logAudit: m.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/features.service", () => ({ getTenantFeatures: m.features }));
vi.mock("../middleware/auth", () => ({ requireAuth: (req: { userId?: string }, res: { sendStatus(status: number): void }, next: () => void) => req.userId ? next() : res.sendStatus(401) }));
import router, { adminChannelAvailabilityRouter } from "./channel-availability.routes";
let server: Server; let url: string; let row: { channelAvailability: string | null; updatedAt: Date } | null;
beforeAll(async () => {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { const role = req.get("x-role"); if (role) Object.assign(req, { userId: "actor", userRole: role, platformRole: req.get("x-platform-role") ?? "OWNER", tenantId: role === "SUPER_ADMIN" ? undefined : "jwt-tenant", impersonating: req.get("x-support") === "yes" }); next(); });
  app.use("/channel-availability", router); app.use("/admin/channel-availability", adminChannelAvailabilityRouter);
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? (error.name === "ZodError" ? 400 : 500)).json({ success: false })) as ErrorRequestHandler);
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No test server"); url = `http://127.0.0.1:${address.port}`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(async () => {
  vi.resetAllMocks(); row = null; m.setting.mockImplementation(async () => row); m.features.mockResolvedValue({ channelInstagram: false });
  const { prisma } = await import("@nexaflow/db"); m.transaction.mockImplementation(work => work(prisma));
  let writes = 0;
  m.upsert.mockImplementation(async ({ create, update }) => { row = { channelAvailability: (row ? update : create).channelAvailability, updatedAt: new Date(Date.UTC(2026, 10, 27, 19, 0, writes++)) }; return { id: "platform" }; });
});
const headers = { "Content-Type": "application/json", "x-role": "SUPER_ADMIN" };
const patch = (body: unknown, extra = {}) => fetch(`${url}/admin/channel-availability`, { method: "PATCH", headers: { ...headers, ...extra }, body: JSON.stringify(body) });

describe("channel availability API", () => {
  it("uses authentication and the signed-in tenant rather than a query tenant", async () => {
    expect((await fetch(`${url}/channel-availability`)).status).toBe(401);
    const response = await fetch(`${url}/channel-availability?tenantId=foreign`, { headers: { "x-role": "AGENT" } });
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    expect((await response.json()).data.channels).toMatchObject({ INSTAGRAM: false, TELEGRAM: false }); expect(m.features).toHaveBeenCalledWith("jwt-tenant");
  });
  it("restricts rollout writes to Owner/Operations and blocks support impersonation", async () => {
    expect((await fetch(`${url}/admin/channel-availability`, { headers: { ...headers, "x-platform-role": "AUDITOR" } })).status).toBe(200);
    for (const role of ["FINANCE", "SUPPORT", "AUDITOR"]) expect((await patch({ channels: { INSTAGRAM: false }, expectedUpdatedAt: null }, { "x-platform-role": role })).status).toBe(403);
    expect((await patch({ channels: { INSTAGRAM: false }, expectedUpdatedAt: null }, { "x-role": "BUSINESS_ADMIN" })).status).toBe(403);
    expect((await patch({ channels: { INSTAGRAM: false }, expectedUpdatedAt: null }, { "x-support": "yes" })).status).toBe(403);
    expect(m.upsert).not.toHaveBeenCalled();
    expect((await patch({ channels: { INSTAGRAM: false }, expectedUpdatedAt: null }, { "x-platform-role": "OPERATIONS" })).status).toBe(200);
  });
  it("validates strict booleans and supported keys and rejects a stale settings revision", async () => {
    for (const body of [{ channels: { UNKNOWN_CHANNEL: true }, expectedUpdatedAt: null }, { channels: { INSTAGRAM: "false" }, expectedUpdatedAt: null }, { channels: {}, expectedUpdatedAt: null }, { channels: { INSTAGRAM: false } }]) expect((await patch(body)).status).toBe(400);
    row = { channelAvailability: '{"WEBCHAT":false}', updatedAt: new Date("2026-11-27T18:00:00Z") };
    expect((await patch({ channels: { INSTAGRAM: false }, expectedUpdatedAt: null })).status).toBe(409); expect(m.upsert).not.toHaveBeenCalled();
  });
  it("explicitly enables supported Telegram and audits the serialized rollout change", async () => {
    const response = await patch({ channels: { TELEGRAM: true }, expectedUpdatedAt: null });
    expect(response.status).toBe(200);
    expect((await response.json()).data.channels).toMatchObject({ WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: true });
    expect(JSON.parse(m.upsert.mock.calls[0][0].create.channelAvailability)).toMatchObject({ TELEGRAM: true });
    expect(m.lock).toHaveBeenCalledOnce();
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: null, userId: "actor", resource: "ChannelAvailability", newValues: expect.objectContaining({ TELEGRAM: true }) }), expect.anything());
    m.features.mockResolvedValue({ channelTelegram: true });
    const effective = await fetch(`${url}/channel-availability`, { headers: { "x-role": "AGENT" } });
    expect((await effective.json()).data.channels.TELEGRAM).toBe(true);
    expect(m.features).toHaveBeenLastCalledWith("jwt-tenant");
  });
  it("preserves explicitly enabled Telegram through sequential unrelated patches with fresh revisions and audits", async () => {
    const activated = await patch({ channels: { TELEGRAM: true }, expectedUpdatedAt: null });
    expect(activated.status).toBe(200);
    let current = (await activated.json()).data as { channels: Record<string, boolean>; updatedAt: string };
    expect(current.channels.TELEGRAM).toBe(true);
    expect(current.updatedAt).toBeTruthy();
    let successfulWrites = 1;
    for (const channel of ["INSTAGRAM", "WEBCHAT"] as const) {
      const previous = current;
      const changed = await patch({ channels: { [channel]: false }, expectedUpdatedAt: previous.updatedAt });
      expect(changed.status).toBe(200);
      current = (await changed.json()).data;
      expect(current.channels).toEqual({ ...previous.channels, [channel]: false });
      expect(current.channels.TELEGRAM).toBe(true);
      expect(current.updatedAt).not.toBe(previous.updatedAt);
      successfulWrites += 1;
      expect(m.upsert).toHaveBeenCalledTimes(successfulWrites);
      expect(JSON.parse(m.upsert.mock.calls[successfulWrites - 1][0].update.channelAvailability)).toEqual(current.channels);
      expect(m.audit).toHaveBeenLastCalledWith(expect.objectContaining({ tenantId: null, userId: "actor", resource: "ChannelAvailability", oldValues: previous.channels, newValues: current.channels }), expect.anything());
      const stale = await patch({ channels: { TELEGRAM: false }, expectedUpdatedAt: previous.updatedAt });
      expect(stale.status).toBe(409);
      expect(m.upsert).toHaveBeenCalledTimes(successfulWrites);
      expect(m.audit).toHaveBeenCalledTimes(successfulWrites);
      expect(JSON.parse(row!.channelAvailability!)).toEqual(current.channels);
    }
    expect(m.lock).toHaveBeenCalledTimes(5);
    expect(current.channels).toMatchObject({ INSTAGRAM: false, WEBCHAT: false, TELEGRAM: true });
  });
  it("merges and audits only supported rollout switches in the serialized transaction", async () => {
    row = { channelAvailability: '{"WEBCHAT":false}', updatedAt: new Date("2026-11-27T18:00:00Z") };
    const response = await patch({ channels: { INSTAGRAM: false }, expectedUpdatedAt: row.updatedAt.toISOString() });
    expect(response.status).toBe(200); expect((await response.json()).data.channels).toMatchObject({ INSTAGRAM: false, WEBCHAT: false, WHATSAPP: true, TELEGRAM: false });
    expect(m.lock).toHaveBeenCalledOnce(); expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: null, userId: "actor", resource: "ChannelAvailability", newValues: expect.objectContaining({ INSTAGRAM: false, WEBCHAT: false }) }), expect.anything());
    expect(JSON.parse(m.upsert.mock.calls[0][0].update.channelAvailability)).toEqual({ WHATSAPP: true, INSTAGRAM: false, FACEBOOK: true, WEBCHAT: false, TELEGRAM: false });
  });
});
