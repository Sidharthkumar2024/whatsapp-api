import { beforeEach, describe, expect, it, vi } from "vitest";
const findMany = vi.hoisted(() => vi.fn());
vi.mock("@nexaflow/db", () => ({ prisma: { whatsAppTemplate: { findMany } } }));
vi.mock("../platformSettings.service", () => ({ getApiUrl: async () => "https://api.example.test" }));
import { withTemplateMedia } from "./templateMediaParts";

const row = (data: object) => findMany.mockResolvedValue([{ language: "en", headerType: null, headerMediaUrl: null, carousel: null, ...data }]);
beforeEach(() => findMany.mockReset());

describe("withTemplateMedia", () => {
  it("adds the saved picture ahead of the other parts", async () => {
    row({ headerType: "IMAGE", headerMediaUrl: "/api/v1/media/file/t1/a.png" });
    expect(await withTemplateMedia("t1", "offer", "en", [{ type: "button" }])).toEqual([
      { type: "header", parameters: [{ type: "image", image: { link: "https://api.example.test/api/v1/media/file/t1/a.png" } }] },
      { type: "button" },
    ]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: "t1" }) }));
  });
  it("keeps a header the sender already chose, and leaves text templates alone", async () => {
    const own = [{ type: "header", parameters: [] }];
    expect(await withTemplateMedia("t1", "offer", "en", own)).toBe(own);
    expect(findMany).not.toHaveBeenCalled();
    row({ headerType: "TEXT" });
    expect(await withTemplateMedia("t1", "offer", "en")).toEqual([]);
  });
  it("sends each carousel card's picture", async () => {
    row({ carousel: [{ headerType: "IMAGE", headerMediaUrl: "https://cdn.example.test/1.png" }] });
    expect(await withTemplateMedia("t1", "offer", "en")).toEqual([{ type: "carousel", cards: [{ card_index: 0, components: [
      { type: "header", parameters: [{ type: "image", image: { link: "https://cdn.example.test/1.png" } }] }] }] }]);
  });
  it("explains a missing file instead of letting Meta refuse the send", async () => {
    row({ headerType: "IMAGE", headerMediaUrl: "4:opaque-handle" });
    await expect(withTemplateMedia("t1", "offer", "en")).rejects.toThrow(/no usable image file/);
  });
});
