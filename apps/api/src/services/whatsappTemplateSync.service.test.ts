import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncTemplatesFromMeta } from "./whatsappTemplateSync.service";

const mocks = vi.hoisted(() => ({
  findTenant: vi.fn(),
  findTemplate: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: mocks.findTenant },
    whatsAppTemplate: { findFirst: mocks.findTemplate, create: mocks.create, update: mocks.update },
  },
}));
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
  vi.stubGlobal("fetch", mocks.fetch);
});

afterEach(() => vi.unstubAllGlobals());

describe("Meta template pagination", () => {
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

  it("rejects a repeated cursor rather than accepting an incomplete list", async () => {
    mocks.fetch.mockImplementation(async () => Response.json({ data: [template("a", "first")], paging: nextPage }));
    await expect(syncTemplatesFromMeta("tenant-fixture")).rejects.toMatchObject({ statusCode: 502 });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
