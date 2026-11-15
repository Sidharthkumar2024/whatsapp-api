import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, ErrorCodes, SUPPORT_GUIDES, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import type { RequestWithAuth } from "../middleware/auth";
import supportTickets from "./support-tickets.routes";

const mocks = vi.hoisted(() => ({
  ai: vi.fn(),
  authContext: vi.fn(),
  increment: vi.fn(),
  expire: vi.fn(),
  recordLimit: vi.fn().mockResolvedValue(undefined),
  loadTicket: vi.fn(),
  createTicket: vi.fn(),
  numberEntitlement: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {},
  SupportTicketPriority: { LOW: "LOW", MEDIUM: "MEDIUM", HIGH: "HIGH", URGENT: "URGENT" },
}));
vi.mock("../services/ai.service", () => ({ runTenantLlmJson: mocks.ai }));
vi.mock("../services/whatsappNumberEntitlement.service", () => ({ getWhatsAppNumberEntitlement: mocks.numberEntitlement }));
vi.mock("../services/auth.service", () => ({ authService: {} }));
vi.mock("../services/impersonation.service", () => ({}));
vi.mock("../services/platformSession.service", () => ({}));
vi.mock("../lib/redis", () => ({
  getAuthContext: mocks.authContext,
  setAuthContext: vi.fn(),
  getRedis: async () => ({ incr: mocks.increment, expire: mocks.expire }),
}));
vi.mock("../services/securitySignal.service", () => ({ recordRateLimitSignal: mocks.recordLimit }));
vi.mock("../services/audit.service", () => ({}));
vi.mock("../services/supportTicket.service", () => ({
  listCustomerTickets: mocks.loadTicket,
  getCustomerTicket: mocks.loadTicket,
  createCustomerTicket: mocks.createTicket,
  customerReplyToTicket: vi.fn(),
}));

const question = "How do I find the API reference?";
const accepted = { question, useWorkspaceCredits: true };
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req: RequestWithAuth, _res, next) => {
    req.userId = req.get("x-test-user");
    req.impersonating = req.get("x-test-impersonating") === "yes";
    next();
  });
  app.use("/api/v1/support-tickets", supportTickets);
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).end();
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Support HTTP fixture failed to start.");
  base = `http://127.0.0.1:${address.port}/api/v1/support-tickets/ask`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.clearAllMocks();
  const counters = new Map<string, number>();
  mocks.increment.mockImplementation(async (key: string) => {
    const value = (counters.get(key) ?? 0) + 1;
    counters.set(key, value);
    return value;
  });
  mocks.authContext.mockImplementation(async (userId: string) => ({
    tenantId: userId === "unscoped" ? null : userId === "business-b" ? "tenant-b" : "tenant-a",
    role: userId === "agent" ? UserRole.AGENT
      : userId === "partner" ? UserRole.WHITE_LABEL_ADMIN
        : UserRole.BUSINESS_ADMIN,
    tenantStatus: "ACTIVE",
    userStatus: "ACTIVE",
    revokedAt: null,
  }));
  mocks.ai.mockResolvedValue({ answer: "Open the API reference.", guideIds: ["api"] });
});

function ask(body: unknown = accepted, headers: Record<string, string> = { "x-test-user": "business-a" }) {
  return fetch(base, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("workspace support AI", () => {
  it("answers WhatsApp number capacity from the authenticated workspace without calling the AI provider", async () => {
    mocks.numberEntitlement.mockResolvedValue({ used: 2, limit: 5 });
    const response = await ask({ ...accepted, question: "How many WhatsApp numbers can I connect?" }, { "x-test-user": "business-b" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true, data: {
        status: "answered",
        answer: "This workspace has 2 connected WhatsApp numbers. Its active plan allows 5.",
        guideIds: ["subscription", "numbers"],
      },
    });
    expect(mocks.numberEntitlement).toHaveBeenCalledTimes(1);
    expect(mocks.numberEntitlement).toHaveBeenCalledWith("tenant-b");
    expect(mocks.ai).not.toHaveBeenCalled();
  });

  it("uses only the question and curated guidance and restricts returned references to known IDs", async () => {
    mocks.ai.mockResolvedValue({ answer: "Open the API reference.", guideIds: ["api", "untrusted-site", "api"] });
    const response = await ask({ ...accepted, question: `  ${question}  ` });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      success: true,
      data: { status: "answered", answer: "Open the API reference.", guideIds: ["api"] },
    });
    expect(mocks.ai).toHaveBeenCalledOnce();
    const options = mocks.ai.mock.calls[0][0];
    expect(options).toMatchObject({ tenantId: "tenant-a", feature: "support_guidance" });
    expect(JSON.parse(options.prompt)).toEqual({
      question,
      guides: SUPPORT_GUIDES.map(({ id, title, steps }) => ({ id, title, steps })),
    });
    expect(mocks.loadTicket).not.toHaveBeenCalled();
    expect(mocks.createTicket).not.toHaveBeenCalled();
  });

  it.each([
    { name: "anonymous", headers: {}, status: 401 },
    { name: "agent", headers: { "x-test-user": "agent" }, status: 403 },
    { name: "partner", headers: { "x-test-user": "partner" }, status: 403 },
    { name: "unscoped", headers: { "x-test-user": "unscoped" }, status: 400 },
    { name: "impersonating", headers: { "x-test-user": "business-a", "x-test-impersonating": "yes" }, status: 403 },
  ])("rejects $name before spending workspace credits", async ({ headers, status }) => {
    expect((await ask(accepted, headers as Record<string, string>)).status).toBe(status);
    expect(mocks.ai).not.toHaveBeenCalled();
    expect(mocks.increment).not.toHaveBeenCalled();
  });

  it.each([
    { question },
    { question, useWorkspaceCredits: false },
    { ...accepted, question: "x".repeat(241) },
    { ...accepted, tenantId: "tenant-b" },
  ])("rejects invalid or non-opted-in requests", async (body) => {
    expect((await ask(body)).status).toBe(400);
    expect(mocks.ai).not.toHaveBeenCalled();
  });

  it.each([
    { output: { answer: null, guideIds: [] }, expected: "no_answer" },
    { output: { answer: "Try this.", guideIds: ["unknown"] }, expected: "no_answer" },
    { output: { answer: "Try https://untrusted.example", guideIds: ["api"] }, expected: "no_answer" },
    { output: { answer: "Unexpected shape" }, expected: "unavailable" },
  ])("falls back safely when the model does not provide a usable answer", async ({ output, expected }) => {
    mocks.ai.mockResolvedValue(output);
    expect(await (await ask()).json()).toEqual({ success: true, data: { status: expected } });
  });

  it("reports credit exhaustion and hides provider configuration errors", async () => {
    mocks.ai.mockRejectedValueOnce(new ApiError(ErrorCodes.QUOTA_EXCEEDED, 402, "Insufficient credits."));
    expect(await (await ask()).json()).toEqual({ success: true, data: { status: "credits_required" } });
    mocks.ai.mockRejectedValueOnce(new Error("Provider configuration detail."));
    expect(await (await ask()).json()).toEqual({ success: true, data: { status: "unavailable" } });
  });

  it("limits requests across users in one workspace without blocking another workspace", async () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
    try {
      for (let i = 0; i < 5; i++) expect((await ask()).status).toBe(200);
      expect((await ask(accepted, { "x-test-user": "second-business-a" })).status).toBe(429);
      expect((await ask(accepted, { "x-test-user": "business-b" })).status).toBe(200);
      expect(mocks.ai).toHaveBeenCalledTimes(6);
      expect(mocks.ai).toHaveBeenLastCalledWith(expect.objectContaining({ tenantId: "tenant-b" }));
    } finally {
      clock.mockRestore();
    }
  });
});
