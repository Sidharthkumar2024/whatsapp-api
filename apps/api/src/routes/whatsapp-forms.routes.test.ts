import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// auth.service reads JWT secrets at import time; do not depend on another test file setting them.
vi.hoisted(() => {
  process.env.JWT_SECRET ??= "test-only-jwt-secret";
  process.env.JWT_REFRESH_SECRET ??= "test-only-jwt-refresh-secret";
});
import { errorHandler } from "../middleware/errorHandler";
import router from "./whatsapp-forms.routes";

const mocks = vi.hoisted(() => ({ findFirst: vi.fn(), update: vi.fn(), create: vi.fn(), getFlowsConfig: vi.fn(), syncToMeta: vi.fn(), audit: vi.fn() }));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { whatsAppForm: { findFirst: mocks.findFirst, update: mocks.update, create: mocks.create } },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/whatsappFlowsApi.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/whatsappFlowsApi.service")>(),
  getFlowsConfig: mocks.getFlowsConfig,
  syncFormToMeta: mocks.syncToMeta,
}));
vi.mock("../services/audit.service", () => ({ logAudit: mocks.audit, extractRequestMeta: () => ({}) }));

const questions = [
  { id: "name", type: "SHORT_ANSWER", label: "Your name", required: true },
  { id: "email", type: "EMAIL", label: "Email", required: false },
];
const form = {
  id: "form-1", name: "Saved title", description: "Saved introduction", status: "DRAFT", questions,
  createdAt: new Date(), updatedAt: new Date(), metaFlowId: null,
};
let server: Server;
let url: string;
let formsUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, { userId: "owner-a", tenantId: "tenant-a", userRole: req.get("x-test-role") ?? UserRole.BUSINESS_ADMIN });
    next();
  });
  app.use("/api/v1/whatsapp-forms", router);
  app.use(errorHandler);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Forms HTTP fixture did not start.");
  formsUrl = `http://127.0.0.1:${address.port}/api/v1/whatsapp-forms`;
  url = `${formsUrl}/form-1/flow-json`;
});

describe("WhatsApp Flow import", () => {
  const sourceId = "123456789";
  const wabaId = "111111111";

  it("blocks agents and returns an unconfigured list when no account is connected", async () => {
    const forbidden = await fetch(`${formsUrl}/meta-flows`, { headers: { "x-test-role": UserRole.AGENT } });
    expect(forbidden.status).toBe(403);
    expect(mocks.getFlowsConfig).not.toHaveBeenCalled();
    const malformed = await fetch(`${formsUrl}/meta-flows?after=${"a".repeat(2049)}`);
    expect(malformed.status).toBe(400);
    expect(mocks.getFlowsConfig).not.toHaveBeenCalled();
    mocks.getFlowsConfig.mockResolvedValue(null);
    const response = await fetch(`${formsUrl}/meta-flows`);
    expect((await response.json()).data).toEqual({ configured: false, flows: [], nextCursor: null });
  });

  it("imports only a flow from the connected WABA into a tenant-owned unpublished draft", async () => {
    const originalFetch = globalThis.fetch;
    mocks.getFlowsConfig.mockResolvedValue({ wabaId, accessToken: "fixture-token" });
    mocks.create.mockImplementation(async ({ data }) => ({ ...form, ...data }));
    let ownerWaba = "222222222";
    const provider = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname === "127.0.0.1") return originalFetch(input, init);
      if (url.pathname.endsWith(`/${sourceId}`)) return Response.json({ id: sourceId, name: "Imported survey", whatsapp_business_account: { id: ownerWaba } });
      if (url.pathname.endsWith(`/${sourceId}/assets`)) return Response.json({ data: [{ asset_type: "FLOW_JSON", download_url: "https://mmg.whatsapp.net/flow.json" }] });
      if (url.hostname === "mmg.whatsapp.net") return Response.json({ screens: [{ id: "FORM", title: "Imported survey", layout: { children: [
        { type: "TextInput", name: "name", label: "Name" }, { type: "Image", src: "ignored" },
      ] } }] });
      throw new Error("Unexpected provider request");
    });
    const request = () => fetch(`${formsUrl}/import`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ metaFlowId: sourceId, tenantId: "foreign" }) });
    try {
      const denied = await request();
      expect(denied.status).toBe(404);
      expect(provider.mock.calls.some(([url]) => String(url).endsWith("/assets"))).toBe(false);
      expect(mocks.create).not.toHaveBeenCalled();
      ownerWaba = wabaId;
      const imported = await request();
      expect(imported.status).toBe(201);
      const { data } = await imported.json();
      expect(data.form).toMatchObject({ name: "Imported survey", status: "DRAFT", metaFlowId: null, questions: [{ id: "name", type: "SHORT_ANSWER", label: "Name", required: false }] });
      expect(data.skipped).toEqual(["Image"]);
      expect(mocks.getFlowsConfig).toHaveBeenCalledWith("tenant-a");
      expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "tenant-a" }) });
      expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", action: "CREATE", newValues: { importedFromMetaFlowId: sourceId, skipped: 1 } }));
      expect(mocks.syncToMeta).not.toHaveBeenCalled();
    } finally {
      provider.mockRestore();
    }
  });
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => vi.resetAllMocks());

function preview(body: unknown, role = UserRole.BUSINESS_ADMIN) {
  return fetch(url, {
    method: "POST", headers: { "content-type": "application/json", "x-test-role": role },
    body: JSON.stringify(body),
  });
}

describe("WhatsApp Form JSON preview", () => {
  it("shows unsaved edits in draft order and leaves the saved form and Meta untouched", async () => {
    mocks.findFirst.mockResolvedValue(form);
    const draftQuestions = [...questions].reverse().map((question) => ({ ...question, contactAttributeId: "internal-contact-field" }));
    const response = await preview({ name: "Draft title", description: null, questions: draftQuestions });
    expect(response.status).toBe(200);
    const { data } = await response.json();
    const [draft] = data.screens;
    expect(draft.title).toBe("Draft title");
    expect(draft.layout.children.map((child: { type: string; name?: string }) => child.name ?? child.type))
      .toEqual(["q_email", "q_name", "Footer"]);
    expect(JSON.stringify(data)).not.toContain("internal-contact-field");

    const savedResponse = await fetch(url);
    const [saved] = (await savedResponse.json()).data.screens;
    expect(saved.title).toBe("Saved title");
    expect(saved.layout.children.map((child: { type: string; name?: string }) => child.name ?? child.type))
      .toEqual(["TextBody", "q_name", "q_email", "Footer"]);
    expect(mocks.findFirst).toHaveBeenCalledWith({ where: { id: form.id, tenantId: "tenant-a" } });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.syncToMeta).not.toHaveBeenCalled();
  });

  it("applies the existing permission and tenant boundary and validates draft fields", async () => {
    expect((await preview({ questions }, UserRole.AGENT)).status).toBe(403);
    expect(mocks.findFirst).not.toHaveBeenCalled();
    mocks.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(form);
    expect((await preview({ questions, tenantId: "tenant-b" })).status).toBe(404);
    expect(mocks.findFirst).toHaveBeenLastCalledWith({ where: { id: form.id, tenantId: "tenant-a" } });
    expect((await preview({ questions: [{ type: "UNSUPPORTED" }] })).status).toBe(400);
  });

  it("previews new screens without writing and rejects ambiguous or invalid screen routing", async () => {
    mocks.findFirst.mockResolvedValue(form);
    const screens = [
      { id: "DETAILS", title: "Details", questions: [questions[0]] },
      { id: "CONTACT", title: "Contact", questions: [questions[1]] },
    ];
    const response = await preview({ screens });
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data.screens.map(({ id }: { id: string }) => id)).toEqual(["DETAILS", "CONTACT"]);
    expect(data.screens[0].layout.children[0].children.at(-1)["on-click-action"]).toMatchObject({ name: "navigate", next: { name: "CONTACT" } });
    expect((await preview({ questions, screens })).status).toBe(400);
    expect((await preview({ screens: [screens[0], screens[0]] })).status).toBe(400);
    expect((await preview({ screens: [{ ...screens[0], id: "SUCCESS" }] })).status).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.syncToMeta).not.toHaveBeenCalled();
  });
});
