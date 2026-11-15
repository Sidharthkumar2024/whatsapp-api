import { type Server } from "node:http";
import express, { type NextFunction, type Response } from "express";
import { ApiError, Permissions, UserRole } from "@nexaflow/shared";
import { CmsContentStatus, Prisma } from "@nexaflow/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { type RequestWithAuth } from "../middleware/auth";
import adminRouter from "./admin-template-starters.routes";
import customerRouter from "./templates.routes";
import { listContent, listPublished } from "../services/cms.service";

const db = vi.hoisted(() => ({
  findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), transaction: vi.fn(),
  templateFind: vi.fn(), templateCreate: vi.fn(), templateUpdateMany: vi.fn(), templateFindOrThrow: vi.fn(), audit: vi.fn(),
  messageGroupBy: vi.fn(), translate: vi.fn(),
  tenantFind: vi.fn(), gifCapability: vi.fn(), prepareMedia: vi.fn(),
}));
vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: {
    cmsContent: { findMany: db.findMany, findFirst: db.findFirst, create: db.create, update: db.update },
    whatsAppTemplate: { findFirst: db.templateFind, create: db.templateCreate, updateMany: db.templateUpdateMany, findFirstOrThrow: db.templateFindOrThrow },
    message: { groupBy: db.messageGroupBy },
    tenant: { findUnique: db.tenantFind },
    $transaction: db.transaction,
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (!req.get("x-test-role")) return next(new ApiError("UNAUTHORIZED", 401, "Authentication required"));
    req.userId = "user-a";
    req.userRole = req.get("x-test-role") as UserRole;
    req.tenantId = req.get("x-test-tenant") ?? "tenant-a";
    req.platformRole = req.get("x-test-platform-role") as RequestWithAuth["platformRole"];
    if (req.get("x-test-restricted")) {
      req.customRole = { permissions: [Permissions.CONVERSATION_READ], chatScope: "all", teamId: null, numberIds: ["number-a"], maskPhone: false, allowExport: false };
    }
    next();
  },
  requireTenantScope: (_req: RequestWithAuth, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: db.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/ai.service", () => ({ runTenantLlmJson: db.translate }));
vi.mock("../services/whatsappTemplateSync.service", () => ({}));
vi.mock("../services/features.service", () => ({}));
vi.mock("../services/templateMedia.service", () => ({ prepareMetaTemplateMedia: db.prepareMedia }));
vi.mock("../services/whatsapp/metaMarketingMessages", () => ({ canUseNativeGifTemplates: db.gifCapability }));

const savedId = "custom-1313456a-7464-4143-b511-c130916770a8";
const starter = {
  title: "Booking confirmation", name: "test_booking_confirmation", category: "UTILITY",
  language: "en_US", industry: "salon", body: "Hi {{1}}, your booking is confirmed.", samples: { 1: "Asha" },
};
const storedDraft = {
  id: savedId, locale: starter.language, title: starter.title, body: starter.body, publishedAt: null,
  data: { name: starter.name, category: starter.category, industry: starter.industry, samples: starter.samples },
  status: CmsContentStatus.DRAFT,
};
const catalogFilter = { type: "PAGE", slug: { startsWith: "whatsapp-starter-" }, id: { startsWith: "custom-" } };
const transaction = {
  cmsContent: { findFirst: db.findFirst, update: db.update },
  whatsAppTemplate: { findFirst: db.templateFind, create: db.templateCreate },
};
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/admin/template-starters", adminRouter);
  app.use("/api/v1/templates", customerRouter);
  app.use((error: ApiError | ZodError, _req: RequestWithAuth, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Template HTTP fixture did not start.");
  base = `http://127.0.0.1:${address.port}/api/v1`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  db.transaction.mockImplementation((callback) => callback(transaction));
  db.findMany.mockResolvedValue([]);
});

function request(path: string, role?: UserRole, options?: { method?: string; body?: unknown; platformRole?: string; tenant?: string; restricted?: boolean }) {
  const headers = new Headers({ "content-type": "application/json" });
  if (role) headers.set("x-test-role", role);
  if (options?.platformRole) headers.set("x-test-platform-role", options.platformRole);
  if (options?.tenant) headers.set("x-test-tenant", options.tenant);
  if (options?.restricted) headers.set("x-test-restricted", "true");
  return fetch(`${base}${path}`, { method: options?.method, headers, body: JSON.stringify(options?.body) });
}

describe("recorded template performance", () => {
  it("counts recorded attempts and cumulative delivery from outbound statuses within the authenticated workspace", async () => {
    db.messageGroupBy.mockResolvedValue([
      { templateId: "template-a", status: "SENT", _count: { _all: 2 } },
      { templateId: "template-a", status: "DELIVERED", _count: { _all: 3 } },
      { templateId: "template-a", status: "READ", _count: { _all: 4 } },
      { templateId: "template-a", status: "FAILED", _count: { _all: 1 } },
      { templateId: "template-b", status: "FAILED", _count: { _all: 2 } },
    ]);
    const result = await request("/templates/performance", UserRole.TEAM_LEAD, { tenant: "workspace-b" });
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(await result.json()).toEqual({ success: true, data: [
      { templateId: "template-a", attempts: 10, sent: 9, delivered: 7, read: 4, failed: 1 },
      { templateId: "template-b", attempts: 2, sent: 0, delivered: 0, read: 0, failed: 2 },
    ] });
    expect(db.messageGroupBy).toHaveBeenCalledWith(expect.objectContaining({ where: {
      direction: "OUTBOUND", conversation: { tenantId: "workspace-b" }, template: { tenantId: "workspace-b" },
      status: { in: ["SENT", "DELIVERED", "READ", "FAILED"] },
    } }));
  });

  it("does not aggregate workspace-wide data for agents or number-restricted team leads", async () => {
    expect((await request("/templates/performance", UserRole.AGENT)).status).toBe(403);
    expect((await request("/templates/performance", UserRole.TEAM_LEAD, { restricted: true })).status).toBe(403);
    expect(db.messageGroupBy).not.toHaveBeenCalled();
  });
});

describe("shared template starters", () => {
  it("keeps the admin catalog role-gated and reads the same published rows across customer tenants", async () => {
    expect((await request("/templates/starters")).status).toBe(401);
    expect((await request("/admin/template-starters", UserRole.BUSINESS_ADMIN)).status).toBe(403);
    expect((await request("/templates/starters", UserRole.AGENT)).status).toBe(403);
    expect(db.findMany).not.toHaveBeenCalled();
    db.findMany.mockImplementation(({ where }) => [{ ...storedDraft, status: CmsContentStatus.PUBLISHED }, ...(!where.status ? [storedDraft] : [])]);
    const customerA = await request("/templates/starters", UserRole.BUSINESS_ADMIN, { tenant: "a" });
    const customerB = await request("/templates/starters", UserRole.TEAM_LEAD, { tenant: "b" });
    expect(customerA.headers.get("cache-control")).toBe("private, no-store");
    expect(await customerA.json()).toEqual(await customerB.json());
    expect(db.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { ...catalogFilter, status: "PUBLISHED" } }));
    const admin = await request("/admin/template-starters", UserRole.SUPER_ADMIN, { platformRole: "AUDITOR" });
    expect((await admin.json()).data.map((item: { published: boolean }) => item.published)).toEqual([true, false]);
  });

  it("validates examples, creates an audited draft, and permits a separate publish action", async () => {
    const invalid = await request("/admin/template-starters", UserRole.SUPER_ADMIN, { method: "POST", body: { ...starter, samples: {} } });
    expect(invalid.status).toBe(400);
    expect(db.create).not.toHaveBeenCalled();
    const forbidden = await request("/admin/template-starters", UserRole.SUPER_ADMIN, { method: "POST", body: starter, platformRole: "AUDITOR" });
    expect(forbidden.status).toBe(403);
    db.create.mockResolvedValue(storedDraft);
    const draft = await request("/admin/template-starters", UserRole.SUPER_ADMIN, { method: "POST", body: starter, platformRole: "OPERATIONS" });
    expect(draft.status).toBe(201);
    expect((await draft.json()).data).toMatchObject({ id: savedId, published: false });
    expect(db.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ id: expect.stringMatching(/^custom-/), status: "DRAFT", locale: "en_US" }) }));
    db.findFirst.mockResolvedValue(storedDraft);
    db.update.mockResolvedValue({ ...storedDraft, status: CmsContentStatus.PUBLISHED });
    const published = await request(`/admin/template-starters/${savedId}`, UserRole.SUPER_ADMIN, { method: "PATCH", body: { published: true } });
    expect((await published.json()).data).toMatchObject({ id: savedId, published: true });
    expect(db.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(db.audit).toHaveBeenLastCalledWith(expect.objectContaining({ tenantId: null, resourceId: savedId, action: "UPDATE" }));
  });

  it("keeps starter rows out of normal website lists and returns 409 for concurrent duplicate edits", async () => {
    await listContent();
    await listPublished();
    expect(db.findMany.mock.calls.map(([args]) => args.where.NOT)).toEqual([catalogFilter, catalogFilter]);
    db.create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" }));
    expect((await request("/admin/template-starters", UserRole.SUPER_ADMIN, { method: "POST", body: starter })).status).toBe(409);
    db.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("retry", { code: "P2034", clientVersion: "test" }));
    expect((await request(`/admin/template-starters/${savedId}`, UserRole.SUPER_ADMIN, { method: "PATCH", body: { published: false } })).status).toBe(409);
    expect(db.audit).not.toHaveBeenCalled();
  });
});

describe("template language copies", () => {
  const source = {
    name: "order_ready", language: "en_US", category: "UTILITY", templateType: "CUSTOM",
    headerType: "TEXT", headerText: "Order {{1}}", bodyText: "Your order is ready, {{1}}.",
    footerText: "Thank you", buttons: [{ type: "URL", text: "View order", url: "https://example.test/order" }],
  };
  const clone = () => request("/templates/source/clone", UserRole.BUSINESS_ADMIN, {
    method: "POST", body: { language: "es", translate: true },
  });

  it("creates a translated draft with the same variables and button destination", async () => {
    db.templateFind.mockResolvedValueOnce(source).mockResolvedValue(null);
    db.translate.mockResolvedValue({ texts: ["Tu pedido está listo, {{1}}.", "Pedido {{1}}", "Gracias", "Ver pedido"] });
    db.templateCreate.mockResolvedValue({ id: "copy" });
    expect((await clone()).status).toBe(201);
    expect(db.templateCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      status: "DRAFT", language: "es", headerText: "Pedido {{1}}", bodyText: "Tu pedido está listo, {{1}}.",
      footerText: "Gracias", buttons: [{ type: "URL", text: "Ver pedido", url: "https://example.test/order" }],
    }) });
  });

  it("creates no draft when the translation drops a placeholder", async () => {
    db.templateFind.mockResolvedValueOnce(source).mockResolvedValue(null);
    db.translate.mockResolvedValue({ texts: ["Tu pedido está listo.", "Pedido {{1}}", "Gracias", "Ver pedido"] });
    expect((await clone()).status).toBe(422);
    expect(db.templateCreate).not.toHaveBeenCalled();
  });

  it.each(["APPROVED", "SUBMITTED"])("rejects editing a %s template", async (status) => {
    db.templateFind.mockResolvedValue({ ...source, status });
    const response = await request("/templates/source", UserRole.BUSINESS_ADMIN, {
      method: "PATCH", body: { bodyText: "Updated body" },
    });
    expect(response.status).toBe(409);
    expect(db.templateUpdateMany).not.toHaveBeenCalled();
  });
});

describe("template drafts", () => {
  const payload = {
    name: "account_login", category: "AUTHENTICATION", templateType: "OTP", language: "hi",
    bodyText: "आपका सत्यापन कोड {{1}} है।", footerText: "यह कोड 5 मिनट में समाप्त होगा।",
    samples: { authentication: { addSecurityRecommendation: true, codeExpirationMinutes: 5 } },
  };

  it("stores a Standard location header without a media URL or header text", async () => {
    db.templateFind.mockResolvedValue(null);
    db.templateCreate.mockResolvedValue({ id: "store-directions", headerType: "LOCATION" });
    const template = { name: "store_directions", category: "UTILITY", headerType: "LOCATION", bodyText: "Directions to our store." };
    expect((await request("/templates", UserRole.BUSINESS_ADMIN, { method: "POST", body: template })).status).toBe(201);
    expect(db.templateCreate).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: "tenant-a", headerType: "LOCATION", headerText: null, headerMediaUrl: null,
    }) });
  });

  it.each(["AUTHENTICATION", "CAROUSEL"])("rejects the location header for %s", async (unsupported) => {
    const template = { name: "store_directions", headerType: "LOCATION", bodyText: "Directions to our store.",
      ...(unsupported === "AUTHENTICATION" ? { category: unsupported } : { category: "MARKETING", templateType: unsupported }),
    };
    expect((await request("/templates", UserRole.BUSINESS_ADMIN, { method: "POST", body: template })).status).toBe(400);
    expect(db.templateCreate).not.toHaveBeenCalled();
  });

  const gif = { name: "store_launch", category: "MARKETING", headerType: "GIF", bodyText: "A new shop opens on Friday.",
    headerMediaUrl: "https://cdn.example.test/launch.mp4" };

  it("saves a Marketing GIF header draft independently of Meta capabilities", async () => {
    db.templateFind.mockResolvedValue(null);
    db.templateCreate.mockResolvedValue({ id: "gif-draft", headerType: "GIF" });
    expect((await request("/templates", UserRole.BUSINESS_ADMIN, { method: "POST", body: gif })).status).toBe(201);
    expect(db.templateCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ headerType: "GIF", headerMediaUrl: gif.headerMediaUrl }) });
    expect(db.gifCapability).not.toHaveBeenCalled();
  });

  it.each([{ category: "UTILITY" }, { templateType: "CAROUSEL" }])("rejects a non-standard-Marketing GIF draft (%j)", async (override) => {
    expect((await request("/templates", UserRole.BUSINESS_ADMIN, { method: "POST", body: { ...gif, ...override } })).status).toBe(400);
    expect(db.templateCreate).not.toHaveBeenCalled();
  });

  it("checks GIF eligibility before uploading any sample or claiming the draft", async () => {
    db.templateFind.mockResolvedValue({ ...gif, id: "gif-draft", status: "DRAFT", templateType: "CUSTOM", buttons: [], carousel: [] });
    db.tenantFind.mockResolvedValue({ wabaId: "waba-id", wabaPhoneNumber: "phone-id", wabaAccessToken: "fixture-token" });
    db.gifCapability.mockResolvedValue(false);
    const result = await request("/templates/gif-draft/submit", UserRole.BUSINESS_ADMIN, { method: "POST" });
    expect(result.status).toBe(400);
    expect(await result.json()).toMatchObject({ error: expect.stringContaining("Marketing Messages") });
    expect(db.gifCapability).toHaveBeenCalledWith("tenant-a", { phoneNumberId: "phone-id", accessToken: "fixture-token" });
    expect(db.prepareMedia).not.toHaveBeenCalled();
    expect(db.templateUpdateMany).not.toHaveBeenCalled();
  });

  it("uses tenant, name and language for draft uniqueness and persists native auth options", async () => {
    db.templateFind.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "existing" });
    db.templateCreate.mockResolvedValue({ id: "saved-otp" });
    expect((await request("/templates", UserRole.BUSINESS_ADMIN, { method: "POST", body: payload })).status).toBe(201);
    expect(db.templateFind).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", name: payload.name, language: "hi" } }));
    expect(db.templateCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ samples: payload.samples, templateType: "OTP" }) });
    expect((await request("/templates", UserRole.BUSINESS_ADMIN, { method: "POST", body: payload })).status).toBe(409);
  });

  it("keeps OTP options and its footer when an older draft editor omits them", async () => {
    db.templateFind.mockResolvedValue({ id: "saved-otp", ...payload, status: "DRAFT", metaTemplateId: null });
    db.templateUpdateMany.mockResolvedValue({ count: 1 });
    db.templateFindOrThrow.mockResolvedValue({ id: "saved-otp" });
    expect((await request("/templates/saved-otp", UserRole.BUSINESS_ADMIN, {
      method: "PATCH", body: { bodyText: payload.bodyText, samples: { body: ["123456"] } },
    })).status).toBe(200);
    expect(db.templateUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
      samples: { ...payload.samples, body: ["123456"] }, footerText: payload.footerText,
    }) }));
  });
});
