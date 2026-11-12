import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import router from "./whitelabel.routes";

const mocks = vi.hoisted(() => ({ findUnique: vi.fn(), update: vi.fn(), upsert: vi.fn(), audit: vi.fn(), deleteSmtp: vi.fn() }));

vi.mock("@nexaflow/db", () => ({ prisma: { branding: mocks } }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/partnerSmtp.service", () => ({
  deletePartnerSmtp: mocks.deleteSmtp, getPartnerSmtp: vi.fn(), savePartnerSmtp: vi.fn(), testPartnerSmtp: vi.fn(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: mocks.audit, extractRequestMeta: () => ({}) }));

const existing = {
  id: "branding-a",
  tenantId: "partner-a",
  primaryColor: "#111111",
  secondaryColor: "#222222",
  accentColor: "#333333",
  fontFamily: "Outfit",
  logoUrl: "https://example.test/logo.png",
  logoSquareUrl: "https://example.test/square.png",
  faviconUrl: "https://example.test/favicon.ico",
  fontUrl: "https://example.test/font.woff2",
  customCss: "body { line-height: 1.5; }",
};
const defaults = {
  primaryColor: "#0066cc",
  secondaryColor: "#f0f0f0",
  accentColor: "#ff6600",
  fontFamily: "Inter",
};

let server: Server;
let resetUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, {
      userId: "partner-user",
      tenantId: existing.tenantId,
      userRole: UserRole.WHITE_LABEL_ADMIN,
      partnerRole: req.get("x-test-partner-role") ?? "OWNER",
    });
    next();
  });
  app.use("/api/v1/partner/whitelabel", router);
  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500)
      .json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("White Label HTTP fixture did not start.");
  resetUrl = `http://127.0.0.1:${address.port}/api/v1/partner/whitelabel/reset`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findUnique.mockResolvedValue(existing);
  mocks.update.mockImplementation(async ({ data }) => ({ ...existing, ...data }));
  mocks.upsert.mockImplementation(async ({ update }) => ({ ...existing, ...update }));
});

function reset(body: object, role = "OWNER") {
  return fetch(resetUrl, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-partner-role": role },
    body: JSON.stringify(body),
  });
}

describe("White Label branding reset", () => {
  it("resets only theme fields in one tenant-scoped write and returns branding directly", async () => {
    const response = await reset({ scope: "theme" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { ...existing, ...defaults } });
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).toHaveBeenCalledWith({
      where: { tenantId: existing.tenantId },
      create: { tenantId: existing.tenantId, ...defaults },
      update: defaults,
    });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: existing.tenantId, resourceId: existing.id, newValues: { resetScope: "theme" },
    }));
  });

  it("keeps single-field reset, validates the reset request and rejects partner staff", async () => {
    expect((await reset({})).status).toBe(400);
    expect((await reset({ scope: "theme" }, "STAFF")).status).toBe(403);
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();

    const response = await reset({ field: "primaryColor" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, data: { ...existing, primaryColor: defaults.primaryColor } });
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update).toHaveBeenCalledWith({
      where: { tenantId: existing.tenantId }, data: { primaryColor: defaults.primaryColor },
    });
  });
});

describe("White Label partner SMTP and profile", () => {
  const url = (path: string) => resetUrl.replace(/\/reset$/, path);

  it("removes SMTP settings instead of treating 'smtp' as a branding field", async () => {
    const response = await fetch(url("/smtp"), { method: "DELETE", headers: { "x-test-partner-role": "OWNER" } });
    expect(response.status).toBe(200);
    expect(mocks.deleteSmtp).toHaveBeenCalledWith(existing.tenantId);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("rejects non-http links and clears fields sent as empty strings", async () => {
    const put = (body: object) => fetch(url("/profile"), {
      method: "PUT", headers: { "content-type": "application/json", "x-test-partner-role": "OWNER" }, body: JSON.stringify(body),
    });
    expect((await put({ termsUrl: "javascript:alert(1)" })).status).toBe(400);
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect((await put({ brandName: "Acme Chat", privacyUrl: "" })).status).toBe(200);
    expect(mocks.upsert.mock.calls[0][0].update).toEqual({ brandName: "Acme Chat", privacyUrl: null });
  });
});
