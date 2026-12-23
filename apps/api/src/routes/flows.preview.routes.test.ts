import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError, UserRole } from "@nexaflow/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import router from "./flows.routes";

const mocks = vi.hoisted(() => ({ findFlow: vi.fn(), updateFlow: vi.fn(), findTenant: vi.fn(), findTemplates: vi.fn() }));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@nexaflow/db")>(),
  prisma: {
    chatbotFlow: { findFirst: mocks.findFlow },
    tenant: { findUnique: mocks.findTenant },
    whatsAppTemplate: { findMany: mocks.findTemplates },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => run({
      chatbotFlow: {
        updateMany: async () => ({ count: 1 }),
        findFirst: mocks.findFlow,
        update: mocks.updateFlow,
      },
    }),
  },
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => next(),
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({
  requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));

const savedNodes = [
  { id: "start", type: "START", next: "reply" },
  { id: "reply", type: "MESSAGE", config: { text: "Saved reply" } },
];

let server: Server;
let url: string;

beforeAll(async () => {
  mocks.findFlow.mockImplementation(async ({ where }) => {
    if (where.tenantId !== "tenant-a") return null;
    if (where.id === "flow-with-deleted-timeout") {
      return {
        id: where.id,
        isActive: false,
        isPublished: true,
        nodes: JSON.stringify([
          { id: "start", type: "START", next: "wait" },
          { id: "wait", type: "WAIT_FOR_REPLY", config: { timeoutSeconds: 60, timeoutNodeId: "deleted" } },
        ]),
        edges: null,
      };
    }
    return { nodes: JSON.stringify(savedNodes), edges: null };
  });
  const app = express();
  app.use(express.json(), (req, _res, next) => {
    Object.assign(req, {
      tenantId: req.get("x-test-tenant"),
      userId: "tester",
      userRole: req.get("x-test-role") ?? UserRole.BUSINESS_ADMIN,
    });
    next();
  });
  app.use("/flows", router);
  app.use((error: ApiError, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error.statusCode ?? 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Flow HTTP fixture did not start.");
  url = `http://127.0.0.1:${address.port}/flows`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

function testRun(body: Record<string, unknown>, tenant = "tenant-a", role: UserRole = UserRole.BUSINESS_ADMIN) {
  return fetch(`${url}/flow-a/test-run`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-test-tenant": tenant, "x-test-role": role },
    body: JSON.stringify(body),
  });
}

describe("test a chatbot draft", () => {
  it("continues through link, catalog and product-list steps without contacting providers", async () => {
    const response = await testRun({ definition: { nodes: [
      { id: "start", type: "START", next: "link" },
      { id: "link", type: "CTA_URL", config: { body: "Visit our store", url: "https://shop.example.test", displayText: "Shop now" }, next: "catalog" },
      { id: "catalog", type: "CATALOG", config: { body: "Our collection", thumbnailProductId: "item-1" }, next: "list" },
      { id: "list", type: "PRODUCT_LIST", config: { catalogId: "catalog-1" }, next: "end" },
      { id: "end", type: "END" },
    ] } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: {
      status: "COMPLETED",
      transcript: [
        { speaker: "bot", text: "Visit our store\n[Shop now]" },
        { speaker: "bot", text: "Our collection\n[Product catalog]" },
        { speaker: "bot", text: "Browse our products and add to cart:\n[Product list]" },
      ],
    } });
  });

  it("uses unsaved edits and stops at a webhook without persisting or running it", async () => {
    const response = await testRun({ definition: { nodes: [
      savedNodes[0],
      { id: "reply", type: "MESSAGE", config: { text: "Unsaved reply" }, next: "webhook" },
      { id: "webhook", type: "WEBHOOK", config: { url: "http://127.0.0.1:1" } },
    ] } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { status: "PAUSED", steps: [
        { nodeId: "start" },
        { nodeId: "reply", detail: "Unsaved reply" },
        { nodeId: "webhook", detail: expect.stringContaining("A live run calls") },
      ] },
    });

    const saved = await testRun({});
    expect(await saved.json()).toMatchObject({
      data: { status: "COMPLETED", steps: [{ nodeId: "start" }, { nodeId: "reply", detail: "Saved reply" }] },
    });
  });

  it("keeps tenant and role checks on the preview endpoint", async () => {
    const definition = { nodes: savedNodes };
    expect((await testRun({ definition }, "tenant-b")).status).toBe(404);
    expect((await testRun({ definition }, "tenant-a", UserRole.TEAM_LEAD)).status).toBe(403);
  });

  it("returns validation feedback for a broken draft connection", async () => {
    const response = await testRun({ definition: { nodes: [savedNodes[0]] } });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Node "start" .next references unknown id "reply".' });
  });

  it.each([
    { type: "WAIT_FOR_REPLY", config: { timeoutSeconds: 60, timeoutNodeId: "deleted" }, field: "timeoutNodeId" },
    { type: "CONDITION", config: { default: "deleted" }, field: "default" },
    { type: "CONDITION", config: { rules: [{ path: "triggerText", op: "exists", goto: "deleted" }] }, field: "rules[0].goto" },
  ])("rejects a deleted $field target on $type", async ({ type, config, field }) => {
    const response = await testRun({ definition: { nodes: [
      { id: "start", type: "START", next: "route" },
      { id: "route", type, config },
    ] } });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: `Node "route" config.${field} references unknown id "deleted".` });
  });

  it("allows a blank target in a draft and checks only the routes Switch uses", async () => {
    const response = await testRun({ definition: { nodes: [
      { id: "start", type: "START", next: "route" },
      { id: "route", type: "CONDITION", config: {
        default: "", rules: [{ path: "triggerText", op: "exists", goto: "" }],
      } },
      { id: "wait", type: "WAIT_FOR_REPLY", config: { timeoutSeconds: 60, timeoutNodeId: "" } },
      { id: "switch", type: "SWITCH", branches: { default: "wait" }, config: { branches: { default: "legacy-value" } } },
    ] } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: { status: "COMPLETED" } });
  });

  it("previews Switch matches and fallbacks while ignoring legacy config branches", async () => {
    const destinations = [
      { id: "matched", type: "MESSAGE", config: { text: "Matched branch" } },
      { id: "otherwise", type: "MESSAGE", config: { text: "Default branch" } },
      { id: "legacy", type: "MESSAGE", config: { text: "Legacy next" } },
    ];
    const switchNode = {
      id: "route", type: "SWITCH", next: "legacy",
      config: { field: "contact.intent", branches: { sales: "ignored", default: "ignored" } },
    };
    for (const [intent, branches, destination] of [
      ["SaLeS", { sales: "matched", default: "otherwise" }, "matched"],
      ["constructor", { sales: "matched", default: "otherwise" }, "otherwise"],
      ["sales", undefined, "legacy"],
    ] as const) {
      const response = await testRun({ vars: { contact: { intent } }, definition: { nodes: [
        { id: "start", type: "START", next: "route" },
        { ...switchNode, branches },
        ...destinations,
      ] } });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        data: { status: "COMPLETED", steps: [{ nodeId: "start" }, { nodeId: "route" }, { nodeId: destination }] },
      });
    }

    const response = await testRun({ definition: { nodes: [
      { id: "start", type: "START", next: "route" },
      { ...switchNode, branches: { sales: "deleted" } },
      ...destinations,
    ] } });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Node "route" branch "sales" → unknown id "deleted".' });
  });

  it("previews individual taps and typed replies from the unsaved graph", async () => {
    const definition = { nodes: [
      { id: "start", type: "START", next: "prompt" },
      { id: "prompt", type: "BUTTONS", config: {
        waitForButtonReply: true, body: "What can we help with?",
        buttons: [{ id: "sales", title: "Sales" }, { id: "support", title: "Support" }],
      }, branches: { "button:sales": "sales", "button:support": "support", typed: "typed" } },
      { id: "sales", type: "MESSAGE", config: { text: "Talk to sales: {{lastReplyText}}" } },
      { id: "support", type: "MESSAGE", config: { text: "Talk to support: {{lastButtonId}}" } },
      { id: "typed", type: "MESSAGE", config: { text: "Free text: {{triggerText}}" } },
    ] };
    const prompt = await testRun({ definition });
    expect(await prompt.json()).toMatchObject({ data: { status: "PAUSED", awaitingReply: {
      nodeId: "prompt", buttons: [{ id: "sales", title: "Sales" }, { id: "support", title: "Support" }],
    } } });
    for (const [reply, detail] of [
      [{ kind: "button", buttonId: "sales" }, "Talk to sales: Sales"],
      [{ kind: "button", buttonId: "support" }, "Talk to support: support"],
      [{ kind: "text", text: "sales" }, "Free text: sales"],
    ] as const) {
      const result = await testRun({ definition, replies: [{ ...reply, nodeId: "prompt" }] });
      expect(await result.json()).toMatchObject({ data: {
        status: "COMPLETED", steps: [{ nodeId: "start" }, { nodeId: "prompt" }, { detail }],
      } });
    }
    const wrongButton = await testRun({ definition, replies: [{ nodeId: "prompt", kind: "button", buttonId: "foreign" }] });
    expect(await wrongButton.json()).toMatchObject({ data: { status: "FAILED" } });
    const malformed = structuredClone(definition);
    malformed.nodes[1].branches = { ...malformed.nodes[1].branches!, "button:foreign": "typed" } as typeof malformed.nodes[1]["branches"];
    expect((await testRun({ definition: malformed })).status).toBe(400);
  });

  it("opens a separate path for each choice of a waiting list", async () => {
    const definition = { nodes: [
      { id: "menu", type: "LIST", isEntry: true, config: { body: "Choose a topic", waitForButtonReply: true, rows: [
        { id: "orders", title: "Orders" }, { id: "returns", title: "Returns" },
      ] }, branches: { "button:returns": "back", typed: "other" } },
      { id: "back", type: "MESSAGE", config: { text: "Returns are free" } },
      { id: "other", type: "MESSAGE", config: { text: "You wrote {{lastReplyText}}" } },
    ] };
    const prompt = await testRun({ definition });
    expect(await prompt.json()).toMatchObject({ data: { status: "PAUSED", awaitingReply: { nodeId: "menu", buttons: [{ id: "orders" }, { id: "returns", title: "Returns" }] } } });
    const tapped = await testRun({ definition, replies: [{ nodeId: "menu", kind: "button", buttonId: "returns" }] });
    expect(await tapped.json()).toMatchObject({ data: { status: "COMPLETED", transcript: [
      { speaker: "bot", text: "Choose a topic" }, { speaker: "customer", text: "Returns" }, { speaker: "bot", text: "Returns are free" },
    ] } });
    const typed = await testRun({ definition, replies: [{ nodeId: "menu", kind: "text", text: "help" }] });
    expect(await typed.json()).toMatchObject({ data: { transcript: expect.arrayContaining([{ speaker: "bot", text: "You wrote help" }]) } });
  });

  it("previews a list selection or typed input through Wait for reply", async () => {
    const orderId = `orders_${"a".repeat(85)}`;
    const definition = { nodes: [
      { id: "list", type: "LIST", isEntry: true, next: "wait", config: { body: "Choose a topic", rows: [
        { id: orderId, title: "Orders" }, { id: "returns", title: "Returns" },
      ] } },
      { id: "wait", type: "WAIT_FOR_REPLY", next: "switch" },
      { id: "switch", type: "SWITCH", branches: { [orderId]: "orders", default: "other" } },
      { id: "orders", type: "MESSAGE", config: { text: "Opening orders" } },
      { id: "other", type: "MESSAGE", config: { text: "You wrote {{lastReplyText}}" } },
    ] };
    const prompt = await testRun({ definition, triggerText: "Hi" });
    expect(await prompt.json()).toMatchObject({ data: {
      status: "PAUSED", awaitingReply: { nodeId: "wait", buttons: [{ id: orderId, title: "Orders" }, { id: "returns", title: "Returns" }] },
    } });
    const selected = await testRun({ definition, triggerText: "Hi", replies: [{ nodeId: "wait", kind: "button", buttonId: orderId }] });
    expect(await selected.json()).toMatchObject({ data: { status: "COMPLETED", transcript: [
      { speaker: "customer", text: "Hi" }, { speaker: "bot", text: "Choose a topic" },
      { speaker: "customer", text: "Orders" }, { speaker: "bot", text: "Opening orders" },
    ] } });
    const typed = await testRun({ definition, replies: [{ nodeId: "wait", kind: "text", text: "help" }] });
    expect(await typed.json()).toMatchObject({ data: { status: "COMPLETED", transcript: [
      { speaker: "bot", text: "Choose a topic" }, { speaker: "customer", text: "help" }, { speaker: "bot", text: "You wrote help" },
    ] } });
  });

  it("validates answers, re-prompts, and exposes only values saved by the simulated question", async () => {
    const definition = { nodes: [
      { id: "ask", type: "ASK_QUESTION", isEntry: true, config: {
        question: "What is your email?", answerType: "email", saveAs: "email", retries: 1,
        retryMessage: "Enter a valid email.", saveToContactField: "custom_email",
      }, branches: { answered: "done", gave_up: "failed" } },
      { id: "done", type: "MESSAGE", config: { text: "Saved {{email}}" } },
      { id: "failed", type: "MESSAGE", config: { text: "We will try again later" } },
    ] };
    const initial = { definition, vars: { unrelated: "do not return this", email: "before@example.com" } };
    const invalid = { nodeId: "ask", kind: "text", text: "not an email" };
    const retry = await testRun({ ...initial, replies: [invalid] });
    expect(await retry.json()).toMatchObject({ data: { status: "PAUSED", awaitingReply: { nodeId: "ask", buttons: [] }, savedAnswers: {}, transcript: [
      { speaker: "bot", text: "What is your email?" }, { speaker: "customer", text: "not an email" }, { speaker: "bot", text: "Enter a valid email." },
    ] } });
    const valid = await testRun({ ...initial, replies: [invalid, { ...invalid, text: "TEST@Example.com" }] });
    const { data } = await valid.json();
    expect(data).toMatchObject({ status: "COMPLETED", steps: [
      { nodeId: "ask" }, { nodeId: "ask" }, { nodeId: "done", detail: "Saved test@example.com" },
    ] });
    expect(data.savedAnswers).toEqual({ email: "test@example.com" });
    const gaveUp = await testRun({ ...initial, replies: [invalid, invalid] });
    expect(await gaveUp.json()).toMatchObject({ data: { status: "COMPLETED", savedAnswers: {}, steps: [
      { nodeId: "ask" }, { nodeId: "ask" }, { nodeId: "failed" },
    ] } });
  });

  it("offers a choice question as clickable options while retaining typed choice matching", async () => {
    const definition = { nodes: [
      { id: "choice", type: "ASK_QUESTION", isEntry: true, config: { question: "Select size", answerType: "choice", saveAs: "size", options: ["Small", "Large"] } },
    ] };
    const prompt = await testRun({ definition });
    expect(await prompt.json()).toMatchObject({ data: { awaitingReply: { nodeId: "choice", buttons: [{ id: "1", title: "Small" }, { id: "2", title: "Large" }] } } });
    for (const reply of [{ kind: "button", buttonId: "2" }, { kind: "text", text: "large" }]) {
      const result = await testRun({ definition, replies: [{ nodeId: "choice", ...reply }] });
      expect(await result.json()).toMatchObject({ data: { status: "COMPLETED", savedAnswers: { size: "Large" } } });
    }
  });
});

describe("saved chatbot routing", () => {
  it.each([
    { method: "POST", path: "/publish", body: {} },
    { method: "PATCH", path: "", body: { isActive: true } },
  ])("blocks $method $path when the saved timeout target is missing", async ({ method, path, body }) => {
    const response = await fetch(`${url}/flow-with-deleted-timeout${path}`, {
      method,
      headers: { "content-type": "application/json", "x-test-tenant": "tenant-a" },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Node "wait" config.timeoutNodeId references unknown id "deleted".' });
    expect(mocks.updateFlow).not.toHaveBeenCalled();
  });
});

describe("chatbot fallback template picker", () => {
  it("requires publish permission and only returns the requesting workspace's eligible fields", async () => {
    mocks.findTenant.mockImplementation(async ({ where: { id } }) => id === "tenant-a"
      ? { wabaId: "waba-a", wabaPhoneNumber: "phone-a", wabaAccessToken: "fixture", metaBusinessId: "meta-direct:v1:123" }
      : null);
    mocks.findTemplates.mockResolvedValue([{ id: "template-a", name: "follow_up", language: "en_US", category: "UTILITY", metaTemplateId: "meta-a", bodyText: "Hi {{1}}", buttons: [] }]);
    const templates = (tenant: string, role = UserRole.BUSINESS_ADMIN) => fetch(`${url}/fallback-templates`, {
      headers: { "x-test-tenant": tenant, "x-test-role": role },
    });
    expect((await templates("tenant-a", UserRole.AGENT)).status).toBe(403);
    expect(await (await templates("tenant-b")).json()).toEqual({ success: true, data: [] });
    expect(await (await templates("tenant-a")).json()).toEqual({ success: true, data: [{ id: "template-a", name: "follow_up", language: "en_US", bodyText: "Hi {{1}}", bodyParamsCount: 1 }] });
    expect(mocks.findTemplates).toHaveBeenCalledTimes(1);
    expect(mocks.findTemplates).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "tenant-a", status: "APPROVED" }) }));
  });
});
