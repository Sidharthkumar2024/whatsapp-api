import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ labels: vi.fn(), read: vi.fn(), getOne: vi.fn(), update: vi.fn() }));
vi.mock("@nexaflow/db", async (original) => {
  const tx = { label: { findMany: m.labels }, conversation: { findMany: m.read, findFirst: m.getOne, updateMany: m.update } };
  return { ...await original<typeof import("@nexaflow/db")>(), prisma: { ...tx, $transaction: (work: (client: typeof tx) => unknown) => work(tx) } };
});

import { buildLabelBoard, getBoard, moveBoardConversation, UNLABELED_COLUMN } from "./kanban.service";
import { conversationAssignmentScope } from "./conversationAccess";

const labels = [
  { name: "New", color: "#00f" },
  { name: "Urgent", color: "#f00" },
];

function convo(over: Record<string, unknown> = {}) {
  return {
    id: "c1",
    labels: [] as string[],
    lastMessageAt: new Date("2026-06-27T10:00:00.000Z"),
    contact: { name: "Asha", phoneNumber: "919" },
    agent: { name: "Ravi" },
    ...over,
  };
}

describe("buildLabelBoard", () => {
  it("creates a leading Unlabeled column plus one column per label", () => {
    const board = buildLabelBoard(labels, []);
    expect(board.map((c) => c.id)).toEqual([UNLABELED_COLUMN, "New", "Urgent"]);
  });

  it("places a conversation in each column whose label it carries", () => {
    const board = buildLabelBoard(labels, [convo({ id: "a", labels: ["Urgent"] })]);
    const urgent = board.find((c) => c.id === "Urgent")!;
    expect(urgent.conversations.map((x) => x.id)).toEqual(["a"]);
    expect(board.find((c) => c.id === UNLABELED_COLUMN)!.conversations).toHaveLength(0);
  });

  it("routes unknown / no labels to Unlabeled", () => {
    const board = buildLabelBoard(labels, [
      convo({ id: "a", labels: [] }),
      convo({ id: "b", labels: ["Ghost"] }),
    ]);
    expect(board.find((c) => c.id === UNLABELED_COLUMN)!.conversations.map((x) => x.id)).toEqual([
      "a",
      "b",
    ]);
  });

  it("builds card fields with a name fallback and ISO timestamp", () => {
    const board = buildLabelBoard(labels, [
      convo({ id: "a", labels: ["New"], contact: { name: null, phoneNumber: "919" } }),
    ]);
    const card = board.find((c) => c.id === "New")!.conversations[0];
    expect(card.contactName).toBe("919");
    expect(card.agentName).toBe("Ravi");
    expect(card.lastMessageAt).toBe("2026-06-27T10:00:00.000Z");
  });

  it("shows a multi-label conversation in multiple columns", () => {
    const board = buildLabelBoard(labels, [convo({ id: "a", labels: ["New", "Urgent"] })]);
    expect(board.find((c) => c.id === "New")!.conversations).toHaveLength(1);
    expect(board.find((c) => c.id === "Urgent")!.conversations).toHaveLength(1);
  });

  it("keeps sublabel IDs, excludes duplicate cards and masks phone fallback for restricted roles", () => {
    const board = buildLabelBoard([
      { id: "billing", name: "Billing", color: "#00f" },
      { id: "refunds", parentId: "billing", name: "Payment refunds", color: "#f00" },
    ], [convo({ labels: ["Payment refunds", "Payment refunds"], contact: { name: null, phoneNumber: "+919876543210" } })], true);
    expect(board[1].conversations).toEqual([]);
    expect(board[2]).toMatchObject({
      labelId: "refunds", parentId: "billing", conversations: [{ contactName: "+••••••••3210", id: "c1" }],
    });
    expect(board[2].conversations).toHaveLength(1);
  });
});

describe("board conversation permissions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    m.labels.mockResolvedValue([
      { id: "from", name: "Support requests" }, { id: "to", name: "Payment refunds" },
    ]);
    m.read.mockResolvedValue([]);
    m.getOne.mockResolvedValue({ labels: ["Support requests", "Legacy"] });
    m.update.mockResolvedValue({ count: 1 });
  });

  it("reads only active conversations matching assignment and number scope", async () => {
    const scope = conversationAssignmentScope("TEAM_LEAD", "member", { chatScope: "team", teamId: "support", numberIds: ["number"] });
    await getBoard("tenant", scope, true);
    expect(m.read).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "tenant", isActive: true, AND: [
        { OR: [{ agentId: "member" }, { teamId: "support" }] },
        { channel: { not: "TELEGRAM" }, OR: [{ wabaNumberId: { in: ["number"] } }, { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: { in: ["number"] }, isPrimary: true } } } }] },
      ] },
    }));
  });

  it("atomically moves only the chosen label and retains legacy tags", async () => {
    const input = { tenantId: "tenant", id: "chat", scope: { agentId: "owner" }, fromLabelId: "from", toLabelId: "to" };
    await expect(moveBoardConversation(input)).resolves.toEqual({ labels: ["Legacy", "Payment refunds"] });
    expect(m.labels).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant", id: { in: ["from", "to"] } } }));
    expect(m.update).toHaveBeenCalledWith({
      where: { agentId: "owner", id: "chat", tenantId: "tenant", isActive: true }, data: { labels: ["Legacy", "Payment refunds"] },
    });
    m.getOne.mockResolvedValue({ labels: ["Legacy", "Payment refunds"] });
    await expect(moveBoardConversation(input)).resolves.toEqual({ labels: ["Legacy", "Payment refunds"] });
    expect(m.update).toHaveBeenCalledTimes(1);
  });

  it("rejects a missing conversation or any label outside the tenant without updating", async () => {
    const input = { tenantId: "tenant", id: "chat", scope: { agentId: "owner" }, fromLabelId: null, toLabelId: "foreign" };
    m.getOne.mockResolvedValueOnce(null);
    await expect(moveBoardConversation(input)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.labels).not.toHaveBeenCalled();
    m.labels.mockResolvedValueOnce([]);
    await expect(moveBoardConversation(input)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.update).not.toHaveBeenCalled();
  });
});
