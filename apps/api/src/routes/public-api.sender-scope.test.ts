import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@nexaflow/shared";

const m = vi.hoisted(() => ({
  contactFind: vi.fn(), contactUpdate: vi.fn(), leadFind: vi.fn(), leadCreate: vi.fn(), leadUpdate: vi.fn(),
  consent: vi.fn(), trigger: vi.fn(), stage: vi.fn(), webhook: vi.fn(),
}));
vi.mock("@nexaflow/db", async original => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: {
    contact: { findFirst: m.contactFind, findUnique: m.contactFind, update: m.contactUpdate },
    lead: { findFirst: m.leadFind, create: m.leadCreate, update: m.leadUpdate },
  },
}));
vi.mock("../middleware/apiKeyAuth", () => ({
  requireApiKey: (req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req, { tenantId: "tenant-test", apiKeyNumberId: req.get("x-test-number") ?? null }); next();
  },
}));
vi.mock("../services/businessWhatsAppAlerts.service", () => ({ enqueueBusinessWhatsAppAlert: vi.fn() }));
vi.mock("../services/webhook.service", () => ({ emitWebhookEvent: m.webhook }));
vi.mock("../services/flow/flowTrigger.service", () => ({ dispatchFlowTriggers: m.trigger, dispatchLeadStageChange: m.stage }));
vi.mock("../services/flow/engine", () => ({ startFlowRun: vi.fn() }));
vi.mock("../services/flow/incomingWebhook.service", () => ({ acceptIncomingFlowWebhook: vi.fn(), incomingTriggerNamePattern: /^[a-z]+$/ }));
vi.mock("../services/templateSend.service", () => ({ sendTemplateToPhone: vi.fn(), normalizePhone: (v: string) => v }));
vi.mock("../services/optIn.service", () => ({ recordOptIn: m.consent }));
vi.mock("../services/publicApiSend.service", () => ({ conversationNumberScope: vi.fn(), resolveApiNumber: vi.fn(), sendApiText: vi.fn() }));
vi.mock("../services/reminderEvents.service", () => ({ recordReminderEvent: vi.fn() }));

import router from "./public-api.routes";
const contactId = "cm00000000000000000000001";
let server: Server;
let base: string;
beforeAll(async () => {
  const app = express(); app.use(express.json()); app.use("/api", router);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(err instanceof ApiError ? err.statusCode : 500).json({ error: err.message });
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address(); if (!address || typeof address === "string") throw new Error("No test listener");
  base = `http://127.0.0.1:${address.port}/api`;
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.clearAllMocks();
  const contact = { id: contactId, tenantId: "tenant-test", optedOut: false };
  const lead = { id: "lead-test", tenantId: "tenant-test", contactId, status: "NEW" };
  m.contactFind.mockResolvedValue(contact); m.contactUpdate.mockResolvedValue(contact);
  m.leadFind.mockResolvedValue(lead); m.leadCreate.mockResolvedValue(lead); m.leadUpdate.mockResolvedValue({ ...lead, status: "QUALIFIED" });
  m.consent.mockResolvedValue({ changed: true, resubscribed: false });
  m.trigger.mockResolvedValue(1); m.webhook.mockResolvedValue(undefined);
});
function send(method: string, path: string, body: unknown, number?: string) {
  return fetch(base + path, { method, headers: { "content-type": "application/json", ...(number ? { "x-test-number": number } : {}) }, body: JSON.stringify(body) });
}
const actions = [
  { label: "lead creation", method: "POST", path: "/leads", body: { contactId, title: "Demo" }, status: 201, effect: m.trigger },
  { label: "lead stage", method: "PATCH", path: "/leads/lead-test", body: { status: "QUALIFIED" }, status: 200, effect: m.stage },
  { label: "contact opt-in", method: "PATCH", path: `/contacts/${contactId}`, body: { optedIn: true }, status: 200, effect: m.trigger },
];
describe.each(actions)("sender scope: $label", action => {
  it.each(["secondary-a", "primary-at-creation"])("rejects number-bound key %s before writes or sends", async number => {
    const response = await send(action.method, action.path, action.body, number);
    expect(response.status).toBe(403);
    for (const write of [m.contactUpdate, m.leadCreate, m.leadUpdate, m.consent, m.trigger, m.stage, m.webhook]) expect(write).not.toHaveBeenCalled();
  });
  it("preserves workspace-authorized automation", async () => {
    expect((await send(action.method, action.path, action.body)).status).toBe(action.status);
    expect(action.effect).toHaveBeenCalledOnce();
  });
});
describe("ordinary number-bound CRM edits", () => {
  it("permits a lead title edit without dispatching a stage event", async () => {
    expect((await send("PATCH", "/leads/lead-test", { title: "Updated" }, "secondary-a")).status).toBe(200);
    expect(m.leadUpdate).toHaveBeenCalledOnce(); expect(m.stage).not.toHaveBeenCalled();
  });
  it("permits contact edits and opting out without opt-in automation", async () => {
    expect((await send("PATCH", `/contacts/${contactId}`, { name: "Updated", optedOut: true }, "secondary-a")).status).toBe(200);
    expect(m.contactUpdate).toHaveBeenCalledOnce(); expect(m.trigger).not.toHaveBeenCalled();
  });
});
