import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTemplateStatusUpdate, syncTemplatesFromMeta } from "./whatsappTemplateSync.service";

const mocks = vi.hoisted(() => ({
  findTenant: vi.fn(),
  findTemplate: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  review: vi.fn(),
  fetch: vi.fn(),
  keepSample: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: mocks.findTenant },
    whatsAppTemplate: { findFirst: mocks.findTemplate, create: mocks.create, update: mocks.update, updateMany: mocks.updateMany },
  },
}));
vi.mock("./templateMedia.service", () => ({
  isMetaSampleLink: (v?: string | null) => (v ?? "").includes(".whatsapp.net/"),
  keepMetaSample: mocks.keepSample,
}));
vi.mock("./platformSettings.service", () => ({ getPlatformReviewRequestConfig: mocks.review }));
vi.mock("../lib/metaGraph", () => ({ META_GRAPH_BASE: "https://graph.facebook.com/v25.0" }));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: () => "local-token" }));

const template = (id: string, name: string) => ({
  id, name, language: "en", category: "UTILITY", status: "APPROVED", components: [{ type: "BODY", text: "Order ready" }],
});
const nextPage = { next: "https://other.example.test/next", cursors: { after: "page two+" } };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findTenant.mockResolvedValue({ wabaId: "waba-fixture", wabaAccessToken: "local-token" });
  mocks.findTemplate.mockResolvedValue(null);
  mocks.review.mockResolvedValue({ wabaId: null, templateIds: [] });
  mocks.updateMany.mockResolvedValue({ count: 1 });
  vi.stubGlobal("fetch", mocks.fetch);
});

afterEach(() => vi.unstubAllGlobals());

describe("Meta template pagination", () => {
  it("preserves the location header type when syncing an approved template", async () => {
    const base = template("location-template", "store_location");
    mocks.fetch.mockResolvedValueOnce(Response.json({ data: [{ ...base, components: [
      { type: "HEADER", format: "LOCATION" }, ...base.components,
    ] }] }));
    await syncTemplatesFromMeta("tenant-fixture");
    expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: "tenant-fixture", headerType: "LOCATION", headerMediaUrl: null, status: "APPROVED",
    }) });
  });

  it("preserves the native GIF format and sample when syncing from Meta", async () => {
    const base = template("gif-template", "weekend_launch");
    const headerMediaUrl = "https://media.example.test/launch.mp4";
    mocks.fetch.mockResolvedValueOnce(Response.json({ data: [{ ...base, category: "MARKETING", components: [
      { type: "HEADER", format: "GIF", example: { header_handle: [headerMediaUrl] } }, ...base.components,
    ] }] }));
    await syncTemplatesFromMeta("tenant-fixture");
    expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: "tenant-fixture", headerType: "GIF", headerMediaUrl, status: "APPROVED",
    }) });
  });

  it("fetches all pages without following a provider-supplied URL", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ data: [template("a", "first")], paging: nextPage }))
      .mockResolvedValueOnce(Response.json({ data: [template("b", "second")] }));

    await expect(syncTemplatesFromMeta("tenant-fixture")).resolves.toEqual({ synced: 2, created: 2, updated: 0 });
    const requests = mocks.fetch.mock.calls.map(([url]) => new URL(url));
    expect(requests.map(({ origin, pathname }) => `${origin}${pathname}`)).toEqual([
      "https://graph.facebook.com/v25.0/waba-fixture/message_templates",
      "https://graph.facebook.com/v25.0/waba-fixture/message_templates",
    ]);
    expect(requests.map((url) => url.searchParams.get("after"))).toEqual([null, "page two+"]);
    expect(mocks.fetch.mock.calls[1][1]).toMatchObject({ redirect: "error", headers: { Authorization: "Bearer local-token" } });
    expect(mocks.create.mock.calls.map(([args]) => args.data.name)).toEqual(["first", "second"]);
  });

  it("leaves local templates alone when a later page fails", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ data: [template("a", "first")], paging: nextPage }))
      .mockResolvedValueOnce(Response.json({ error: { message: "Unavailable" } }, { status: 503 }));
    await expect(syncTemplatesFromMeta("tenant-fixture")).rejects.toMatchObject({ statusCode: 502 });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("keeps a usable local media preview when Meta returns only an opaque sample handle", async () => {
    const sampleUrl = "https://media.example.test/api/v1/media/file/tenant-fixture/sample.png";
    const media = template("a", "image_template");
    mocks.findTemplate.mockResolvedValue({ id: "existing", headerType: "IMAGE", headerMediaUrl: sampleUrl });
    mocks.fetch.mockResolvedValueOnce(Response.json({ data: [{ ...media, components: [
      ...media.components, { type: "HEADER", format: "IMAGE", example: { header_handle: ["4:meta-file-handle"] } },
    ] }] }));
    await expect(syncTemplatesFromMeta("tenant-fixture")).resolves.toEqual({ synced: 1, created: 0, updated: 1 });
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ headerMediaUrl: sampleUrl }) }));
  });

  it("never swaps our saved file for Meta's expiring link", async () => {
    const own = "https://api.example.test/api/v1/media/file/tenant-fixture/sample.png";
    const link = "https://scontent.whatsapp.net/v/sample.png?oe=1";
    const media = template("a", "image_template");
    const page = () => Response.json({ data: [{ ...media, components: [...media.components, { type: "HEADER", format: "IMAGE", example: { header_handle: [link] } }] }] });
    mocks.fetch.mockResolvedValueOnce(page());
    mocks.findTemplate.mockResolvedValue({ id: "existing", headerType: "IMAGE", headerMediaUrl: own });
    await syncTemplatesFromMeta("tenant-fixture");
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ headerMediaUrl: own }) }));
    expect(mocks.keepSample).not.toHaveBeenCalled();

    mocks.fetch.mockResolvedValueOnce(page());
    mocks.findTemplate.mockResolvedValue({ id: "existing", headerType: "IMAGE", headerMediaUrl: link });
    mocks.keepSample.mockResolvedValue(own);
    await syncTemplatesFromMeta("tenant-fixture");
    expect(mocks.keepSample).toHaveBeenCalledWith("tenant-fixture", "IMAGE", link);
    expect(mocks.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ headerMediaUrl: own }) }));
  });

  it("rejects a repeated cursor rather than accepting an incomplete list", async () => {
    mocks.fetch.mockImplementation(async () => Response.json({ data: [template("a", "first")], paging: nextPage }));
    await expect(syncTemplatesFromMeta("tenant-fixture")).rejects.toMatchObject({ statusCode: 502 });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe("Meta's answer about a template", () => {
  const notice = (event: string, over = {}) => ({ event, message_template_id: 42, message_template_name: "sale", message_template_language: "en-US", reason: "NONE", ...over });

  it("asks Meta for the rejection reason and shows it in words", async () => {
    mocks.fetch.mockResolvedValueOnce(Response.json({ data: [{ ...template("1", "sale"), status: "REJECTED", rejected_reason: "INCORRECT_CATEGORY" }] }));
    await syncTemplatesFromMeta("tenant-fixture");
    expect(new URL(mocks.fetch.mock.calls[0][0]).searchParams.get("fields")).toContain("rejected_reason");
    expect(mocks.create).toHaveBeenCalledWith({ data: expect.objectContaining({ status: "REJECTED", approvalReason: "The content does not match the chosen category." }) });
  });

  it("applies approval, rejection with advice, and reinstatement to that account only", async () => {
    await applyTemplateStatusUpdate("waba-1", notice("APPROVED", { message_template_category: "MARKETING" }));
    expect(mocks.updateMany).toHaveBeenLastCalledWith({ where: { tenant: { wabaId: "waba-1" }, metaTemplateId: "42" }, data: { status: "APPROVED", approvalReason: null, category: "MARKETING" } });
    await applyTemplateStatusUpdate("waba-1", notice("REJECTED", { reason: "INVALID_FORMAT", rejection_info: { reason: "Variables touch.", recommendation: "Add text between them." } }));
    expect(mocks.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: { status: "REJECTED", approvalReason: "Variables touch. Add text between them." } }));
    await applyTemplateStatusUpdate("waba-1", notice("REINSTATED"));
    expect(mocks.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: { status: "APPROVED", approvalReason: null } }));
  });

  it("never turns a sent template back into a draft on an unknown notice", async () => {
    await applyTemplateStatusUpdate("waba-1", notice("LOCKED"));
    await applyTemplateStatusUpdate("waba-1", notice("UNARCHIVED"));
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("links a template whose submission answer was lost", async () => {
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    await applyTemplateStatusUpdate("waba-1", notice("APPROVED"));
    expect(mocks.updateMany).toHaveBeenLastCalledWith({
      where: expect.objectContaining({ metaTemplateId: null, name: "sale", language: "en_US", approvalReason: expect.stringContaining("awaiting") }),
      data: { status: "APPROVED", approvalReason: null, metaTemplateId: "42" },
    });
  });
});
