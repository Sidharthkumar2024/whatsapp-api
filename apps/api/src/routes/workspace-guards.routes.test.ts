import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ contact: vi.fn(), updateContact: vi.fn(), currency: vi.fn(), language: vi.fn(), assistant: vi.fn(), createFlow: vi.fn() }));
vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: { contact: { findFirst: mocks.contact, update: mocks.updateContact }, callAssistant: { findFirst: mocks.assistant }, callFlow: { create: mocks.createFlow } },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_q: Request, _s: Response, next: NextFunction) => next(),
  requireTenantScope: (_q: Request, _s: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn(), extractRequestMeta: () => ({}) }));
vi.mock("../services/currencySettings.service", async (original) => ({
  ...await original<typeof import("../services/currencySettings.service")>(), setTenantCurrencyPreference: mocks.currency,
}));
vi.mock("../services/languageSettings.service", async (original) => ({
  ...await original<typeof import("../services/languageSettings.service")>(), setTenantLanguagePreference: mocks.language,
}));

import { createCallFlow } from "../services/callFlow.service";
import { buildStarterCallFlow } from "../services/callFlowGraphCore";
import contacts from "./contacts.routes";
import currency from "./currency-settings.routes";
import language from "./language-settings.routes";

let server: Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { tenantId: "t1", userId: "u1", userRole: req.get("x-role") ?? "AGENT" }); next(); });
  app.use("/contacts", contacts).use("/currency", currency).use("/language", language);
  app.use((error: ApiError, _q: Request, res: Response, _n: NextFunction) => { res.status(error.statusCode ?? 400).json({ message: error.message }); });
  await new Promise<void>((done) => { server = app.listen(0, "127.0.0.1", done); });
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));
beforeEach(() => vi.resetAllMocks());

const patch = (path: string, body: unknown, role: string) =>
  fetch(base + path, { method: "PATCH", headers: { "content-type": "application/json", "x-role": role }, body: JSON.stringify(body) });

it("lets only workspace admins change the shared currency and language", async () => {
  for (const role of ["AGENT", "TEAM_LEAD"]) {
    expect((await patch("/currency", { currencyCode: "USD" }, role)).status).toBe(403);
    expect((await patch("/language", { languageCode: "hi" }, role)).status).toBe(403);
  }
  expect(mocks.currency).not.toHaveBeenCalled();
  expect(mocks.language).not.toHaveBeenCalled();
});

it("does not clear an opt-out through a contact edit", async () => {
  mocks.contact.mockResolvedValue({ id: "c1", tenantId: "t1", optedOut: true, tags: [] });
  expect((await patch("/contacts/c1", { optedOut: false }, "BUSINESS_ADMIN")).status).toBe(409);
  expect(mocks.updateContact).not.toHaveBeenCalled();
});

it("rejects a call assistant from another workspace", async () => {
  mocks.assistant.mockResolvedValue(null);
  await expect(createCallFlow("t1", { name: "Menu", assistantId: "other", nodes: buildStarterCallFlow().nodes })).rejects.toThrow("Call assistant not found");
  expect(mocks.createFlow).not.toHaveBeenCalled();
});
