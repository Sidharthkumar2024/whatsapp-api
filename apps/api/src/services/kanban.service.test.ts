import { describe, expect, it, vi } from "vitest";

vi.mock("@nexaflow/db", () => ({ prisma: {} }));

import { buildLabelBoard, UNLABELED_COLUMN } from "./kanban.service";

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
});
