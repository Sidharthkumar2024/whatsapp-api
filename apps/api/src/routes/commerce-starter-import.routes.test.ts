import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, Permissions, UserRole, getCommerceStarterCatalog } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import integrations from "./integrations.routes";

const mocks = vi.hoisted(() => ({ import: vi.fn() }));
vi.mock("../services/commerceStarterImport.service", async importOriginal => ({
  ...await importOriginal<typeof import("../services/commerceStarterImport.service")>(),
  importCommerceStarters: mocks.import,
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({
  requireFeature: (feature: string) => (req: Request, res: Response, next: NextFunction) => {
    if (req.get("x-disabled-feature") === feature) return res.status(403).json({ disabled: feature });
    next();
  },
}));

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    const permission = req.get("x-permissions");
    Object.assign(req, {
      userId: "fixture-user", tenantId: "tenant-a", userRole: UserRole.BUSINESS_ADMIN,
      ...(permission ? { customRole: { permissions: permission.split(",") } } : {}),
    });
    next();
  });
  app.use("/api/v1/integrations", integrations);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ failure: true });
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not start integration fixture.");
  base = `http://127.0.0.1:${address.port}/api/v1/integrations`;
});

afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.import.mockImplementation(async ({ starters }) => ({
    items: starters.map(({ id, kind }: { id: string; kind: string }) => ({ id, kind, resourceId: `resource-${id}`, created: true })),
  }));
});

function request(provider: string, body: unknown = {}, headers: Record<string, string> = {}) {
  return fetch(`${base}/${provider}/automation-starters/import`, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
  });
}

it.each(["shopify", "woocommerce", "shiprocket"] as const)("imports the %s pack for the scoped tenant", async provider => {
  const response = await request(provider);
  expect(response.status).toBe(200);
  const catalog = getCommerceStarterCatalog(provider);
  expect(await response.json()).toEqual({ success: true, data: {
    items: catalog.map(({ id, kind }) => ({ id, kind, resourceId: `resource-${id}`, created: true })),
  } });
  expect(mocks.import).toHaveBeenCalledWith(expect.objectContaining({
    tenantId: "tenant-a", provider, starters: catalog, actor: expect.objectContaining({ userId: "fixture-user" }),
  }));
});

it.each(["chairmanage_salon", "chairmanage_restaurant"] as const)("accepts the chosen drafts of the %s pack", async provider => {
  const items = getCommerceStarterCatalog(provider).map(({ id }) => id);
  expect((await request(provider, { items })).status).toBe(200);
});

it("requires each chosen artifact's permission, and applies the flow feature to chatbot imports", async () => {
  const catalog = getCommerceStarterCatalog("shopify");
  const template = catalog.find(item => item.kind === "template")!;
  const chatbot = catalog.find(item => item.kind === "chatbot")!;
  const form = catalog.find(item => item.kind === "form")!;
  const templateOnly = { "x-permissions": [Permissions.INTEGRATION_MANAGE, Permissions.TEMPLATE_SUBMIT].join(",") };
  expect((await request("shopify", { items: [template.id, form.id] }, templateOnly)).status).toBe(403);
  expect((await request("shopify", { items: [chatbot.id] }, { "x-disabled-feature": "flows" })).status).toBe(403);
  expect((await request("shopify", {}, { "x-disabled-feature": "integrations" })).status).toBe(403);
  expect(mocks.import).not.toHaveBeenCalled();
  expect((await request("shopify", { items: [template.id, template.id] }, { ...templateOnly, "x-disabled-feature": "flows" })).status).toBe(200);
  expect(mocks.import).toHaveBeenCalledWith(expect.objectContaining({ starters: [template] }));
});

it("rejects invalid provider, foreign item, and attempted tenant/activation overrides", async () => {
  const foreign = getCommerceStarterCatalog("shiprocket")[0];
  expect((await request("hubspot")).status).toBe(400);
  expect((await request("shopify", { items: [foreign.id] })).status).toBe(400);
  expect((await request("shopify", { items: [] })).status).toBe(400);
  expect((await request("shopify", { tenantId: "tenant-b", activate: true })).status).toBe(400);
  expect(mocks.import).not.toHaveBeenCalled();
});
