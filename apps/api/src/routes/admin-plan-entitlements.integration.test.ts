import { randomUUID } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { prisma } from "@nexaflow/db";
import { ApiError } from "@nexaflow/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import routes from "./admin-plan-entitlements.routes";
import { assertPlanChannelEnabled, assertPlanIntegrationAllowed, getTenantPlanEntitlements, lockPlanConnectionTenant } from "../services/planEntitlements.service";
import { assertWhatsAppNumberCapacity } from "../services/whatsappNumberEntitlement.service";
const audit = vi.hoisted(() => vi.fn());
vi.mock("../services/audit.service", () => ({ logAudit: audit, extractRequestMeta: () => ({}) }));
vi.mock("../middleware/auth", () => ({ requireAuth: (req: Request, _res: Response, next: NextFunction) => { Object.assign(req, { userId: "fixture-operator", userRole: req.get("x-role") ?? "SUPER_ADMIN", platformRole: req.get("x-platform-role") ?? "OWNER" }); next(); } }));

describe.skipIf(process.env.NEXAFLOW_PLAN_POLICY_DB_TEST !== "1")("Plan policy real PostgreSQL and authorization", () => {
  const prefix = `plan-policy-fixture-${randomUUID()}`;
  let planId: string, tenantId: string, server: Server, base: string;
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || url.pathname !== "/nexaflow_calling_test_wa" || url.port !== "58776") throw new Error("Explicit isolated local plan-policy database required.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (override && new URL(override).href !== url.href) throw new Error("Database overrides must match the isolated fixture database.");
    const plan = await prisma.plan.create({ data: { name: "GROWTH", displayName: prefix, priceInPaisa: 123456, billingCycle: "monthly", messageQuota: 500, contactLimit: 100, agentLimit: 2, aiCreditsPerMonth: 1, campaignLimit: 5, connectedNumberLimit: 2 } }); planId = plan.id;
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", status: "ACTIVE", wabaPhoneNumber: "fixture-primary" } }); tenantId = tenant.id;
    await prisma.subscription.create({ data: { tenantId, planId, status: "ACTIVE", currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000) } });
    const app = express(); app.use(express.json()); app.use("/api/v1/admin/plans", routes);
    app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => res.status(error instanceof ApiError ? error.statusCode : error && typeof error === "object" && "issues" in error ? 400 : 500).json({ success: false }));
    server = await new Promise(resolve => { const handle = app.listen(0, "127.0.0.1", () => resolve(handle)); });
    const address = server.address(); if (!address || typeof address === "string") throw new Error("Fixture server unavailable"); base = `http://127.0.0.1:${address.port}/api/v1/admin/plans/${planId}/entitlements`;
  });
  afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (tenantId) await prisma.tenant.deleteMany({ where: { id: tenantId, name: prefix } });
    if (planId) await prisma.plan.deleteMany({ where: { id: planId, displayName: prefix } });
  });
  const read = async () => (await (await fetch(base)).json()).data;
  const save = (body: unknown, extra: Record<string, string> = {}) => fetch(base, { method: "PUT", headers: { "Content-Type": "application/json", ...extra }, body: JSON.stringify(body) });
  it("allows only platform owner mutations and retains price after a policy save", async () => {
    const initial = await read();
    expect(initial).toMatchObject({ entitlements: null, invalid: false });
    const body = { expectedRevision: initial.revision, entitlements: { version: 1, channels: { INSTAGRAM: { enabled: false }, WHATSAPP: { connectionLimit: 1 } }, integrations: { allowedTypes: ["SHOPIFY"], connectionLimit: 1 } } };
    for (const role of ["AUDITOR", "FINANCE", "OPERATIONS", "SUPPORT"]) expect((await save(body, { "x-platform-role": role })).status).toBe(403);
    expect((await fetch(base, { headers: { "x-platform-role": "AUDITOR" } })).status).toBe(200);
    expect((await fetch(base, { headers: { "x-role": "BUSINESS_ADMIN" } })).status).toBe(403);
    expect((await save(body)).status).toBe(200);
    expect((await prisma.plan.findUniqueOrThrow({ where: { id: planId } })).priceInPaisa).toBe(123456);
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ resource: "PlanEntitlements", resourceId: planId }));
    expect((await save({ ...body, entitlements: null })).status).toBe(409);
  });
  it("current policy gates supported channels/integrations and the stricter actual WhatsApp cap", async () => {
    expect(await getTenantPlanEntitlements(tenantId)).toMatchObject({ channels: { INSTAGRAM: { enabled: false } } });
    await expect(assertPlanChannelEnabled(tenantId, "INSTAGRAM")).rejects.toMatchObject({ statusCode: 403 });
    await expect(assertPlanIntegrationAllowed(tenantId, "GOOGLE_SHEETS")).rejects.toMatchObject({ statusCode: 403 });
    await expect(assertPlanIntegrationAllowed(tenantId, "SHOPIFY")).resolves.toMatchObject({ connectionLimit: 1 });
    await expect(prisma.$transaction(tx => assertWhatsAppNumberCapacity(tx, tenantId, "fixture-new"))).rejects.toMatchObject({ statusCode: 403 });
    await expect(prisma.$transaction(tx => assertWhatsAppNumberCapacity(tx, tenantId, "fixture-primary"))).resolves.toBeUndefined();
  });
  it("fails closed on corrupt stored policy while allowing an owner to correct it", async () => {
    await prisma.plan.update({ where: { id: planId }, data: { entitlements: { version: 99 } } });
    await expect(getTenantPlanEntitlements(tenantId)).rejects.toMatchObject({ statusCode: 403 });
    const invalid = await read(); expect(invalid).toMatchObject({ invalid: true, entitlements: null });
    expect((await save({ expectedRevision: invalid.revision, entitlements: { version: 1, channels: { TELEGRAM: { enabled: true } } } })).status).toBe(400);
    expect((await save({ expectedRevision: invalid.revision, entitlements: null })).status).toBe(200);
    expect(await getTenantPlanEntitlements(tenantId)).toBeNull();
  });
  it("checks current workspace status under the connection lock", async () => {
    await expect(prisma.$transaction(tx => lockPlanConnectionTenant(tx, tenantId))).resolves.toBeUndefined();
    await prisma.tenant.update({ where: { id: tenantId }, data: { status: "SUSPENDED" } });
    await expect(prisma.$transaction(tx => lockPlanConnectionTenant(tx, tenantId))).rejects.toMatchObject({ statusCode: 403 });
  });
});
