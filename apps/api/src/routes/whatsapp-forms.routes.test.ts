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

const mocks = vi.hoisted(() => ({ findFirst: vi.fn(), update: vi.fn(), syncToMeta: vi.fn() }));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: { whatsAppForm: { findFirst: mocks.findFirst, update: mocks.update } },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/whatsappFlowsApi.service", async (importOriginal) => ({
  ...await importOriginal<typeof import("../services/whatsappFlowsApi.service")>(),
  syncFormToMeta: mocks.syncToMeta,
}));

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
  url = `http://127.0.0.1:${address.port}/api/v1/whatsapp-forms/form-1/flow-json`;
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
