import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import router from "./whitelabel.routes";

const mocks = vi.hoisted(() => ({ findUnique: vi.fn(), update: vi.fn(), upsert: vi.fn(), audit: vi.fn(), deleteSmtp: vi.fn(), firstTerm: vi.fn() }));
const setupMocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  partner: vi.fn(),
  findDomain: vi.fn(),
  createDomain: vi.fn(),
  readDomainStatus: vi.fn(),
  checkDomain: vi.fn(),
  applyDns: vi.fn(),
  probePortal: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexaflow/db")>()),
  prisma: { tenant: { findFirst: mocks.firstTerm }, branding: mocks, $transaction: setupMocks.transaction, domain: { findFirst: setupMocks.readDomainStatus } },
}));
vi.mock("../services/domain.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/domain.service")>()),
  checkDomain: setupMocks.checkDomain,
}));
vi.mock("../services/whiteLabelInfrastructure.service", () => ({ applyWhiteLabelSetupDns: setupMocks.applyDns }));
vi.mock("../services/flow/flowHttp", () => ({ requestPublicUrl: setupMocks.probePortal }));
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
let setupUrl: string;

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
  setupUrl = `http://127.0.0.1:${address.port}/api/v1/partner/whitelabel/setup`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.firstTerm.mockResolvedValue({ partnerFirstTermPaymentRequired: false, partnerTierPaidUntil: null });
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

function setup(body: object, role = "OWNER") {
  return fetch(setupUrl, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-partner-role": role },
    body: JSON.stringify(body),
  });
}

describe("White Label customer portal setup", () => {
  const partner = { status: "ACTIVE", partnerTier: { whiteLabel: true, isActive: true, feePaise: 0, termMonths: 12 }, domainAsleepSince: null };
  const pending = {
    id: "domain-1", tenantId: existing.tenantId, domain: "app.brand.example",
    portalType: "CUSTOMER", status: "PENDING_DNS", dnsStatus: "PENDING", sslStatus: "PENDING",
    cnameHost: "app.brand.example", cnameValue: "cname.nexaflow.ai",
    txtHost: "_nexaflow_verify.app.brand.example", txtValue: "nexaflow-verify=existing",
  };

  beforeEach(() => {
    setupMocks.transaction.mockImplementation(async (fn) => fn({
      tenant: { findFirst: setupMocks.partner },
      domain: { findUnique: setupMocks.findDomain, create: setupMocks.createDomain },
      branding: { upsert: mocks.upsert },
    }));
    setupMocks.partner.mockResolvedValue(partner);
    setupMocks.findDomain.mockResolvedValue(null);
    setupMocks.createDomain.mockImplementation(async ({ data }) => ({ ...pending, ...data }));
    setupMocks.checkDomain.mockResolvedValue(pending);
    setupMocks.probePortal.mockResolvedValue({ status: 200, body: "nexaflow-white-label" });
  });

  it("reserves an exact hostname, saves the brand and returns DNS instructions without writes to Cloudflare by default", async () => {
    const response = await setup({ domain: " APP.Brand.Example ", branding: { brandName: "Acme", primaryColor: "#116644" } });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ data: {
      branding: { brandName: "Acme", primaryColor: "#116644" },
      domain: { domain: pending.domain, records: [{ type: "CNAME", host: pending.domain }, { type: "TXT", host: pending.txtHost }] },
      checkFailed: false, dns: null, loginUrl: null,
    } });
    expect(setupMocks.createDomain).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: existing.tenantId, portalType: "CUSTOMER" }) });
    expect(setupMocks.applyDns).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ resource: "WhiteLabelSetup", resourceId: pending.id }));
  });

  it("reuses the existing reservation and offers the branded login only after a successful check", async () => {
    setupMocks.findDomain.mockResolvedValue(pending);
    setupMocks.applyDns.mockResolvedValue({ status: "configured", recordsCreated: 1 });
    setupMocks.checkDomain.mockResolvedValue({ ...pending, status: "LIVE", sslStatus: "ACTIVE", dnsStatus: "TXT_VERIFIED" });
    const response = await setup({ domain: pending.domain, applyDns: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: {
      dns: { status: "configured", recordsCreated: 1 },
      loginUrl: `https://${pending.domain}/login`,
    } });
    expect(setupMocks.createDomain).not.toHaveBeenCalled();
    expect(setupMocks.applyDns).toHaveBeenCalledWith({ partnerTenantId: existing.tenantId, domainId: pending.id, actorUserId: "partner-user" });
  });

  it("retains records for retry when checking fails and hides the link for a paused partner", async () => {
    setupMocks.findDomain.mockResolvedValue(pending);
    setupMocks.checkDomain.mockRejectedValueOnce(new Error("temporary resolver failure"));
    expect(await (await setup({ domain: pending.domain })).json()).toMatchObject({ data: { checkFailed: true, domain: { records: expect.any(Array) }, loginUrl: null } });
    setupMocks.partner.mockResolvedValue({ ...partner, domainAsleepSince: new Date() });
    setupMocks.checkDomain.mockResolvedValue({ ...pending, status: "LIVE" });
    expect(await (await setup({ domain: pending.domain })).json()).toMatchObject({ data: { paused: true, loginUrl: null } });
    expect(setupMocks.probePortal).not.toHaveBeenCalled();
  });

  it("keeps branded login unavailable until HTTPS routes to this app", async () => {
    setupMocks.findDomain.mockResolvedValue(pending);
    setupMocks.checkDomain.mockResolvedValue({ ...pending, status: "LIVE" });
    setupMocks.probePortal.mockResolvedValue({ status: 200, body: "unrelated server" });
    expect(await (await setup({ domain: pending.domain })).json()).toMatchObject({ data: { domain: { status: "LIVE" }, loginUrl: null } });
    expect(setupMocks.probePortal).toHaveBeenCalledWith(`https://${pending.domain}/api/white-label-ready`, expect.objectContaining({ method: "GET", maxResponseBytes: 128 }));
  });

  it("reads a completed setup after the worker updates it and scopes the lookup to the owner", async () => {
    const url = `${setupUrl}/${pending.id}`;
    setupMocks.readDomainStatus.mockResolvedValueOnce(null);
    expect((await fetch(url)).status).toBe(404);
    expect(setupMocks.readDomainStatus).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: pending.id, tenantId: existing.tenantId, portalType: "CUSTOMER", tenant: { type: "WHITE_LABEL", status: "ACTIVE" } },
    }));
    setupMocks.readDomainStatus.mockResolvedValueOnce({ ...pending, status: "LIVE", tenant: { domainAsleepSince: null } });
    expect(await (await fetch(url)).json()).toMatchObject({ data: { loginUrl: `https://${pending.domain}/login` } });
    expect(setupMocks.checkDomain).not.toHaveBeenCalled();
    expect(setupMocks.transaction).not.toHaveBeenCalled();
  });

  it("blocks foreign domains, non-owners and tiers without white label before branding or DNS writes", async () => {
    expect((await setup({ domain: pending.domain }, "ADMIN")).status).toBe(403);
    setupMocks.findDomain.mockResolvedValue({ ...pending, tenantId: "another-partner" });
    expect((await setup({ domain: pending.domain, applyDns: true })).status).toBe(409);
    setupMocks.partner.mockResolvedValue({ ...partner, partnerTier: { ...partner.partnerTier, whiteLabel: false } });
    expect((await setup({ domain: pending.domain })).status).toBe(403);
    setupMocks.partner.mockResolvedValue({
      ...partner, partnerTierSince: new Date("2020-01-01"), partnerTierPaidUntil: null,
      partnerTier: { ...partner.partnerTier, feePaise: 1000 },
    });
    expect((await setup({ domain: pending.domain })).status).toBe(403);
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(setupMocks.applyDns).not.toHaveBeenCalled();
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


it("blocks a newly registered unpaid White-label owner before any setup, theme or SMTP work", async () => {
  mocks.firstTerm.mockResolvedValue({ partnerFirstTermPaymentRequired: true, partnerTierPaidUntil: null });
  expect((await reset({ scope: "theme" })).status).toBe(403);
  expect((await setup({ domain: "app.brand.example" })).status).toBe(403);
  expect((await fetch(setupUrl.replace(/\/setup$/, "/smtp"), { method: "DELETE" })).status).toBe(403);
  expect(setupMocks.transaction).not.toHaveBeenCalled();
  expect(mocks.upsert).not.toHaveBeenCalled();
  expect(mocks.deleteSmtp).not.toHaveBeenCalled();
});
