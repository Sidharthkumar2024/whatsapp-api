import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ find: vi.fn() }));
vi.mock("@nexaflow/db", async original => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: { tenant: { findMany: m.find } } }));
import { listPlatformTicketWorkspaces } from "./supportTicket.service";
beforeEach(() => vi.resetAllMocks());
it("returns only safe ticket-owning workspace choices with a bounded search", async () => {
  m.find.mockResolvedValue([{ id: "tenant-a", name: "Studio" }]);
  expect(await listPlatformTicketWorkspaces("Studio")).toEqual({ items: [{ id: "tenant-a", name: "Studio" }], hasMore: false });
  expect(m.find).toHaveBeenCalledWith({ where: { supportTickets: { some: {} }, name: { contains: "Studio", mode: "insensitive" } }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 101 });
});
it("caps returned options and reports that the name search must narrow further", async () => {
  m.find.mockResolvedValue(Array.from({ length: 101 }, (_, index) => ({ id: String(index), name: "Workspace " + index })));
  const result = await listPlatformTicketWorkspaces(); expect(result.items).toHaveLength(100); expect(result.hasMore).toBe(true);
});
