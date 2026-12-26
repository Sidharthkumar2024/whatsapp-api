import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import companiesRouter from "./companies.routes";
import { dealsRouter } from "./pipelines.routes";

const db = vi.hoisted(() => {
  const model = () => ({ findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), groupBy: vi.fn() });
  const prisma = { company: model(), contact: model(), lead: model(), conversation: model(), followUpTask: model(), callLog: model(), $transaction: vi.fn() };
  return prisma;
});
const audit = vi.hoisted(() => vi.fn());

vi.mock("@nexaflow/db", () => ({ prisma: db }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req, { userRole: req.get("x-test-role") ?? "BUSINESS_ADMIN", tenantId: "tenant-a", userId: "user-a" });
    next();
  },
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/pipeline.service", () => ({}));
vi.mock("../services/flow/flowTrigger.service", () => ({ dispatchFlowTriggers: vi.fn() }));
vi.mock("../services/audit.service", () => ({ logAudit: audit, extractRequestMeta: () => ({}) }));

let server: Server;
let base: string;
const call = (method: string, path: string, body?: unknown, role = "BUSINESS_ADMIN") => fetch(`${base}${path}`, {
  method, headers: { "content-type": "application/json", "x-test-role": role }, ...(body ? { body: JSON.stringify(body) } : {}),
});

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/companies", companiesRouter);
  app.use("/deals", dealsRouter);
  app.use((err: { statusCode?: number; name?: string }, _req: Request, res: Response, _next: NextFunction) => {
    res.status(err.statusCode ?? (err.name === "ZodError" ? 400 : 500)).json({ success: false });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Company HTTP fixture could not start.");
  base = `http://127.0.0.1:${address.port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
});

describe("companies", () => {
  it("creates a company in the caller's account and links the contact and their deals", async () => {
    db.company.create.mockResolvedValue({ id: "c1", name: "Asha Traders" });
    db.contact.updateMany.mockResolvedValue({ count: 1 });
    const res = await call("POST", "/companies", { name: " Asha Traders ", website: "asha.example", email: "", contactId: "p1" });
    expect(res.status).toBe(201);
    expect(db.company.create).toHaveBeenCalledWith({ data: { name: "Asha Traders", website: "https://asha.example", email: null, tenantId: "tenant-a" } });
    expect(db.contact.updateMany).toHaveBeenCalledWith({ where: { id: "p1", tenantId: "tenant-a" }, data: { companyId: "c1" } });
    expect(db.lead.updateMany).toHaveBeenCalledWith({ where: { tenantId: "tenant-a", contactId: "p1", companyId: null }, data: { companyId: "c1" } });
    expect(audit).toHaveBeenCalledOnce();
  });

  it("refuses a repeated name, a script link, a bad GSTIN and an account id in the body", async () => {
    db.company.findFirst.mockResolvedValueOnce({ id: "other" });
    expect((await call("POST", "/companies", { name: "Asha" })).status).toBe(409);
    expect((await call("POST", "/companies", { name: "A", website: "javascript:alert(1)" })).status).toBe(400);
    expect((await call("POST", "/companies", { name: "A", gstin: "123" })).status).toBe(400);
    expect((await call("POST", "/companies", { name: "A", tenantId: "tenant-b" })).status).toBe(400);
    expect(db.company.create).not.toHaveBeenCalled();
  });

  it("does not open, change or delete another account's company", async () => {
    db.company.findFirst.mockResolvedValue(null);
    for (const res of [await call("GET", "/companies/x"), await call("PATCH", "/companies/x", { industry: "Retail" }), await call("DELETE", "/companies/x"), await call("POST", "/companies/x/contacts", { contactId: "p1" })]) {
      expect(res.status).toBe(404);
    }
    expect(db.company.findFirst.mock.calls.every(([args]) => args.where.tenantId === "tenant-a")).toBe(true);
    expect(db.company.update).not.toHaveBeenCalled();
    expect(db.company.delete).not.toHaveBeenCalled();
  });

  it("shows an agent only their own deals and does not let them delete", async () => {
    db.company.findFirst.mockResolvedValue({ id: "c1", tenantId: "tenant-a", name: "Asha" });
    db.contact.findMany.mockResolvedValue([]);
    db.lead.findMany.mockResolvedValue([]);
    expect((await call("GET", "/companies/c1", undefined, "AGENT")).status).toBe(200);
    expect(db.lead.findMany.mock.calls[0][0].where).toEqual({ tenantId: "tenant-a", companyId: "c1", AND: [{ assigneeId: "user-a" }] });
    expect((await call("DELETE", "/companies/c1", undefined, "AGENT")).status).toBe(403);
  });
});

describe("deal context", () => {
  it("gives an agent only the chat assigned to them, and no calls without it", async () => {
    db.lead.findFirst.mockResolvedValue({ id: "d1", contactId: "p1" });
    db.conversation.findFirst.mockResolvedValue(null);
    db.followUpTask.findMany.mockResolvedValue([]);
    db.lead.findMany.mockResolvedValue([]);
    const res = await call("GET", "/deals/d1/context", undefined, "AGENT");
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ conversation: null, calls: [], tasks: [], otherDeals: [] });
    expect(db.lead.findFirst.mock.calls[0][0].where).toEqual({ id: "d1", tenantId: "tenant-a", AND: [{ assigneeId: "user-a" }] });
    expect(db.conversation.findFirst.mock.calls[0][0].where).toMatchObject({ tenantId: "tenant-a", contactId: "p1", agentId: "user-a" });
    expect(db.callLog.findMany).not.toHaveBeenCalled();
  });

  it("returns 404 for a deal outside the account", async () => {
    db.lead.findFirst.mockResolvedValue(null);
    expect((await call("GET", "/deals/x/context")).status).toBe(404);
    expect(db.conversation.findFirst).not.toHaveBeenCalled();
  });

  it("refuses to attach another account's company to a deal", async () => {
    db.lead.findFirst.mockResolvedValue({ id: "d1", assigneeId: "user-a" });
    db.company.findFirst.mockResolvedValue(null);
    expect((await call("PATCH", "/deals/d1", { companyId: "foreign" })).status).toBe(404);
    expect(db.lead.update).not.toHaveBeenCalled();
  });
});
