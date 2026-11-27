import express, { type ErrorRequestHandler, type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ reseller: vi.fn(), whiteLabel: vi.fn(), tiers: vi.fn() }));
vi.mock("../services/resellerRegistration.service", () => ({
  requestResellerRegistration: mocks.reseller,
  requestWhiteLabelRegistration: mocks.whiteLabel,
  listPaidWhiteLabelRegistrationTiers: mocks.tiers,
}));
vi.mock("../services/partnerApplication.service", () => ({
  approvePartnerApplication: vi.fn(), listPartnerApplications: vi.fn(), rejectPartnerApplication: vi.fn(), submitPartnerApplication: vi.fn(),
}));
vi.mock("../middleware/auth", () => ({ requireAuth: (_req: Request, _res: Response, next: NextFunction) => next() }));
import { publicPartnerApplicationRouter } from "./partner-applications.routes";

let server: Server;
let origin: string;
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/public/partners", publicPartnerApplicationRouter);
  app.use(((error, _req, res, _next) => res.status(error.statusCode ?? 400).json({ success: false })) as ErrorRequestHandler);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test HTTP server did not bind");
  origin = `http://127.0.0.1:${address.port}/public/partners`;
});
afterAll(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
beforeEach(() => vi.resetAllMocks());
const body = { name: "Alex Owner", email: "alex@example.test", company: "Agency" };
const post = (path: string, input: object) => fetch(`${origin}/${path}`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
});

describe("public self-service partner registration", () => {
  it("starts reseller email verification without requiring a pre-existing login", async () => {
    const response = await post("register-reseller", body);
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ success: true, data: { received: true } });
    expect(mocks.reseller).toHaveBeenCalledExactlyOnceWith(body);
  });

  it("requires a White-label tier and does not accept client-supplied account authority", async () => {
    for (const patch of [{}, { tierCode: "PAID_WHITE_LABEL", tenantId: "foreign" }, { tierCode: "PAID_WHITE_LABEL", partnerRole: "OWNER" }]) {
      expect((await post("register-white-label", { ...body, ...patch })).status).toBe(400);
    }
    expect(mocks.whiteLabel).not.toHaveBeenCalled();
    expect((await post("register-white-label", { ...body, tierCode: "PAID_WHITE_LABEL" })).status).toBe(202);
    expect(mocks.whiteLabel).toHaveBeenCalledExactlyOnceWith({ ...body, tierCode: "PAID_WHITE_LABEL" });
  });

  it("keeps honeypot responses indistinguishable without sending mail or provisioning", async () => {
    for (const mode of ["reseller", "white-label"]) {
      const response = await post(`register-${mode}`, { ...body, companyFax: "spam", ...(mode === "white-label" ? { tierCode: "PAID_WHITE_LABEL" } : {}) });
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual({ success: true, data: { received: true } });
    }
    expect(mocks.reseller).not.toHaveBeenCalled();
    expect(mocks.whiteLabel).not.toHaveBeenCalled();
  });

  it("rejects invalid identity and unsupported fields before the registration service", async () => {
    for (const patch of [{ email: "invalid" }, { company: "" }, { password: "DoNotAcceptHere" }, { partnerTierId: "foreign" }]) {
      expect((await post("register-reseller", { ...body, ...patch })).status).toBe(400);
    }
    expect(mocks.reseller).not.toHaveBeenCalled();
  });

  it("returns configured White-label terms without caching or leaking account fields", async () => {
    const terms = { tiers: [{ code: "PAID_WHITE_LABEL", name: "Growth", feePaise: 123_400, termMonths: 12 }] };
    mocks.tiers.mockResolvedValue(terms);
    const response = await fetch(`${origin}/white-label-tiers`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ success: true, data: terms });
  });
});
