import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserRole } from "@nexaflow/shared";

const m = vi.hoisted(() => ({
  tasks: vi.fn(), calls: vi.fn(), leads: vi.fn(), chats: vi.fn(), booked: vi.fn(), count: vi.fn(), campaigns: vi.fn(), llm: vi.fn(), configured: vi.fn(), features: vi.fn(),
}));
vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: {
    followUpTask: { findMany: m.tasks, count: m.count }, whatsAppCallSession: { findMany: m.calls }, lead: { findMany: m.leads, count: m.count },
    conversation: { findMany: m.chats, count: m.count }, appointment: { findMany: m.booked, count: m.count }, campaign: { findMany: m.campaigns },
  },
}));
vi.mock("./ai.service", () => ({ hasConfiguredAiClient: m.configured, runTenantLlmJson: m.llm }));
vi.mock("./features.service", () => ({ getUserFeatures: m.features }));

import { askAssistant, guessIntent, type AssistantActor } from "./workspaceAssistant.service";

const admin: AssistantActor = { tenantId: "t1", userId: "u1", userRole: UserRole.BUSINESS_ADMIN, access: null };
const now = new Date("2026-12-24T06:00:00Z");
const contact = (id: string) => ({ id, name: id, phoneNumber: "+919800000001" });

beforeEach(() => {
  vi.clearAllMocks();
  for (const read of [m.tasks, m.calls, m.leads, m.chats, m.booked, m.campaigns]) read.mockResolvedValue([]);
  m.count.mockResolvedValue(0);
  m.configured.mockReturnValue(false);
  m.features.mockResolvedValue({ crm: true, appointments: true, campaigns: true, aiStudio: true });
});

describe("workspace assistant", () => {
  it.each([
    ["आज मुझे किसको कॉल करना है", "call_list"], ["aaj kisko call karna hai", "call_list"], ["Whom should I call today?", "call_list"],
    ["किसका जवाब बाकी है?", "waiting_chats"], ["आज की बुकिंग", "appointments"], ["how did my last broadcast do", "campaign_results"],
    ["दिवाली offer की image बनाओ", "make_image"], ["write a message for new customers", "draft"], ["आज का हाल बताओ", "today_summary"], ["zzz", null],
  ])("understands %s", (message, intent) => expect(guessIntent(message)).toBe(intent));

  it("groups people by urgency and lists each person once", async () => {
    m.tasks.mockResolvedValue([
      { title: "Send quote", dueAt: new Date("2026-12-22T06:00:00Z"), contact: contact("asha") },
      { title: "Confirm order", dueAt: new Date("2026-12-24T09:00:00Z"), contact: contact("ravi") },
    ]);
    m.leads.mockResolvedValue([{ title: "Bulk order", followUpDueAt: null, contact: contact("asha") }, { title: "New lead", followUpDueAt: null, contact: contact("meera") }]);
    const answer = await askAssistant(admin, "आज किसको call करना है", "hi", "Asia/Kolkata", now);
    expect(answer.groups.map((group) => group.items.map((item) => item.name))).toEqual([["asha"], ["ravi"], ["meera"]]);
    expect(answer.reply).toContain("3 लोगों");
    expect(JSON.stringify(answer)).not.toContain("contactId");
    // The Indian day starts at 18:30 UTC the evening before.
    expect(m.tasks.mock.calls[0][0].where.dueAt.lt.toISOString()).toBe("2026-12-24T18:30:00.000Z");
    expect(m.llm).not.toHaveBeenCalled();
  });

  it("limits an agent to their own work and hides broadcasts", async () => {
    const agent = { ...admin, userRole: UserRole.AGENT };
    await askAssistant(agent, "whom to call", "en", "UTC", now);
    for (const read of [m.tasks, m.leads]) expect(read.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", assigneeId: "u1" });
    expect(m.booked.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", assignedAgentId: "u1" });
    expect(m.chats.mock.calls[0][0].where.AND).toContainEqual({ agentId: "u1" });
    const broadcasts = await askAssistant(agent, "how did the broadcast do", "en", "UTC", now);
    expect(broadcasts.groups).toEqual([]);
    expect(m.campaigns).not.toHaveBeenCalled();
  });

  it("asks the model only when the wording is unclear, and refuses an unknown answer", async () => {
    m.configured.mockReturnValue(true);
    m.llm.mockResolvedValueOnce({ intent: "delete_everything" }).mockRejectedValueOnce(new Error("no credit"));
    expect((await askAssistant(admin, "zzz qqq", "en", "UTC", now)).intent).toBe("help");
    expect((await askAssistant(admin, "zzz qqq", "en", "UTC", now)).intent).toBe("help");
    expect(m.llm.mock.calls[0][0].prompt).toBe("<request>zzz qqq</request>");
  });
});
