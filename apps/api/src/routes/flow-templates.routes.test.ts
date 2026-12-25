import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole, getCommerceStarterCatalog } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import router from "./flow-templates.routes";

const mocks = vi.hoisted(() => ({
  findTemplate: vi.fn(),
  listTemplates: vi.fn(),
  createFlow: vi.fn(),
  logAudit: vi.fn(),
  loadCustomizedDefinition: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    flowTemplate: { findFirst: mocks.findTemplate, findMany: mocks.listTemplates },
    chatbotFlow: { create: mocks.createFlow },
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({
  requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/audit.service", () => ({ logAudit: mocks.logAudit, extractRequestMeta: () => ({}) }));
vi.mock("../services/flowTemplateInstaller.service", () => ({
  loadCustomizedDefinition: mocks.loadCustomizedDefinition,
}));

const nodes = [
  { id: "start", type: "START", config: {}, next: "notify" },
  { id: "notify", type: "NOTIFY_AGENT", config: { title: "Test notice" } },
];

const definitions = {
  legacy: { nodes },
  keyword: { nodes, starterTrigger: { trigger: "keyword", triggerKeywords: ["feedback"] } },
  shopify: { nodes, starterTrigger: { trigger: "shopify_order_paid" } },
  shiprocket: { nodes, starterTrigger: { trigger: "shiprocket_shipment_status" } },
  broken: { nodes: [{ id: "start", type: "START", config: {}, branches: { invalid: "missing" } }] },
};

let server: Server;
let url: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, {
      tenantId: req.get("x-test-tenant"),
      userId: "tester",
      userRole: req.get("x-test-role") ?? UserRole.BUSINESS_ADMIN,
    });
    next();
  });
  app.use("/flow-templates", router);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Starter install fixture did not start.");
  url = `http://127.0.0.1:${address.port}/flow-templates`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listTemplates.mockResolvedValue([{ id: "legacy", slug: "legacy", name: "Legacy starter", industry: "salon", description: null, createdAt: new Date() }]);
  mocks.findTemplate.mockImplementation(async ({ where }) => {
    const definition = definitions[where.slug as keyof typeof definitions];
    return definition ? { slug: where.slug, name: where.slug, description: null, definition: JSON.stringify(definition) } : null;
  });
  mocks.createFlow.mockImplementation(async ({ data }) => ({ ...data, id: "draft" }));
});

function install(slug: string, body: Record<string, unknown> = {}, role: UserRole = UserRole.BUSINESS_ADMIN, ai = false) {
  return fetch(`${url}/${slug}/install${ai ? "-with-ai" : ""}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-tenant": "tenant-b", "x-test-role": role },
    body: JSON.stringify(body),
  });
}

describe("install chatbot starters", () => {
  it("lists and previews commerce starters and installs them individually as drafts", async () => {
    const commerce = getCommerceStarterCatalog("woocommerce").find(item => item.kind === "chatbot" && item.draft.trigger === "woo_order_completed");
    if (!commerce || commerce.kind !== "chatbot") throw new Error("Expected a WooCommerce completion starter.");

    const listing = await fetch(url);
    expect(listing.status).toBe(200);
    expect((await listing.json()).data).toEqual(expect.arrayContaining([
      expect.objectContaining({ slug: "legacy" }),
      expect.objectContaining({ slug: commerce.id, name: commerce.draft.name, industry: "ecommerce" }),
    ]));
    const detail = await fetch(`${url}/${commerce.id}`);
    expect((await detail.json()).data.definition.starterTrigger.trigger).toBe("woo_order_completed");
    expect((await install(commerce.id)).status).toBe(201);
    expect(mocks.createFlow).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: "tenant-b", trigger: "woo_order_completed", isActive: false, isPublished: false,
    }) });
  });

  it("installs the Shiprocket starter with its shipment trigger", async () => {
    const response = await fetch(`${url}/shiprocket/install`, { method: "POST", headers: { "content-type": "application/json", "x-test-tenant": "tenant-a" }, body: "{}" });
    expect(response.status).toBe(201);
    expect(mocks.createFlow.mock.calls[0][0].data).toMatchObject({ trigger: "shiprocket_shipment_status", isActive: false });
  });

  it("installs Shopify's event trigger as an inactive, unpublished draft in the requested tenant", async () => {
    const response = await install("shopify");
    expect(response.status).toBe(201);
    expect(mocks.findTemplate).toHaveBeenCalledWith({ where: { slug: "shopify", isPublic: true } });
    expect(mocks.createFlow).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: "tenant-b", trigger: "shopify_order_paid", triggerKeywords: [], isActive: false, isPublished: false,
    }) });
    expect(mocks.logAudit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-b", resourceId: "draft" }));
  });

  it("preserves manual defaults for legacy definitions and gives callers precedence over defaults", async () => {
    expect((await install("legacy")).status).toBe(201);
    expect(mocks.createFlow.mock.calls[0][0].data).toMatchObject({ trigger: "manual", triggerKeywords: [] });
    expect((await install("keyword")).status).toBe(201);
    expect(mocks.createFlow.mock.calls[1][0].data).toMatchObject({ trigger: "keyword", triggerKeywords: ["feedback"] });
    expect((await install("keyword", { trigger: "manual" })).status).toBe(201);
    expect(mocks.createFlow.mock.calls[2][0].data).toMatchObject({ trigger: "manual", triggerKeywords: [] });
    expect((await install("keyword", { triggerKeywords: ["rate"] })).status).toBe(201);
    expect(mocks.createFlow.mock.calls[3][0].data).toMatchObject({ trigger: "keyword", triggerKeywords: ["rate"] });
  });

  it("applies the same defaults for customized installs and never publishes them", async () => {
    mocks.loadCustomizedDefinition.mockResolvedValue({
      templateName: "Shopify notice", templateDescription: null, result: { definition: definitions.shopify, source: "fallback" },
    });
    expect((await install("shopify", {}, UserRole.BUSINESS_ADMIN, true)).status).toBe(201);
    expect(mocks.createFlow.mock.calls[0][0].data).toMatchObject({
      tenantId: "tenant-b", trigger: "shopify_order_paid", isActive: false, isPublished: false,
    });
  });

  it("rejects staff with no publish permission and invalid stored branch targets before writing a draft", async () => {
    expect((await install("shopify", {}, UserRole.TEAM_LEAD)).status).toBe(403);
    expect((await install("broken")).status).toBe(400);
    expect(mocks.createFlow).not.toHaveBeenCalled();
  });
});
