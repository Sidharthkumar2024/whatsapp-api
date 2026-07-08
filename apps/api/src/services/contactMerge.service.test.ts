import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  updateMany: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      contact: {
        findFirst: mocks.findFirst,
        findMany: mocks.findMany,
        updateMany: mocks.updateMany,
        update: mocks.update,
      },
    },
  };
});

import {
  mergeContacts,
  unmergeContact,
  getIdentityGroup,
  resolvePrimaryId,
} from "./contactMerge.service";

beforeEach(() => {
  Object.values(mocks).forEach((m) => (m as ReturnType<typeof vi.fn>).mockReset());
});

describe("resolvePrimaryId", () => {
  it("follows the mergedIntoId chain to the root", async () => {
    // c -> b -> a (root)
    mocks.findFirst
      .mockResolvedValueOnce({ id: "c", mergedIntoId: "b" })
      .mockResolvedValueOnce({ id: "b", mergedIntoId: "a" })
      .mockResolvedValueOnce({ id: "a", mergedIntoId: null });
    expect(await resolvePrimaryId("t1", "c")).toBe("a");
  });
});

describe("mergeContacts", () => {
  it("rejects merging a contact into itself", async () => {
    await expect(mergeContacts("t1", "a", "a")).rejects.toThrow(/into itself/);
  });

  it("re-points the alias (and its aliases) onto the primary root", async () => {
    // ownedOrThrow(alias) then resolvePrimaryId(primary) -> root "a"
    mocks.findFirst
      .mockResolvedValueOnce({ id: "x", mergedIntoId: null }) // ownedOrThrow(alias x)
      .mockResolvedValueOnce({ id: "a", mergedIntoId: null }); // resolvePrimaryId(a)
    mocks.updateMany.mockResolvedValue({ count: 2 });
    const r = await mergeContacts("t1", "a", "x");
    expect(r).toEqual({ primaryId: "a", movedAliases: 2 });
    const arg = mocks.updateMany.mock.calls[0][0];
    expect(arg.data).toEqual({ mergedIntoId: "a" });
    expect(arg.where.OR).toEqual([{ id: "x" }, { mergedIntoId: "x" }]);
  });

  it("refuses to merge a primary into its own alias", async () => {
    // alias = "a"; resolvePrimaryId("x") walks x -> a, so root === alias
    mocks.findFirst
      .mockResolvedValueOnce({ id: "a", mergedIntoId: null }) // ownedOrThrow(alias a)
      .mockResolvedValueOnce({ id: "x", mergedIntoId: "a" }) // resolvePrimaryId(x): x->a
      .mockResolvedValueOnce({ id: "a", mergedIntoId: null }); // a is root
    await expect(mergeContacts("t1", "x", "a")).rejects.toThrow(/its own alias/);
  });
});

describe("unmergeContact", () => {
  it("clears mergedIntoId when set", async () => {
    mocks.findFirst.mockResolvedValue({ id: "x", mergedIntoId: "a" });
    await unmergeContact("t1", "x");
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: "x" },
      data: { mergedIntoId: null },
    });
  });

  it("is a no-op when the contact isn't merged", async () => {
    mocks.findFirst.mockResolvedValue({ id: "x", mergedIntoId: null });
    await unmergeContact("t1", "x");
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("getIdentityGroup", () => {
  it("returns members flagged with the primary", async () => {
    mocks.findFirst.mockResolvedValueOnce({ id: "a", mergedIntoId: null }); // root
    mocks.findMany.mockResolvedValue([
      { id: "a", name: "Asha", phoneNumber: "+91", email: null, channel: "WHATSAPP" },
      { id: "x", name: "Asha IG", phoneNumber: "instagram:1", email: null, channel: "INSTAGRAM" },
    ]);
    const g = await getIdentityGroup("t1", "a");
    expect(g.find((m) => m.id === "a")?.isPrimary).toBe(true);
    expect(g.find((m) => m.id === "x")?.isPrimary).toBe(false);
    expect(g.map((m) => m.channel)).toEqual(["WHATSAPP", "INSTAGRAM"]);
  });
});
