// T-072: flow runtime integration tests — DELAY suspend/resume,
// CONDITION branching, and the WEBHOOK node — exercised through the
// real executeFlowRun loop and the real node handlers, with Prisma
// replaced by an in-memory FlowRun store.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

interface FakeRun {
  id: string;
  tenantId: string;
  flowId: string;
  contactId: string | null;
  conversationId: string | null;
  status: string;
  currentNodeId: string | null;
  resumeAt: Date | null;
  context: string;
  trail: string;
  error?: string | null;
  completedAt?: Date | null;
}

const mocks = vi.hoisted(() => {
  const runs = new Map<string, FakeRun>();
  const flows = new Map<
    string,
    { id: string; nodes: string; edges: string | null; trigger?: string; isActive?: boolean; isPublished?: boolean }
  >();
  return {
    runs,
    flows,
    findFlows: vi.fn(),
    requestFlowUrl: vi.fn(),
    inbound: vi.fn(),
    eligible: vi.fn(),
    scheduledChat: vi.fn(),
    findActiveThread: vi.fn(),
    updateThread: vi.fn(),
    createThread: vi.fn(),
    pausedChat: vi.fn(),
    sendText: vi.fn(),
    sendMedia: vi.fn(),
    sendTemplate: vi.fn(),
    sendButtons: vi.fn(),
    sendList: vi.fn(),
    findNumber: vi.fn(),
    logMessage: vi.fn(),
    getContact: vi.fn(),
    getTemplate: vi.fn(),
    getTenant: vi.fn(),
    prepareTemplate: vi.fn(),
    canSend: vi.fn(),
  };
});

vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexaflow/db")>()),
  prisma: {
    flowRun: {
      findUnique: vi.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(mocks.runs.get(where.id) ?? null),
      ),
      update: vi.fn(
        ({ where, data }: { where: { id: string }; data: Partial<FakeRun> }) => {
          const run = mocks.runs.get(where.id);
          if (!run) throw new Error("run not found");
          Object.assign(run, data);
          return Promise.resolve(run);
        },
      ),
      updateMany: vi.fn(
        ({
          where,
          data,
        }: {
          where: { id: string; status?: string };
          data: Partial<FakeRun>;
        }) => {
          const run = mocks.runs.get(where.id);
          if (!run || (where.status && run.status !== where.status)) {
            return Promise.resolve({ count: 0 });
          }
          Object.assign(run, data);
          return Promise.resolve({ count: 1 });
        },
      ),
      create: vi.fn(({ data }: { data: Omit<FakeRun, "id"> }) => {
        const id = `run-${mocks.runs.size + 1}`;
        const run: FakeRun = {
          id,
          resumeAt: null,
          currentNodeId: null,
          ...data,
        } as FakeRun;
        mocks.runs.set(id, run);
        return Promise.resolve(run);
      }),
      findMany: vi.fn(() => Promise.resolve([])),
    },
    chatbotFlow: {
      findUnique: vi.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(mocks.flows.get(where.id) ?? null),
      ),
      findFirst: vi.fn(({ where }: { where: { id: string } }) =>
        Promise.resolve(mocks.flows.get(where.id) ?? null),
      ),
      findMany: mocks.findFlows,
    },
    contact: {
      findFirst: mocks.eligible,
      findUnique: mocks.getContact,
      update: vi.fn(),
    },
    tenant: { findUnique: mocks.getTenant, findFirst: mocks.getTenant },
    whatsAppTemplate: { findFirst: mocks.getTemplate },
    message: { findFirst: mocks.inbound, create: mocks.logMessage },
    conversation: { update: vi.fn(), findFirst: (args: { where: { chatbotPaused?: boolean } }) => (
      args.where.chatbotPaused ? mocks.pausedChat(args) : mocks.scheduledChat(args)
    ) },
    wabaNumber: { findFirst: mocks.findNumber },
    $transaction: (work: (tx: unknown) => unknown) => work({
      tenant: { findUnique: mocks.getTenant },
      contact: { findFirst: mocks.eligible },
      wabaNumber: { findFirst: mocks.findNumber },
      conversation: { findFirst: mocks.findActiveThread, update: mocks.updateThread, create: mocks.createThread },
      message: { create: mocks.logMessage },
    }),
    $queryRaw: vi.fn(() => Promise.resolve([1])),
  },
}));

// The engine pulls in the BullMQ queue plumbing; none of it matters for
// direct executeFlowRun calls.
vi.mock("../../lib/queue", () => ({
  getFlowQueue: vi.fn(() => ({
    removeJobScheduler: vi.fn(),
    upsertJobScheduler: vi.fn(),
  })),
  getQueueConnection: vi.fn(),
  QueueNames: { FLOW_DISPATCH: "flow-dispatch" },
  trackWorker: vi.fn(),
}));

// nodes.ts side-effect imports that hit WhatsApp / billing / AI. The
// nodes under test (START, END, CONDITION, DELAY, WEBHOOK) never call
// these, but the module graph needs them mocked to load.
vi.mock("../whatsapp.service", () => ({
  sendWhatsAppText: mocks.sendText,
  sendWhatsAppTemplate: mocks.sendTemplate,
  sendWhatsAppMedia: mocks.sendMedia,
  sendWhatsAppButtons: mocks.sendButtons,
  sendWhatsAppList: mocks.sendList,
  sendWhatsAppCtaUrl: vi.fn(),
  sendWhatsAppCatalog: vi.fn(),
  sendWhatsAppOrderDetails: vi.fn(),
}));
vi.mock("../webhook.service", () => ({ emitWebhookEvent: vi.fn() }));
vi.mock("../conversationTemplate.service", () => ({ prepareApprovedTextTemplate: mocks.prepareTemplate }));
vi.mock("../sendThrottle.service", () => ({
  canSendNow: mocks.canSend,
  recordSend: vi.fn(),
}));
vi.mock("../billing.service", () => ({
  assertCanAffordMessage: vi.fn(),
  debitMessage: vi.fn(),
}));
vi.mock("../whatsapp/metaBilling", () => ({
  resolveWhatsAppMessageBilling: vi.fn(async () => ({ metaBillingDirect: true })),
}));
vi.mock("../routing.service", () => ({ pickNextAgent: vi.fn() }));
vi.mock("../ai.service", () => ({ suggestReplies: vi.fn() }));
vi.mock("../../lib/tokenCrypto", () => ({
  decryptTokenIfNeeded: vi.fn((t: string) => t),
}));
vi.mock("./flowHttp", async (importOriginal) => ({
  ...await importOriginal<typeof import("./flowHttp")>(),
  requestFlowUrl: mocks.requestFlowUrl,
}));
vi.mock("./aiNodes", () => ({ aiFlowNodeHandlers: {} }));

import { executeFlowRun, isReplyRecord, readRunLimits, startFlowRun, visitsSinceLastReply } from "./engine";
import { simulateFlow } from "./simulator";
import { createFlowSchema, validateFlowDefinition, validateIncomingTrigger } from "./flowValidation";
import { matchesConditionGroups, matchesTriggerKeyword, triggerOptionsOf } from "./conditionGroups";

describe("Nexadly own-test menu draft", () => {
  const bundle = JSON.parse(readFileSync(new URL("../../fixtures/nexadly-drafts/drafts.json", import.meta.url), "utf8")) as { visualFlow: unknown };
  const draft = createFlowSchema.parse(bundle.visualFlow);
  const options = triggerOptionsOf(draft.definition.nodes) as { keywordMatch: "exact"; conditions: unknown };
  const previewFlow = { nodes: JSON.stringify(draft.definition.nodes), edges: null };

  it("validates the complete menu while retaining both inactive and WhatsApp-off gates", () => {
    expect(draft).toMatchObject({ isActive: false, isPublished: false, whatsappEnabled: false });
    expect(() => validateIncomingTrigger(draft.trigger, draft.triggerKeywords, draft.definition.nodes)).not.toThrow();
    expect(() => validateFlowDefinition(draft.definition, true)).not.toThrow();
    expect(matchesTriggerKeyword("  Nexadly Test  ", draft.triggerKeywords[0], options.keywordMatch)).toBe(true);
    expect(matchesTriggerKeyword("nexadly test something", draft.triggerKeywords[0], options.keywordMatch)).toBe(false);
    const recipient = { contactPhone: "+91 90000 00001" };
    expect(matchesConditionGroups(options.conditions, { ...recipient, whatsappNumber: "+1 (555) 010-0001" })).toBe(true);
    expect(matchesConditionGroups(options.conditions, { ...recipient, whatsappNumber: "+15550000000" })).toBe(false);
    expect(matchesConditionGroups(options.conditions, { whatsappNumber: "+15550100001", contactPhone: "+919999999999" })).toBe(false);
    expect(matchesConditionGroups(options.conditions, { whatsappNumber: "+15550100001" })).toBe(false);
    expect(matchesConditionGroups(options.conditions, {})).toBe(false);
  });

  it.each(["demo", "support", "callback"])("previews the %s button through the real simulator without dispatch", (buttonId) => {
    const pending = simulateFlow(previewFlow, { triggerText: "nexadly test" });
    expect(pending.status).toBe("PAUSED");
    expect(pending.awaitingReply?.buttons.map(button => button.id)).toEqual(["demo", "support", "callback"]);
    const result = simulateFlow(previewFlow, { replies: [{ kind: "button", nodeId: "menu", buttonId }] });
    expect(result.status).toBe("COMPLETED");
    expect(result.steps.map(step => step.nodeId)).toEqual(["start", "menu", buttonId, "done"]);
    expect(result.transcript?.some(entry => entry.speaker === "bot" && /Please share|Please describe/.test(entry.text))).toBe(true);
    expect(mocks.sendText).not.toHaveBeenCalled();
    expect(mocks.sendButtons).not.toHaveBeenCalled();
  });

  it("routes a typed reply and rejects a stale or unknown button without sending", () => {
    const typed = simulateFlow(previewFlow, { replies: [{ kind: "text", nodeId: "menu", text: "I need help" }] });
    expect(typed.status).toBe("COMPLETED");
    expect(typed.steps.map(step => step.nodeId)).toEqual(["start", "menu", "typed", "done"]);
    expect(simulateFlow(previewFlow, { replies: [{ kind: "button", nodeId: "menu", buttonId: "unknown" }] }).status).toBe("FAILED");
    expect(mocks.sendText).not.toHaveBeenCalled();
  });
});

function seedFlow(nodes: unknown[]): string {
  const id = `flow-${mocks.flows.size + 1}`;
  mocks.flows.set(id, { id, nodes: JSON.stringify(nodes), edges: null });
  return id;
}

function seedRun(
  flowId: string,
  overrides: Partial<FakeRun> = {},
): FakeRun {
  const id = `run-${mocks.runs.size + 1}`;
  const run: FakeRun = {
    id,
    tenantId: "t1",
    flowId,
    contactId: null,
    conversationId: null,
    status: "RUNNING",
    currentNodeId: null,
    resumeAt: null,
    context: "{}",
    trail: "[]",
    ...overrides,
  };
  mocks.runs.set(run.id, run);
  return run;
}

beforeEach(() => {
  mocks.runs.clear();
  mocks.flows.clear();
  mocks.findFlows.mockReset().mockResolvedValue([]);
  mocks.requestFlowUrl.mockReset();
  mocks.inbound.mockReset().mockResolvedValue(null);
  mocks.eligible.mockReset().mockResolvedValue({ id: "contact-1" });
  mocks.scheduledChat.mockReset().mockResolvedValue({ contactId: "contact-1" });
  mocks.findActiveThread.mockReset().mockResolvedValue(null);
  mocks.updateThread.mockReset();
  mocks.createThread.mockReset();
  mocks.pausedChat.mockReset().mockResolvedValue(null);
  mocks.findNumber.mockReset().mockResolvedValue(null);
  mocks.sendText.mockReset().mockResolvedValue("wamid.text");
  mocks.sendMedia.mockReset().mockResolvedValue("wamid.media");
  mocks.sendTemplate.mockReset().mockResolvedValue("wamid.template");
  mocks.sendButtons.mockReset().mockResolvedValue("wamid.mock");
  mocks.sendList.mockReset().mockResolvedValue("wamid.mock");
  mocks.logMessage.mockReset().mockResolvedValue({ id: "outbound-message" });
  mocks.getContact.mockReset().mockResolvedValue(null);
  mocks.getTenant.mockReset().mockResolvedValue(null);
  mocks.getTemplate.mockReset().mockResolvedValue(null);
  mocks.prepareTemplate.mockReset();
  mocks.canSend.mockReset().mockResolvedValue({ ok: true });
});

describe("simulateFlow", () => {
  it("follows the sample message branch and pauses before a live webhook", () => {
    const flowId = seedFlow([
      { id: "start", type: "START", next: "condition" },
      { id: "condition", type: "CONDITION", config: {
        rules: [{ path: "triggerText", op: "equals", value: "yes", goto: "message" }],
        default: "end",
      } },
      { id: "message", type: "MESSAGE", config: { text: "You wrote {{triggerText}}" }, next: "webhook" },
      { id: "webhook", type: "WEBHOOK", config: { url: "https://example.test/order" }, next: "end" },
      { id: "end", type: "END" },
    ]);
    const flow = mocks.flows.get(flowId)!;

    const result = simulateFlow(flow, { triggerText: "YES" });
    expect(result.status).toBe("PAUSED");
    expect(result.steps.map(({ nodeId }) => nodeId)).toEqual(["start", "condition", "message", "webhook"]);
    expect(result.steps[2]?.detail).toBe("You wrote YES");
    expect(simulateFlow(flow, { triggerText: "no" }).status).toBe("COMPLETED");
    expect(mocks.requestFlowUrl).not.toHaveBeenCalled();
    expect(mocks.runs.size).toBe(0);
  });
});

describe("condition groups in published flows", () => {
  const groups = { mode: "all", groups: [{ mode: "all", rules: [{ field: "contactTag", operator: "equals", value: "partner" }] }] };

  it("continues to the next matching keyword flow if its scoped contact fails the filter", async () => {
    const { findFlowForInbound } = await import("./engine");
    mocks.eligible.mockResolvedValue({ name: "Asha", phoneNumber: "+919000000000", tags: ["customer"] });
    mocks.findFlows.mockResolvedValue([
      { id: "partner", triggerKeywords: ["catalogue"], nodes: JSON.stringify([{ type: "START", config: { triggerOptions: { keywordMatch: "exact", conditions: groups } } }]) },
      { id: "customer", triggerKeywords: ["catalogue"], nodes: JSON.stringify([{ type: "START", config: { triggerOptions: { keywordMatch: "exact" } } }]) },
    ]);
    expect(await findFlowForInbound("t1", "Catalogue", "contact-1")).toBe("customer");
    expect(mocks.eligible).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "contact-1", tenantId: "t1" } }));
  });

  it.each([["partner", "yes"], ["customer", "no"]])("routes %s to the %s branch at runtime", async (tag, branch) => {
    mocks.eligible.mockResolvedValue({ name: "Asha", phoneNumber: "+919000000000", tags: [tag] });
    const id = seedFlow([
      { id: "decision", type: "CONDITION", config: { conditions: groups }, branches: { yes: "yes", no: "no" } },
      { id: "yes", type: "END" }, { id: "no", type: "END" },
    ]);
    const run = seedRun(id, { contactId: "contact-1" });
    await executeFlowRun(run.id);
    expect(JSON.parse(run.trail).map((item: { nodeId: string }) => item.nodeId)).toEqual(["decision", branch]);
  });
});

describe("executeFlowRun — one-time scheduled starts", () => {
  const scheduledId = `scheduled_1790000000000_${"a".repeat(64)}`;

  function seedScheduledRun(overrides: Partial<FakeRun> = {}) {
    const flowId = seedFlow([{ id: "start", type: "START", next: "end" }, { id: "end", type: "END" }]);
    Object.assign(mocks.flows.get(flowId)!, { trigger: "scheduled_date", isActive: true, isPublished: true });
    return seedRun(flowId, { id: scheduledId, resumeAt: new Date(0), conversationId: "conv-1", contactId: "contact-1", ...overrides });
  }

  it("will not start a scheduled flow before a due worker claims it", async () => {
    const run = seedScheduledRun({ status: "WAITING" });
    await executeFlowRun(run.id, true);
    await executeFlowRun(run.id);
    expect(run.status).toBe("WAITING");
    expect(run.trail).toBe("[]");
    expect(mocks.scheduledChat).not.toHaveBeenCalled();
  });

  it("runs once after a due claim and revalidates the original tenant/contact/conversation", async () => {
    const run = seedScheduledRun();
    await executeFlowRun(run.id, true);
    await executeFlowRun(run.id, true);
    expect(run.status).toBe("COMPLETED");
    expect(JSON.parse(run.trail).map(({ nodeId }: { nodeId: string }) => nodeId)).toEqual(["start", "end"]);
    expect(mocks.scheduledChat).toHaveBeenCalledTimes(1);
    expect(mocks.scheduledChat).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      id: "conv-1", tenantId: "t1", contactId: "contact-1", contact: { tenantId: "t1", optedOut: false },
    }) }));
  });

  it("aborts before execution if the flow or the conversation loses eligibility", async () => {
    const paused = seedScheduledRun();
    mocks.flows.get(paused.flowId)!.isActive = false;
    await executeFlowRun(paused.id, true);
    expect(paused.status).toBe("ABORTED");
    expect(mocks.scheduledChat).not.toHaveBeenCalled();

    const optedOut = seedScheduledRun();
    mocks.scheduledChat.mockResolvedValue(null);
    await executeFlowRun(optedOut.id, true);
    expect(optedOut.status).toBe("ABORTED");
    expect(optedOut.trail).toBe("[]");
  });
});

describe("executeFlowRun — inbox chatbot pause", () => {
  const outboundNode = { id: "send", type: "WEBHOOK", config: { url: "https://example.test/side-effect" } };

  it("aborts a previously claimed run for the paused conversation before any outbound node", async () => {
    const flowId = seedFlow([outboundNode]);
    const run = seedRun(flowId, { conversationId: "conv-1", contactId: "contact-1", resumeAt: new Date(0) });
    mocks.pausedChat.mockResolvedValue({ id: "conv-1" });
    await executeFlowRun(run.id, true);
    expect(run.status).toBe("ABORTED");
    expect(run.error).toMatch(/chatbot paused/i);
    expect(run.resumeAt).toBeNull();
    expect(mocks.requestFlowUrl).not.toHaveBeenCalled();
  });

  it("checks the actual primary conversation for a new contact-only visual flow", async () => {
    const flowId = seedFlow([outboundNode]);
    mocks.pausedChat.mockResolvedValue({ id: "paused-primary" });
    await expect(startFlowRun({ tenantId: "t1", flowId, contactId: "contact-1" })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.pausedChat).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      tenantId: "t1", contactId: "contact-1", isActive: true, channel: "WHATSAPP", chatbotPaused: true,
      AND: [{ OR: [{ wabaNumberId: null }, { wabaNumber: { tenantId: "t1", isPrimary: true } }] }],
      OR: [{ chatbotPausedUntil: null }, { chatbotPausedUntil: { gt: expect.any(Date) } }],
    }) }));
    expect(mocks.runs.size).toBe(0);
  });

  it.each([null, "next"])("never revives a cancelled run after an in-flight node finishes (next: %s)", async (next) => {
    const flowId = seedFlow([
      { ...outboundNode, next },
      { ...outboundNode, id: "next", config: { url: "https://example.test/second-effect" } },
    ]);
    const run = seedRun(flowId, { conversationId: "conv-1", contactId: "contact-1" });
    mocks.requestFlowUrl.mockImplementation(async () => {
      // The Inbox transaction aborts the run, even if the conversation was
      // already resumed by the time this external request finishes.
      run.status = "ABORTED";
      return { status: 200, contentType: "application/json", body: '{"ok":true}' };
    });
    await executeFlowRun(run.id);
    expect(mocks.requestFlowUrl).toHaveBeenCalledTimes(1);
    expect(run.status).toBe("ABORTED");
  });
});

describe("executeFlowRun — CONDITION branching", () => {
  const nodes = [
    { id: "start", type: "START", isEntry: true, next: "branch" },
    {
      id: "branch",
      type: "CONDITION",
      config: {
        rules: [{ path: "triggerText", op: "equals", value: "yes", goto: "end-yes" }],
        default: "end-no",
      },
    },
    { id: "end-yes", type: "END" },
    { id: "end-no", type: "END" },
  ];

  it("takes the matching rule's goto branch", async () => {
    const flowId = seedFlow(nodes);
    const run = seedRun(flowId, {
      context: JSON.stringify({ triggerText: "YES" }), // equals is case-insensitive
    });

    await executeFlowRun(run.id);

    expect(run.status).toBe("COMPLETED");
    const trail = JSON.parse(run.trail) as Array<{ nodeId: string }>;
    expect(trail.map((t) => t.nodeId)).toEqual(["start", "branch", "end-yes"]);
  });

  it("falls back to the default branch when no rule matches", async () => {
    const flowId = seedFlow(nodes);
    const run = seedRun(flowId, {
      context: JSON.stringify({ triggerText: "nope" }),
    });

    await executeFlowRun(run.id);

    expect(run.status).toBe("COMPLETED");
    const trail = JSON.parse(run.trail) as Array<{ nodeId: string }>;
    expect(trail.map((t) => t.nodeId)).toEqual(["start", "branch", "end-no"]);
  });
});

describe("executeFlowRun — reply deadlines", () => {
  function dueWait() {
    const flowId = seedFlow([
      { id: "wait", type: "WAIT_FOR_REPLY", config: { timeoutNodeId: "follow-up" }, next: "received" },
      { id: "follow-up", type: "END" },
      { id: "received", type: "END" },
    ]);
    return seedRun(flowId, {
      currentNodeId: "wait",
      contactId: "contact-1",
      conversationId: "conversation-1",
      resumeAt: new Date("2026-01-01T00:05:00.000Z"),
      trail: JSON.stringify([{ nodeId: "wait", type: "WAIT_FOR_REPLY", at: "2026-01-01T00:00:00.000Z", result: { waiting: true } }]),
    });
  }

  it("takes the no-reply branch after the deadline", async () => {
    const run = dueWait();
    await executeFlowRun(run.id, true);
    expect(run.status).toBe("COMPLETED");
    expect(JSON.parse(run.context).waitOutcome).toBe("no_reply");
    expect(JSON.parse(run.trail).at(-1).nodeId).toBe("follow-up");
  });

  it("does not count reply and timeout records against the node limit", async () => {
    const run = dueWait();
    const at = "2026-01-01T00:00:00.000Z";
    run.trail = JSON.stringify([
      ...Array.from({ length: 47 }, () => ({ nodeId: "start", type: "START", at })),
      { nodeId: "prompt", type: "BUTTONS", at, result: { waiting: true } },
      { nodeId: "prompt", type: "BUTTONS", at, result: { reply: "button", buttonId: "yes" } },
      ...JSON.parse(run.trail),
    ]);

    await executeFlowRun(run.id, true);

    expect(run.status).toBe("COMPLETED");
    expect(JSON.parse(run.trail).at(-1).nodeId).toBe("follow-up");
  });

  it("uses a reply already persisted before the deadline, even if resume is delayed", async () => {
    const run = dueWait();
    mocks.inbound.mockResolvedValue({ content: "I can attend" });
    await executeFlowRun(run.id, true);
    expect(JSON.parse(run.context)).toMatchObject({ waitOutcome: "reply", lastReplyText: "I can attend" });
    expect(JSON.parse(run.trail).at(-1).nodeId).toBe("received");
    expect(mocks.inbound).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ conversation: { tenantId: "t1", contactId: "contact-1" }, direction: "INBOUND" }),
    }));
  });

  it("finishes without a branch after opt-out or a missing contact", async () => {
    const run = dueWait();
    mocks.eligible.mockResolvedValue(null);
    await executeFlowRun(run.id, true);
    expect(run.status).toBe("COMPLETED");
    expect(JSON.parse(run.context).waitOutcome).toBe("cancelled");
    expect(mocks.inbound).not.toHaveBeenCalled();
  });

  it("expires a reply-button prompt without resending it", async () => {
    const flowId = seedFlow([{ id: "prompt", type: "BUTTONS", config: { waitForButtonReply: true } }]);
    const run = seedRun(flowId, {
      currentNodeId: "prompt",
      resumeAt: new Date("2026-01-01T00:05:00.000Z"),
      trail: JSON.stringify([{ nodeId: "prompt", type: "BUTTONS", at: "2026-01-01T00:00:00.000Z", result: { waiting: true } }]),
    });
    await executeFlowRun(run.id, true);
    expect(run).toMatchObject({ status: "COMPLETED", currentNodeId: null, resumeAt: null });
    expect(JSON.parse(run.context)).toMatchObject({ waitingForReply: false, waitOutcome: "no_reply" });
    expect(mocks.sendButtons).not.toHaveBeenCalled();
  });
});

describe("executeFlowRun — reply button sends", () => {
  const buttons = [{ id: "sales", title: "Sales" }, { id: "support", title: "Support" }];
  const config = { body: "Choose a team", buttons };

  beforeEach(() => {
    mocks.getContact.mockResolvedValue({ id: "contact-1", phoneNumber: "+911234567890", optedOut: false });
    mocks.getTenant.mockResolvedValue({ wabaPhoneNumber: "primary-phone", wabaAccessToken: "fixture-token" });
    mocks.canSend.mockResolvedValue({ allowed: true });
  });

  function start(branching: boolean) {
    const flow = seedFlow([
      {
        id: "prompt", type: "BUTTONS", config: { ...config, waitForButtonReply: branching },
        ...(branching ? { branches: { "button:sales": "end" } } : { next: "end" }),
      },
      { id: "end", type: "END" },
    ]);
    return seedRun(flow, { conversationId: "conversation-1", contactId: "contact-1" });
  }

  it("sends opaque IDs on the same primary-number thread and saves a fresh mapping per prompt", async () => {
    const first = start(true);
    const second = start(true);
    await executeFlowRun(first.id);
    await executeFlowRun(second.id);
    const sends = mocks.sendButtons.mock.calls.map(([payload]) => payload);
    expect(sends).toHaveLength(2);
    expect(sends[0]).toMatchObject({ phoneNumberId: "primary-phone", buttons: [
      { id: expect.stringMatching(/^nxb_.+_1$/), title: "Sales" },
      { id: expect.stringMatching(/^nxb_.+_2$/), title: "Support" },
    ] });
    expect(sends[0].buttons[0].id).not.toBe(sends[1].buttons[0].id);
    expect(first).toMatchObject({ status: "WAITING", currentNodeId: "prompt", resumeAt: expect.any(Date) });
    expect(JSON.parse(first.trail).at(-1).result.promptButtons).toEqual(Object.fromEntries(
      sends[0].buttons.map(({ id }: { id: string }, index: number) => [id, buttons[index]]),
    ));
    expect(mocks.scheduledChat).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "conversation-1", tenantId: "t1", contactId: "contact-1", channel: "WHATSAPP" },
    }));
  });

  it.each([true, false])("sends a list and waits only when its choices have paths (%s)", async (waiting) => {
    const rows = [{ id: "row_1", title: "Track order", description: "See where it is" }, { id: "row_2", title: "Returns" }];
    const flow = seedFlow([
      { id: "menu", type: "LIST", config: { body: "Choose", buttonLabel: "Menu", rows, ...(waiting ? { waitForButtonReply: true } : {}) },
        ...(waiting ? { branches: { "button:row_1": "end" } } : { next: "end" }) },
      { id: "end", type: "END" },
    ]);
    const run = seedRun(flow, { conversationId: "conversation-1", contactId: "contact-1" });
    await executeFlowRun(run.id);
    const sent = mocks.sendList.mock.calls[0][0].rows;
    if (!waiting) {
      expect(sent).toMatchObject(rows);
      expect(run.status).toBe("COMPLETED");
      return;
    }
    expect(sent[0]).toMatchObject({ id: expect.stringMatching(/^nxb_.+_1$/), title: "Track order", description: "See where it is" });
    expect(run).toMatchObject({ status: "WAITING", currentNodeId: "menu" });
    expect(JSON.parse(run.trail).at(-1).result.promptButtons[sent[1].id]).toEqual({ id: "row_2", title: "Returns" });

    run.status = "RUNNING"; // what the due scanner does once the 24 hours pass
    run.resumeAt = new Date(Date.now() - 1000);
    await executeFlowRun(run.id, true);
    expect(run.status).toBe("COMPLETED");
    expect(JSON.parse(run.trail).at(-1)).toMatchObject({ type: "LIST", result: { outcome: "no_reply" } });
  });

  it("skips an unmatched sender thread without sending or creating a wait", async () => {
    mocks.scheduledChat.mockResolvedValue(null);
    const run = start(true);
    await executeFlowRun(run.id);
    expect(run.status).toBe("COMPLETED");
    expect(mocks.sendButtons).not.toHaveBeenCalled();
    expect(mocks.logMessage).not.toHaveBeenCalled();
  });

  it("sends and waits in the original secondary-number conversation", async () => {
    mocks.scheduledChat.mockResolvedValue({ wabaNumberId: "secondary" });
    mocks.findNumber.mockResolvedValue({ phoneNumberId: "secondary-phone", accessToken: "secondary-token", status: "ACTIVE" });
    const run = start(true);
    await executeFlowRun(run.id);
    expect(mocks.sendButtons).toHaveBeenCalledWith(expect.objectContaining({ phoneNumberId: "secondary-phone", accessToken: "secondary-token" }));
    expect(mocks.logMessage).toHaveBeenCalledWith({ data: expect.objectContaining({ conversationId: "conversation-1" }) });
    expect(run).toMatchObject({ status: "WAITING", conversationId: "conversation-1", currentNodeId: "prompt" });
  });

  it("does not fall back to the primary when the secondary number is disabled", async () => {
    mocks.scheduledChat.mockResolvedValue({ wabaNumberId: "secondary" });
    mocks.findNumber.mockResolvedValue({ phoneNumberId: "secondary-phone", accessToken: "secondary-token", status: "DISABLED" });
    const run = start(true);
    await executeFlowRun(run.id);
    expect(run.status).toBe("COMPLETED");
    expect(mocks.sendButtons).not.toHaveBeenCalled();
    expect(JSON.parse(run.trail).at(-1).result).toEqual({ skipped: "WhatsApp number unavailable" });
  });

  it("keeps legacy provider button IDs and the immediate next step", async () => {
    const run = start(false);
    await executeFlowRun(run.id);
    expect(run.status).toBe("COMPLETED");
    expect(mocks.sendButtons).toHaveBeenCalledWith(expect.objectContaining({ buttons }));
    expect(JSON.parse(run.trail).at(-1).nodeId).toBe("end");
  });

  it("fails a reply menu when the provider rejects its prompt instead of reporting completion", async () => {
    const message = "WhatsApp connection authentication failed. Update this number's access token.";
    mocks.sendButtons.mockRejectedValue(new ApiError(ErrorCodes.BAD_REQUEST, 502, message));
    const run = start(true);

    await executeFlowRun(run.id);

    expect(run).toMatchObject({ status: "FAILED", error: message, resumeAt: null, completedAt: expect.any(Date) });
    expect(JSON.parse(run.trail).at(-1).result).toEqual({ error: message, code: ErrorCodes.BAD_REQUEST });
    expect(JSON.parse(run.context).waitingForReply).not.toBe(true);
    expect(mocks.sendButtons).toHaveBeenCalledTimes(1);
    expect(mocks.logMessage).not.toHaveBeenCalled();
    expect(mocks.sendText).not.toHaveBeenCalled();
  });

  it("preserves legacy linear button-send error continuation", async () => {
    mocks.sendButtons.mockRejectedValue(new ApiError(ErrorCodes.BAD_REQUEST, 502, "Provider rejected the message"));
    const run = start(false);

    await executeFlowRun(run.id);

    expect(run.status).toBe("COMPLETED");
    expect(JSON.parse(run.trail).map((entry: { nodeId: string }) => entry.nodeId)).toEqual(["prompt", "end"]);
    expect(mocks.sendButtons).toHaveBeenCalledTimes(1);
    expect(mocks.logMessage).not.toHaveBeenCalled();
  });

  it.each(["opted_out", "closed_window"])("keeps an intentionally skipped %s reply menu completed", async (reason) => {
    if (reason === "opted_out") mocks.getContact.mockResolvedValue({ id: "contact-1", phoneNumber: "+911234567890", optedOut: true });
    else mocks.scheduledChat.mockResolvedValue({ contactId: "contact-1", lastInboundAt: new Date(Date.now() - 48 * 60 * 60 * 1000) });
    const run = start(true);

    await executeFlowRun(run.id);

    expect(run.status).toBe("COMPLETED");
    expect(run.error).toBeUndefined();
    expect(JSON.parse(run.trail).at(-1).result).toEqual({ skipped: reason === "opted_out" ? "contact opted out or missing" : "WhatsApp reply window closed" });
    expect(mocks.sendButtons).not.toHaveBeenCalled();
    expect(mocks.logMessage).not.toHaveBeenCalled();
  });
});

describe("contact-only reply prompts", () => {
  it.each([
    { scenario: "prefers the primary chat when a legacy chat also exists", mirrored: true, primaryThread: true, expected: "primary-thread" },
    { scenario: "keeps the unbound chat when the primary has no mirror", mirrored: false, primaryThread: false, expected: "legacy-thread" },
  ])("$scenario", async ({ mirrored, primaryThread, expected }) => {
    const scope = { tenantId: "t1", contactId: "contact-1", channel: "WHATSAPP", isActive: true };
    const threads = [
      { ...scope, id: "secondary-thread", wabaNumberId: "secondary-number" },
      { ...scope, id: "legacy-thread", wabaNumberId: null },
      ...(primaryThread ? [{ ...scope, id: "primary-thread", wabaNumberId: "primary-number" }] : []),
    ];
    mocks.getContact.mockResolvedValue({ id: "contact-1", phoneNumber: "+911234567890", optedOut: false });
    mocks.getTenant.mockResolvedValue({ wabaPhoneNumber: "primary-phone", wabaAccessToken: "fixture-token" });
    mocks.canSend.mockResolvedValue({ allowed: true });
    mocks.findNumber.mockResolvedValue(mirrored ? { id: "primary-number" } : null);
    mocks.findActiveThread.mockImplementation(async ({ where }) => threads.find((thread) =>
      Object.entries(where).every(([key, value]) => thread[key as keyof typeof thread] === value),
    ) ?? null);
    mocks.updateThread.mockImplementation(async ({ where }) => ({ id: where.id }));
    mocks.logMessage.mockImplementationOnce(async ({ data }) => ({ id: "outbound-message", conversationId: data.conversationId }));
    mocks.sendText.mockResolvedValue("wamid.prompt");
    const flow = seedFlow([{ id: "prompt", type: "ASK_QUESTION", config: { question: "How can we help?", saveAs: "answer" } }]);
    const run = seedRun(flow, { conversationId: null, contactId: "contact-1" });
    await executeFlowRun(run.id);
    expect(mocks.findActiveThread).toHaveBeenCalledTimes(1);
    expect(mocks.createThread).not.toHaveBeenCalled();
    expect(mocks.logMessage).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ conversationId: expected }) }));
    expect(run).toMatchObject({ status: "WAITING", conversationId: expected, currentNodeId: "prompt" });
  });
});

describe("executeFlowRun — conversation sender scope", () => {
  beforeEach(() => {
    mocks.getContact.mockResolvedValue({ id: "contact-1", phoneNumber: "+911234567890", optedOut: false });
    mocks.getTenant.mockResolvedValue({ wabaPhoneNumber: "primary-phone", wabaAccessToken: "primary-token" });
    mocks.scheduledChat.mockResolvedValue({ wabaNumberId: "secondary", wabaNumber: { tenantId: "t1", phoneNumberId: "secondary-phone", status: "ACTIVE" } });
    mocks.findNumber.mockResolvedValue({ phoneNumberId: "secondary-phone", accessToken: "secondary-token", status: "ACTIVE" });
    mocks.canSend.mockResolvedValue({ allowed: true });
  });

  it("sends text from the bound number and records the message in that conversation", async () => {
    const flowId = seedFlow([{ id: "reply", type: "MESSAGE", config: { text: "Reply", previewUrl: true } }]);
    const run = seedRun(flowId, { contactId: "contact-1", conversationId: "conversation-1" });

    await executeFlowRun(run.id);

    expect(mocks.sendText).toHaveBeenCalledWith(expect.objectContaining({ phoneNumberId: "secondary-phone", accessToken: "secondary-token", previewUrl: true }));
    expect(mocks.logMessage).toHaveBeenCalledWith({ data: expect.objectContaining({ conversationId: "conversation-1", metaMessageId: "wamid.text" }) });
    expect(JSON.parse(run.trail).at(-1).result).toMatchObject({ sent: true });
  });

  it("preserves a normal message's existing send-error continuation", async () => {
    mocks.sendText.mockRejectedValue(new ApiError(ErrorCodes.BAD_REQUEST, 502, "Provider rejected the message"));
    const flowId = seedFlow([{ id: "reply", type: "MESSAGE", config: { text: "Reply" }, next: "end" }, { id: "end", type: "END" }]);
    const run = seedRun(flowId, { contactId: "contact-1", conversationId: "conversation-1" });

    await executeFlowRun(run.id);

    expect(run.status).toBe("COMPLETED");
    expect(JSON.parse(run.trail).map((entry: { nodeId: string }) => entry.nodeId)).toEqual(["reply", "end"]);
    expect(mocks.sendText).toHaveBeenCalledTimes(1);
    expect(mocks.logMessage).not.toHaveBeenCalled();
  });

  it("does not send when a bound number is absent from the run's account", async () => {
    mocks.scheduledChat.mockResolvedValue({ wabaNumberId: "other-account-number" });
    mocks.findNumber.mockResolvedValue(null);
    const flowId = seedFlow([{ id: "reply", type: "MESSAGE", config: { text: "Reply" } }]);
    const run = seedRun(flowId, { contactId: "contact-1", conversationId: "conversation-1" });

    await executeFlowRun(run.id);

    expect(mocks.findNumber).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "other-account-number", tenantId: "t1" } }));
    expect(mocks.sendText).not.toHaveBeenCalled();
    expect(mocks.logMessage).not.toHaveBeenCalled();
    expect(JSON.parse(run.trail).at(-1).result).toEqual({ skipped: "WhatsApp number unavailable" });
  });

  it("keeps a primary-account template from sending on a secondary-number thread", async () => {
    const flowId = seedFlow([{ id: "reply", type: "SEND_TEMPLATE", config: { templateName: "welcome" } }]);
    const run = seedRun(flowId, { contactId: "contact-1", conversationId: "conversation-1" });

    await executeFlowRun(run.id);

    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(JSON.parse(run.trail).at(-1).result).toEqual({ skipped: "This step requires the primary WhatsApp number" });
  });

  it.each(["LOCATION", "GIF"])("rejects a %s header before the body-only template send", async (headerType) => {
    mocks.getTemplate.mockResolvedValue({ headerType });
    mocks.scheduledChat.mockResolvedValue({ contactId: "contact-1" });
    const flowId = seedFlow([{ id: "reply", type: "SEND_TEMPLATE", config: { templateName: "welcome", languageCode: "en_US" } }]);
    const run = seedRun(flowId, { contactId: "contact-1" });

    await executeFlowRun(run.id);

    expect(mocks.getTemplate).toHaveBeenCalledWith({
      where: { tenantId: "t1", name: "welcome", language: "en_US" }, select: { id: true, bodyText: true, headerType: true },
    });
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(JSON.parse(run.trail).at(-1).result).toEqual({ error: expect.stringMatching(/require/i) });
  });

  const importedTemplate = {
    templateName: "shopify_fulfillment_update_collision", languageCode: "en_US",
    commerceStarterTemplateName: "shopify_fulfillment_update_collision", commerceStarterTemplateLanguage: "en_US",
    commerceStarterTemplateId: "starter-template-1",
  };

  it("requires consent before an imported commerce template can be sent", async () => {
    const flowId = seedFlow([{ id: "reply", type: "SEND_TEMPLATE", config: importedTemplate }]);
    const run = seedRun(flowId, { contactId: "contact-1" });

    await executeFlowRun(run.id);

    expect(mocks.getTemplate).not.toHaveBeenCalled();
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(JSON.parse(run.trail).at(-1).result).toEqual({ skipped: "No recorded WhatsApp opt-in for this commerce starter" });
  });

  it("never falls back to a name collision when the exact imported draft lacks approval", async () => {
    mocks.getContact.mockResolvedValue({ id: "contact-1", phoneNumber: "+911234567890", optedOut: false, optedInAt: new Date() });
    mocks.getTemplate.mockResolvedValue(null);
    const flowId = seedFlow([{ id: "reply", type: "SEND_TEMPLATE", config: importedTemplate }]);
    const run = seedRun(flowId, { contactId: "contact-1" });

    await executeFlowRun(run.id);

    expect(mocks.getTemplate.mock.calls).toEqual([[{
      where: { tenantId: "t1", status: "APPROVED", id: "starter-template-1" },
      select: { id: true, bodyText: true, name: true, language: true, headerType: true },
    }]]);
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
  });

  it("uses the current name of the approved imported artifact", async () => {
    mocks.getContact.mockResolvedValue({ id: "contact-1", phoneNumber: "+911234567890", optedOut: false, optedInAt: new Date() });
    mocks.getTemplate.mockResolvedValue({ name: "shopify_fulfillment_update_saved", language: "en_US", headerType: "NONE" });
    mocks.sendTemplate.mockResolvedValue("wamid.fixture");
    const flowId = seedFlow([{ id: "reply", type: "SEND_TEMPLATE", config: importedTemplate }]);
    const run = seedRun(flowId, { contactId: "contact-1" });

    await executeFlowRun(run.id);

    expect(mocks.sendTemplate).toHaveBeenCalledWith(expect.objectContaining({
      templateName: "shopify_fulfillment_update_saved", languageCode: "en_US",
    }));
  });

  it("stops an expired text step and does not run the next node", async () => {
    mocks.scheduledChat.mockResolvedValue({ lastInboundAt: new Date(Date.now() - 25 * 3_600_000) });
    const flowId = seedFlow([
      { id: "reply", type: "MESSAGE", config: { text: "Reply" }, next: "end" },
      { id: "end", type: "END" },
    ]);
    const run = seedRun(flowId, { contactId: "contact-1", conversationId: "conversation-1" });
    await executeFlowRun(run.id);
    expect(mocks.sendText).not.toHaveBeenCalled();
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
    expect(JSON.parse(run.trail)).toEqual([expect.objectContaining({ nodeId: "reply", result: { skipped: "WhatsApp reply window closed" } })]);
  });

  it("sends images on the selected number only during an open window when Stop is selected", async () => {
    const chat = { wabaNumberId: "secondary", wabaNumber: { tenantId: "t1", phoneNumberId: "secondary-phone", status: "ACTIVE" } };
    mocks.scheduledChat.mockResolvedValue(chat);
    const flowId = seedFlow([{ id: "image", type: "IMAGE", config: { mediaUrl: "https://example.com/photo.png", caption: "Your photo", fallbackTemplateId: null } }]);
    const first = seedRun(flowId, { contactId: "contact-1", conversationId: "conversation-1" });
    await executeFlowRun(first.id);
    expect(mocks.sendMedia).not.toHaveBeenCalled();
    mocks.scheduledChat.mockResolvedValue({ ...chat, lastInboundAt: new Date() });
    const second = seedRun(flowId, { contactId: "contact-1", conversationId: "conversation-1" });
    await executeFlowRun(second.id);
    expect(mocks.sendMedia).toHaveBeenCalledWith(expect.objectContaining({ phoneNumberId: "secondary-phone", mediaType: "image", caption: "Your photo" }));
  });

  it("verifies the primary WABA and sends the scoped fallback without a platform template fee", async () => {
    const verify = vi.fn().mockResolvedValue(undefined);
    mocks.getContact.mockResolvedValue({ id: "contact-1", phoneNumber: "+911234567890", optedOut: false, optedInAt: new Date() });
    mocks.scheduledChat.mockResolvedValue({ lastInboundAt: new Date(Date.now() - 25 * 3_600_000) });
    mocks.getTenant.mockResolvedValue({ wabaId: "waba-1", wabaPhoneNumber: "primary-phone", wabaAccessToken: "primary-token", metaBusinessId: "meta-direct:v1:123" });
    mocks.prepareTemplate.mockResolvedValue({ template: { name: "follow_up", language: "en_US" }, content: "Hi Asha", bodyParams: ["Asha"], verify });
    const flowId = seedFlow([{ id: "reply", type: "MESSAGE", config: { text: "Reply", fallbackTemplateId: "template-1", fallbackBodyParams: ["{{name}}"] } }]);
    const run = seedRun(flowId, { contactId: "contact-1", conversationId: "conversation-1", context: JSON.stringify({ name: "Asha" }) });
    await executeFlowRun(run.id);
    expect(mocks.prepareTemplate).toHaveBeenCalledWith({ tenantId: "t1", templateId: "template-1", bodyParams: ["Asha"] });
    expect(verify).toHaveBeenCalledWith("waba-1", "primary-token");
    expect(mocks.sendTemplate).toHaveBeenCalledWith({ tenantId: "t1", phoneNumberId: "primary-phone", accessToken: "primary-token", to: "911234567890", metaBillingDirect: true, templateName: "follow_up", languageCode: "en_US", bodyParams: ["Asha"] });
    expect(mocks.sendText).not.toHaveBeenCalled();
    expect(mocks.logMessage).toHaveBeenCalledWith({ data: expect.objectContaining({ templateId: "template-1", content: "Hi Asha" }) });
  });
});

describe("executeFlowRun — DELAY suspend + resume", () => {
  const nodes = [
    { id: "start", type: "START", isEntry: true, next: "wait" },
    { id: "wait", type: "DELAY", config: { seconds: 120 }, next: "end" },
    { id: "end", type: "END" },
  ];

  it("suspends the run as WAITING with resumeAt in the future", async () => {
    const flowId = seedFlow(nodes);
    const run = seedRun(flowId);
    const before = Date.now();

    await executeFlowRun(run.id);

    expect(run.status).toBe("WAITING");
    // The run parks pointing at the node AFTER the delay.
    expect(run.currentNodeId).toBe("end");
    expect(run.resumeAt).toBeInstanceOf(Date);
    const resumeMs = (run.resumeAt as Date).getTime();
    expect(resumeMs).toBeGreaterThanOrEqual(before + 119_000);
    expect(resumeMs).toBeLessThanOrEqual(Date.now() + 121_000);
  });

  it("resumes from currentNodeId and completes", async () => {
    const flowId = seedFlow(nodes);
    const run = seedRun(flowId);
    await executeFlowRun(run.id); // parks at WAITING

    // Simulate the scan worker's claim: WAITING → RUNNING, then re-enter.
    run.status = "RUNNING";
    await executeFlowRun(run.id);

    expect(run.status).toBe("COMPLETED");
    const trail = JSON.parse(run.trail) as Array<{ nodeId: string }>;
    // Trail keeps both segments: start, wait, then the resumed end node.
    expect(trail.map((t) => t.nodeId)).toEqual(["start", "wait", "end"]);
  });

  it("completes after a terminal delay without re-entering the flow", async () => {
    const run = seedRun(seedFlow([
      { id: "start", type: "START", next: "wait" },
      { id: "wait", type: "DELAY", config: { seconds: 120 } },
    ]));
    await executeFlowRun(run.id);
    expect(run).toMatchObject({ status: "WAITING", currentNodeId: null });
    const trail = run.trail;

    run.status = "RUNNING";
    run.resumeAt = new Date(0);
    await executeFlowRun(run.id, true);

    expect(run).toMatchObject({ status: "COMPLETED", currentNodeId: null, resumeAt: null, trail });
  });

  it("does not re-execute a run that already finished", async () => {
    const flowId = seedFlow(nodes);
    const run = seedRun(flowId, { status: "COMPLETED", trail: '["sentinel"]' });

    await executeFlowRun(run.id);

    expect(run.trail).toBe('["sentinel"]'); // untouched
  });
});

describe("executeFlowRun — WEBHOOK node", () => {
  const nodes = [
    { id: "start", type: "START", isEntry: true, next: "hook" },
    {
      id: "hook",
      type: "WEBHOOK",
      config: { url: "https://example.com/hook", responseVar: "hookReply" },
      next: "end",
    },
    { id: "end", type: "END" },
  ];

  it("captures the JSON response into vars and completes", async () => {
    mocks.requestFlowUrl.mockResolvedValue({
      status: 200,
      contentType: "application/json",
      body: '{"ok":true,"price":42}',
    });
    const flowId = seedFlow(nodes);
    const run = seedRun(flowId);

    await executeFlowRun(run.id);

    expect(run.status).toBe("COMPLETED");
    const vars = JSON.parse(run.context) as Record<string, unknown>;
    expect(vars.hookReply).toEqual({ ok: true, price: 42 });
    expect(vars.webhookStatus).toBe(200);
    expect(mocks.requestFlowUrl).toHaveBeenCalledWith(
      "https://example.com/hook",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("sends the chosen headers and keeps the body valid JSON whatever the customer typed", async () => {
    mocks.requestFlowUrl.mockResolvedValue({ status: 200, contentType: "application/vnd.api+json", body: '{"ok":true}' });
    const run = seedRun(seedFlow([
      { id: "start", type: "START", isEntry: true, next: "hook" },
      { id: "hook", type: "WEBHOOK", next: "end", config: {
        url: "https://example.com/hook?name={{triggerText}}", responseVar: "hookReply",
        headers: { Authorization: "Bearer abc" }, body: '{"said":"{{triggerText}}"}',
      } },
      { id: "end", type: "END" },
    ]), { context: JSON.stringify({ triggerText: 'A&B "x"\n2' }) });

    await executeFlowRun(run.id);

    const [url, request] = mocks.requestFlowUrl.mock.calls.at(-1)!;
    expect(url).toBe("https://example.com/hook?name=A%26B%20%22x%22%0A2");
    expect(request.headers).toMatchObject({ Authorization: "Bearer abc", "Content-Type": "application/json" });
    expect(JSON.parse(request.body)).toEqual({ said: 'A&B "x"\n2' });
    expect(JSON.parse(run.context).hookReply).toEqual({ ok: true });
  });

  it("records the error and continues when the webhook call fails", async () => {
    mocks.requestFlowUrl.mockRejectedValue(new Error("connect ECONNREFUSED"));
    const flowId = seedFlow(nodes);
    const run = seedRun(flowId);

    await executeFlowRun(run.id);

    // Webhook failures are non-fatal by design — the flow proceeds.
    expect(run.status).toBe("COMPLETED");
    const vars = JSON.parse(run.context) as Record<string, unknown>;
    expect(String(vars.webhookError)).toContain("ECONNREFUSED");
  });
});

describe("executeFlowRun — API-controlled message", () => {
  const nodes = [
    { id: "message", type: "API_CONTROLLED_MESSAGE", config: { url: "https://example.com/api", responsePath: "data.text" }, next: "end" },
    { id: "end", type: "END" },
  ];

  it("extracts the configured JSON value after a safe response", async () => {
    const run = seedRun(seedFlow(nodes), { contactId: "contact-1", conversationId: "conversation-1" });
    mocks.requestFlowUrl.mockResolvedValue({ status: 200, contentType: "application/json", body: '{"data":{"text":"API reply"}}' });
    mocks.getContact.mockResolvedValue({ id: "contact-1", phoneNumber: "+911234567890", optedOut: false });
    mocks.getTenant.mockResolvedValue({ wabaPhoneNumber: "primary-phone", wabaAccessToken: "primary-token" });
    mocks.canSend.mockResolvedValue({ allowed: true });

    await executeFlowRun(run.id);

    expect(mocks.sendText).toHaveBeenCalledWith(expect.objectContaining({ body: "API reply" }));
    expect(JSON.parse(run.context)).toMatchObject({ apiMessage: "API reply" });
  });

  it("never sends an error page to the customer", async () => {
    const run = seedRun(seedFlow(nodes), { contactId: "contact-1", conversationId: "conversation-1" });
    mocks.requestFlowUrl.mockResolvedValue({ status: 500, contentType: "text/html", body: "<h1>Server error</h1>" });

    await executeFlowRun(run.id);

    expect(run.status).toBe("COMPLETED");
    expect(mocks.sendText).not.toHaveBeenCalled();
  });

  it("continues after a blocked redirect without sending a WhatsApp message", async () => {
    const run = seedRun(seedFlow(nodes));
    mocks.requestFlowUrl.mockRejectedValue(new Error("Redirects are not allowed for flow requests (HTTP 307)."));

    await executeFlowRun(run.id);

    expect(run.status).toBe("COMPLETED");
    expect(JSON.parse(run.trail)[0].result.error).toMatch(/redirects are not allowed/i);
    expect(mocks.sendText).not.toHaveBeenCalled();
  });
});

describe("executeFlowRun — safety rails", () => {
  it("fails a run that loops past the node guard", async () => {
    const flowId = seedFlow([
      { id: "start", type: "START", isEntry: true, next: "start" }, // self-loop
    ]);
    const run = seedRun(flowId);

    await executeFlowRun(run.id);

    expect(run.status).toBe("FAILED");
    expect(String(run.error)).toContain("guard");
  });

  it("enforces the same node limit across repeated delays", async () => {
    const run = seedRun(seedFlow([
      { id: "start", type: "START", next: "wait" },
      { id: "wait", type: "DELAY", next: "start", config: { seconds: 1 } },
    ]));
    await executeFlowRun(run.id);

    for (let segment = 1; segment <= 25; segment += 1) {
      expect(run.status).toBe("WAITING");
      run.status = "RUNNING";
      run.resumeAt = new Date(0);
      await executeFlowRun(run.id, true);
    }

    expect(run).toMatchObject({ status: "FAILED", resumeAt: null });
    expect(run.error).toContain("50-node guard");
    expect(JSON.parse(run.trail)).toHaveLength(50);
  });

  it("fails a run pointing at a missing node", async () => {
    const flowId = seedFlow([
      { id: "start", type: "START", isEntry: true, next: "ghost" },
    ]);
    const run = seedRun(flowId);

    await executeFlowRun(run.id);

    expect(run.status).toBe("FAILED");
    expect(String(run.error)).toContain("ghost");
  });
});

describe("loop limits (ADR-085)", () => {
  const loop = [
    { id: "start", type: "START", next: "set" },
    { id: "set", type: "SET_VARIABLE", config: { name: "x", value: "1" }, next: "back" },
    { id: "back", type: "GO_TO_STEP", config: { targetNodeId: "set" } },
  ];
  const seedWithLimits = (runLimits: unknown) => {
    const id = seedFlow(loop);
    (mocks.flows.get(id) as Record<string, unknown>).runLimits = runLimits;
    return id;
  };

  it("keeps the older behaviour for chatbots without limits (50 steps)", async () => {
    const run = seedRun(seedFlow(loop));
    await executeFlowRun(run.id);
    expect(run.status).toBe("FAILED");
    expect(run.error).toMatch(/50-node guard/);
  });

  it("stops a step that repeats without a customer reply", async () => {
    const run = seedRun(seedWithLimits({ maxSteps: 50, maxStepVisits: 3, maxJumps: 5 }));
    await executeFlowRun(run.id);
    expect(run.status).toBe("FAILED");
    expect(run.error).toMatch(/ran 3 times without a customer reply/);
    const trail = JSON.parse(run.trail) as Array<{ nodeId: string; error?: string }>;
    expect(trail.filter((t) => t.nodeId === "set" && !t.error)).toHaveLength(3);
  });

  it("uses a lower steps-per-run limit", async () => {
    const run = seedRun(seedWithLimits({ maxSteps: 7, maxStepVisits: null, maxJumps: 5 }));
    await executeFlowRun(run.id);
    expect(run.error).toMatch(/7-node guard/);
  });
});

const isWait = (t?: string) => t === "WAIT_FOR_REPLY" || t === "ASK_QUESTION";
describe("loop limit helpers", () => {
  it("reads stored limits and keeps the older behaviour when missing", () => {
    expect(readRunLimits(null)).toEqual({ maxSteps: 50, maxStepVisits: null, maxJumps: 5 });
    expect(readRunLimits({ maxSteps: 500, maxStepVisits: 3, maxJumps: 9 })).toEqual({ maxSteps: 50, maxStepVisits: 3, maxJumps: 5 });
    expect(readRunLimits({ maxSteps: "x", maxJumps: 0 })).toEqual({ maxSteps: 50, maxStepVisits: null, maxJumps: 0 });
  });
  it("counts visits only since the customer's last reply", () => {
    const trail = [
      { nodeId: "menu", type: "MESSAGE" },
      { nodeId: "menu", type: "MESSAGE" },
      { nodeId: "wait", type: "WAIT_FOR_REPLY", result: { outcome: "replied" } },
      { nodeId: "menu", type: "MESSAGE" },
    ];
    expect(visitsSinceLastReply(trail, "menu", isWait)).toBe(1);
    expect(isReplyRecord({ type: "BUTTONS", result: { reply: "yes" } }, isWait)).toBe(true);
    expect(isReplyRecord({ type: "WAIT_FOR_REPLY" }, isWait)).toBe(false);
  });
});

