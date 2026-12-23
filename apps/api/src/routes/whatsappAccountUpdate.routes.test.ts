import { createHmac } from "node:crypto";
import type { Server } from "node:http";
import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.JWT_SECRET ??= "fixture-jwt-secret"; process.env.JWT_REFRESH_SECRET ??= "fixture-refresh-secret"; });
const m = vi.hoisted(() => ({ ingest: vi.fn(), app: vi.fn(), credentials: vi.fn() }));
vi.mock("../services/whatsappAccountUpdate.service", () => ({ ingestWhatsAppAccountUpdate: m.ingest }));
vi.mock("../services/platformSettings.service", async original => ({ ...await original<typeof import("../services/platformSettings.service")>(), getMetaAppCredentials: m.credentials }));
vi.mock("../services/businessAppNumber.service", async original => ({ ...await original<typeof import("../services/businessAppNumber.service")>(), ingestBusinessAppChange: m.app }));
import { webhookRouter } from "./whatsapp.routes";

let server: Server;
let url: string;
const secret = "fixture-account-update-app-secret";
beforeAll(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, rawBody) => Object.assign(req, { rawBody }) }));
  app.use("/webhooks/whatsapp", webhookRouter);
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture server failed.");
  url = `http://127.0.0.1:${address.port}/webhooks/whatsapp`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.resetAllMocks(); m.credentials.mockResolvedValue({ appId: "900", appSecret: secret }); m.ingest.mockResolvedValue("recorded"); });

function post(sign = true, object = "whatsapp_business_account") {
  const body = JSON.stringify({ object, entry: [{ id: "777", time: 1796200000, changes: [{ field: "account_update", value: { event: "PARTNER_ADDED", waba_info: { waba_id: "100", owner_business_id: "300" } } }] }] });
  return fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(sign ? { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` } : {}) }, body });
}

describe("WhatsApp account_update signature and acknowledgement", () => {
  it("persists signed account facts before returning the Meta acknowledgement", async () => {
    let committed = false;
    m.ingest.mockImplementation(async () => { await new Promise(resolve => setTimeout(resolve, 10)); committed = true; });
    const response = await post();
    expect(response.status).toBe(200); expect(committed).toBe(true);
    expect(await response.text()).toBe("EVENT_RECEIVED");
    expect(m.ingest).toHaveBeenCalledWith({ entryId: "777", timestamp: 1796200000, appId: "900", value: expect.objectContaining({ event: "PARTNER_ADDED" }) });
  });
  it("rejects unsigned account events even in development without a configured secret", async () => {
    const previous = process.env.META_APP_SECRET;
    delete process.env.META_APP_SECRET;
    m.credentials.mockResolvedValue({ appId: "900", appSecret: null });
    try { expect((await post(false)).status).toBe(403); expect(m.ingest).not.toHaveBeenCalled(); }
    finally { if (previous === undefined) delete process.env.META_APP_SECRET; else process.env.META_APP_SECRET = previous; }
  });
  it("returns a retryable failure when durable persistence fails", async () => {
    m.ingest.mockRejectedValue(new Error("Private fixture database detail"));
    const response = await post();
    expect(response.status).toBe(503); expect(await response.text()).toBe("Temporarily unavailable");
  });
  it("never processes a different signed webhook object as a WhatsApp account update", async () => {
    expect((await post(true, "page")).status).toBe(200); expect(m.ingest).not.toHaveBeenCalled();
  });
});

describe("WhatsApp Business app webhooks", () => {
  function send(field: string, sign = true, object = "whatsapp_business_account") {
    const body = JSON.stringify({ object, entry: [{ id: "777", changes: [{ field, value: { metadata: { phone_number_id: "1" } } }] }] });
    return fetch(url, { method: "POST", headers: { "content-type": "application/json", ...(sign ? { "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` } : {}) }, body });
  }

  it.each(["history", "smb_app_state_sync", "smb_message_echoes"])("saves %s before answering, then runs follow-ups", async field => {
    const followUp = vi.fn().mockResolvedValue(undefined);
    m.app.mockResolvedValue([followUp]);
    expect((await send(field)).status).toBe(200);
    expect(m.app).toHaveBeenCalledWith(field, { metadata: { phone_number_id: "1" } });
    await vi.waitFor(() => expect(followUp).toHaveBeenCalledOnce());
  });
  it("asks Meta to retry when saving fails", async () => {
    m.app.mockRejectedValue(new Error("Private fixture database detail"));
    expect((await send("history")).status).toBe(503);
  });
  it("never accepts them unsigned, even in development, or for another object", async () => {
    const previous = process.env.META_APP_SECRET;
    delete process.env.META_APP_SECRET;
    m.credentials.mockResolvedValue({ appId: "900", appSecret: null });
    try { expect((await send("history", false)).status).toBe(403); }
    finally { if (previous !== undefined) process.env.META_APP_SECRET = previous; }
    m.credentials.mockResolvedValue({ appId: "900", appSecret: secret });
    expect((await send("history", true, "page")).status).toBe(200);
    expect(m.app).not.toHaveBeenCalled();
  });
});
