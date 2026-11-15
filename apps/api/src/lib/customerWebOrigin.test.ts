import { once } from "node:events";
import type { AddressInfo } from "node:net";
import cors from "cors";
import express, { type ErrorRequestHandler, type Request } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { assertCustomerOriginTenant, browserOriginAccess, customerOriginTenantWhere, customerPortalCors, getCustomerWebOrigin } from "./customerWebOrigin";

const mocks = vi.hoisted(() => ({ domain: vi.fn(), tenant: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { domain: { findUnique: mocks.domain }, tenant: { findFirst: mocks.tenant } } }));

const origin = "https://www.customer.example";
const partner = { id: "partner-a", type: "WHITE_LABEL", status: "ACTIVE", domainAsleepSince: null };
const tenant = { id: "customer-a", type: "BUSINESS", status: "ACTIVE", parentTenant: partner };
const domain = { status: "LIVE", dnsStatus: "TXT_VERIFIED", sslStatus: "ACTIVE", partnerTenantId: partner.id, tenant };

beforeEach(() => {
  mocks.domain.mockReset().mockResolvedValue(domain);
  mocks.tenant.mockReset().mockResolvedValue(null);
});

describe("customer portal origin access", () => {
  it("passes configured platform and native origins without querying a custom domain", async () => {
    expect(await browserOriginAccess(undefined, [])).toEqual({ allowed: true });
    expect(await browserOriginAccess("https://login.nexadly.com", ["https://login.nexadly.com"])).toEqual({ allowed: true });
    expect(mocks.domain).not.toHaveBeenCalled();
  });

  it.each(["http://www.customer.example", `${origin}:8443`, `${origin}:443`, `${origin}/`, `${origin}/login`, "null", "https://user@www.customer.example", "https://www.customer.example.evil/ignored"])(
    "rejects malformed, insecure or noncanonical origins: %s", async (untrusted) => {
      expect(await browserOriginAccess(untrusted, [])).toEqual({ allowed: false });
      expect(mocks.domain).not.toHaveBeenCalled();
    },
  );

  it("looks up the exact verified HTTPS hostname, including www", async () => {
    expect(await browserOriginAccess(origin, [])).toEqual({ allowed: true, scope: { tenantId: tenant.id, partnerPortal: false, asleep: false } });
    expect(mocks.domain).toHaveBeenCalledWith(expect.objectContaining({ where: { domain: "www.customer.example", portalType: "CUSTOMER" } }));
    mocks.domain.mockResolvedValueOnce(null);
    expect(await browserOriginAccess("https://customer.example", [])).toEqual({ allowed: false });
    expect(mocks.domain).toHaveBeenLastCalledWith(expect.objectContaining({ where: { domain: "customer.example", portalType: "CUSTOMER" } }));
  });

  it.each([{ status: "SUSPENDED" }, { dnsStatus: "CNAME_FOUND" }, { sslStatus: "PENDING" }, { partnerTenantId: "foreign-partner" },
    { tenant: { ...tenant, status: "SUSPENDED" } }, { tenant: { ...tenant, parentTenant: { ...partner, status: "SUSPENDED" } } },
  ])("blocks incomplete or inconsistent custom-domain state %o", async (changes) => {
    mocks.domain.mockResolvedValueOnce({ ...domain, ...changes });
    expect(await browserOriginAccess(origin, [])).toEqual({ allowed: false });
  });

  it("binds a custom customer hostname to its single workspace", async () => {
    const access = await browserOriginAccess(origin, []);
    if (!access.allowed || !access.scope) throw new Error("Expected a scoped origin");
    expect(customerOriginTenantWhere(access.scope)).toEqual({ id: tenant.id, status: "ACTIVE" });
    await expect(assertCustomerOriginTenant(access.scope, tenant.id)).resolves.toBeUndefined();
    await expect(assertCustomerOriginTenant(access.scope, partner.id)).rejects.toMatchObject({ statusCode: 403 });
    await expect(assertCustomerOriginTenant(access.scope, null)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.tenant).not.toHaveBeenCalled();
  });

  it("admits the reseller and its active direct customer workspaces only", async () => {
    mocks.domain.mockResolvedValue({ ...domain, partnerTenantId: null, tenant: partner });
    const access = await browserOriginAccess(origin, []);
    if (!access.allowed || !access.scope) throw new Error("Expected a scoped origin");
    await expect(assertCustomerOriginTenant(access.scope, partner.id)).resolves.toBeUndefined();
    mocks.tenant.mockResolvedValueOnce({ id: tenant.id });
    await expect(assertCustomerOriginTenant(access.scope, tenant.id)).resolves.toBeUndefined();
    expect(mocks.tenant).toHaveBeenCalledWith({ where: { id: tenant.id, type: "BUSINESS", parentTenantId: partner.id, status: "ACTIVE" }, select: { id: true } });
    await expect(assertCustomerOriginTenant(access.scope, "foreign-customer")).rejects.toMatchObject({ statusCode: 403 });
    await expect(assertCustomerOriginTenant({ ...access.scope, asleep: true }, tenant.id)).rejects.toMatchObject({ statusCode: 403 });
  });

  it("reflects only the approved browser in a real CORS preflight and scopes its actual request", async () => {
    const app = express();
    const reject = vi.fn();
    app.use(cors<Request>(customerPortalCors(["https://login.nexadly.com"], reject)));
    app.get("/probe", (req, res) => { res.json({ scope: getCustomerWebOrigin(req) }); });
    const handleError: ErrorRequestHandler = (error: { statusCode?: number }, _req, res, _next) => {
      res.sendStatus(error.statusCode ?? 500);
    };
    app.use(handleError);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/probe`;
    try {
      const preflight = await fetch(url, { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization" } });
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("access-control-allow-origin")).toBe(origin);
      expect(preflight.headers.get("access-control-allow-headers")).toBe("authorization");
      expect(preflight.headers.get("access-control-allow-credentials")).toBe("true");
      const actual = await fetch(url, { headers: { Origin: origin } });
      expect(await actual.json()).toEqual({ scope: { tenantId: tenant.id, partnerPortal: false, asleep: false } });

      mocks.domain.mockResolvedValueOnce({ ...domain, status: "SUSPENDED" });
      const suspended = await fetch(url, { headers: { Origin: origin } });
      expect(suspended.status).toBe(403);
      expect(suspended.headers.has("access-control-allow-origin")).toBe(false);
      expect(reject).toHaveBeenCalledWith(origin);

      const native = await fetch(url);
      expect(await native.json()).toEqual({});
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
