import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import { prisma } from "@nexaflow/db";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import tenants from "./tenants.routes";

vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req, { userId: "fixture-actor", userRole: req.get("x-test-user-role") ?? UserRole.SUPER_ADMIN });
    next();
  },
}));
vi.mock("../services/auth.service", () => ({ authService: {} }));

describe.skipIf(process.env.NEXAFLOW_COMMERCE_DB_TEST !== "1")("Super Admin customer directories on PostgreSQL", () => {
  const prefix = `customer-scopes-${randomUUID()}`;
  const tenantIds: string[] = [];
  let api: string;
  let server: Server | undefined;
  let ids: Record<string, string>;
  let isolatedDatabase = false;

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (url.hostname !== "127.0.0.1" || url.port !== "55432" || !url.pathname.startsWith("/nexaflow_commerce_")) {
      throw new Error("An isolated local commerce database is required.");
    }
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (!override) continue;
      const target = new URL(override);
      if (target.hostname !== url.hostname || target.port !== url.port || target.pathname !== url.pathname) {
        throw new Error("Database overrides must point to the same isolated local commerce database.");
      }
    }
    isolatedDatabase = true;

    const resellerTier = await prisma.partnerTier.create({ data: { code: `${prefix}-reseller`, name: "Reseller fixture" } });
    const whiteLabelTier = await prisma.partnerTier.create({ data: { code: `${prefix}-white-label`, name: "White-label fixture", whiteLabel: true } });
    const createTenant = async (name: string, data: Omit<Parameters<typeof prisma.tenant.create>[0]["data"], "name"> = {}) => {
      const tenant = await prisma.tenant.create({ data: { name: `${prefix}-${name}`, ...data } });
      tenantIds.push(tenant.id);
      return tenant.id;
    };
    const reseller = await createTenant("reseller", { type: "WHITE_LABEL", partnerTierId: resellerTier.id });
    const whiteLabelPartner = await createTenant("white-label-partner", { type: "WHITE_LABEL", partnerTierId: whiteLabelTier.id });
    const legacyPartner = await createTenant("legacy-partner", { type: "WHITE_LABEL" });
    const platform = await createTenant("platform", { domain: "platform.nexaflow.local" });
    await prisma.user.create({ data: { tenantId: platform, name: "Platform fixture", email: `${prefix}@example.test`, password: "fixture-no-auth", role: "SUPER_ADMIN" } });
    ids = {
      reseller, whiteLabelPartner, legacyPartner, platform,
      direct: await createTenant("direct"),
      standalone: await createTenant("standalone", { type: "BUSINESS" }),
      referred: await createTenant("referral", { referredByPartnerId: whiteLabelPartner }),
      resellerCustomer: await createTenant("reseller-customer", { type: "BUSINESS", parentTenantId: reseller }),
      brandedCustomer: await createTenant("branded-customer", { type: "BUSINESS", parentTenantId: whiteLabelPartner, status: "SUSPENDED" }),
      legacyCustomer: await createTenant("legacy-customer", { type: "BUSINESS", parentTenantId: legacyPartner }),
    };

    const app = express();
    app.use("/api/v1/tenants", tenants);
    app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
      res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ error: error.message });
    });
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
    const address = server?.address();
    if (!address || typeof address === "string") throw new Error("Tenant directory fixture did not start.");
    api = `http://127.0.0.1:${address.port}/api/v1/tenants`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    if (!isolatedDatabase) return;
    await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
    await prisma.partnerTier.deleteMany({ where: { code: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  async function list(query = "") {
    const result = await fetch(`${api}?search=${prefix}${query}`);
    expect(result.status).toBe(200);
    return result.json() as Promise<{ data: { id: string; customerScope?: string }[]; pagination: { total: number; totalPages: number } }>;
  }

  it("keeps direct and reseller customers together while separating branded and legacy partner customers", async () => {
    const direct = await list("&customerScope=direct");
    expect(direct.data.map(({ id }) => id)).toEqual(expect.arrayContaining([ids.direct, ids.standalone, ids.referred, ids.resellerCustomer]));
    expect(direct.pagination.total).toBe(4);
    expect(direct.data.every(({ customerScope }) => customerScope === "direct")).toBe(true);

    const branded = await list("&customerScope=white-label");
    expect(branded.data.map(({ id }) => id)).toEqual(expect.arrayContaining([ids.brandedCustomer, ids.legacyCustomer]));
    expect(branded.pagination.total).toBe(2);
    expect(branded.data.every(({ customerScope }) => customerScope === "white-label")).toBe(true);
    expect((await list()).pagination.total).toBe(10);
  });

  it("filters and paginates within the selected directory", async () => {
    const first = await list("&customerScope=white-label&limit=1");
    const second = await list("&customerScope=white-label&limit=1&page=2");
    expect(first.pagination).toMatchObject({ total: 2, totalPages: 2 });
    expect(first.data[0].id).not.toBe(second.data[0].id);
    expect((await list("&customerScope=white-label&status=SUSPENDED")).data.map(({ id }) => id)).toEqual([ids.brandedCustomer]);
  });

  it("uses the same scope on detail and preserves query validation and role checks", async () => {
    for (const [id, customerScope] of [[ids.brandedCustomer, "white-label"], [ids.legacyCustomer, "white-label"],
      [ids.resellerCustomer, "direct"], [ids.reseller, null], [ids.platform, null]]) {
      const result = await fetch(`${api}/${id}`);
      expect(result.status).toBe(200);
      expect(await result.json()).toMatchObject({ data: { id, customerScope } });
    }
    expect((await fetch(`${api}?customerScope=partner`)).status).toBe(400);
    expect((await fetch(`${api}?customerScope=direct`, { headers: { "x-test-user-role": UserRole.BUSINESS_ADMIN } })).status).toBe(403);
  });
});
