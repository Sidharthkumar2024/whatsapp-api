import express, { type NextFunction, type Request, type Response } from "express";
import { type Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@nexaflow/shared";
import { ZodError } from "zod";

const f = vi.hoisted(() => ({ findFirst: vi.fn(), count: vi.fn().mockResolvedValue(0), findMany: vi.fn().mockResolvedValue([]) }));
vi.mock("@nexaflow/db", async original => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: { conversation: f, message: f, $transaction: (work: Promise<unknown>[]) => Promise.all(work) },
}));
vi.mock("../middleware/apiKeyAuth", () => ({
  requireApiKey(req: Request, _res: Response, next: NextFunction) {
    Object.assign(req, { tenantId: "example", apiKeyNumberId: "number-a" });
    next();
  },
}));
vi.mock("../services/publicApiSend.service", () => ({
  conversationNumberScope: async (tenant: string, number: string) => ({ tenantId: tenant, wabaNumberId: number }),
}));
import router from "./public-api.routes";

let server: Server;
let url: string;
beforeAll(async () => {
  const app = express();
  app.use(router);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.sendStatus(error instanceof ZodError ? 400 : error instanceof ApiError ? error.statusCode : 500);
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test listener");
  url = "http://127.0.0.1:" + address.port + "/conversations";
});
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));
beforeEach(() => { vi.clearAllMocks(); });

it.each([["", undefined], ["?active=true", true], ["?active=false", false], ["?active=0", false], ["?active=1", true]] as const)(
  "applies %s to both the total and rows while retaining sender scope", async (query, expected) => {
    const response = await fetch(url + query);
    expect(response.status).toBe(200);
    await response.json();
    for (const fn of [f.count, f.findMany]) {
      expect(fn.mock.calls[0][0].where).toMatchObject({
        tenantId: "example", isActive: expected, AND: [{ tenantId: "example", wabaNumberId: "number-a" }],
      });
    }
  },
);
it.each(["?active=nope", "?active=", "?active=false&active=true"])("rejects ambiguous values %s", async query => {
  const response = await fetch(url + query);
  expect(response.status).toBe(400);
  await response.text();
  expect(f.count).not.toHaveBeenCalled();
  expect(f.findMany).not.toHaveBeenCalled();
});

it("limits delivery checks to outbound messages for this workspace and sender", async () => {
  f.findFirst.mockResolvedValueOnce({ id: "m1", status: "DELIVERED" });
  const receipt = new URL("/messages/m1",url);
  const response = await fetch(receipt);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ success: true, data: {id:"m1",status:"DELIVERED"} });
  expect(f.findFirst).toHaveBeenCalledWith({
    where: {id:"m1",direction:"OUTBOUND",conversation:{tenantId:"example",channel:"WHATSAPP",AND:[{tenantId:"example",wabaNumberId:"number-a"}]}},
    select: {id:true,status:true,createdAt:true,deliveredAt:true,readAt:true},
  });
  f.findFirst.mockResolvedValueOnce(null);
  expect((await fetch(receipt)).status).toBe(404);
});
