import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import type { RequestWithAuth } from "../middleware/auth";

const { create, update } = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn() }));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    Object.assign(req, { userId: "owner", userRole: "BUSINESS_ADMIN", tenantId: "workspace" });
    next();
  },
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/social.service", () => ({
  connectAccount: vi.fn(), createPost: create, deleteAccount: vi.fn(), deletePost: vi.fn(),
  listAccounts: vi.fn(), listPosts: vi.fn(), setAccountStatus: vi.fn(), updatePost: update,
}));
vi.mock("../services/socialPublish.service", () => ({ publishPostNow: vi.fn() }));
vi.mock("../services/audit.service", () => ({ logAudit: vi.fn() }));

import router from "./social.routes";

let server: Server;
let endpoint: string;
const headers = { "Content-Type": "application/json" };

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/v1/social", router);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ZodError ? 400 : 500).json({ success: false });
  });
  await new Promise<void>(resolve => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Social route fixture did not start.");
  endpoint = `http://127.0.0.1:${address.port}/api/v1/social/posts`;
});
beforeEach(() => vi.clearAllMocks());
afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

it.each(["New Delhi", "0", "123abc", "1".repeat(31), 123])("rejects invalid place %s before saving", async locationId => {
  const response = await fetch(endpoint, {
    method: "POST", headers, body: JSON.stringify({ caption: "Post", locationId }),
  });
  expect(response.status).toBe(400);
  expect(create).not.toHaveBeenCalled();
});

it("accepts optional locations and preserves the exact numeric string", async () => {
  create.mockResolvedValue({ id: "saved" });
  const first = await fetch(endpoint, {
    method: "POST", headers, body: JSON.stringify({ caption: "Draft" }),
  });
  expect(first.status).toBe(201);
  expect(create).toHaveBeenLastCalledWith("workspace", { caption: "Draft" });
  const second = await fetch(endpoint, {
    method: "POST", headers, body: JSON.stringify({ caption: "Post", locationId: " 9007199254740993 " }),
  });
  expect(second.status).toBe(201);
  expect(create).toHaveBeenLastCalledWith("workspace", { caption: "Post", locationId: "9007199254740993" });
});

it("allows explicitly clearing an existing location", async () => {
  update.mockResolvedValue({ id: "saved", locationId: null });
  const response = await fetch(`${endpoint}/saved`, {
    method: "PATCH", headers, body: JSON.stringify({ locationId: null }),
  });
  expect(response.status).toBe(200);
  expect(update).toHaveBeenCalledExactlyOnceWith("workspace", "saved", { locationId: null });
});
