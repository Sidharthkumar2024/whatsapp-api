// Phase 3: Google Sheets CSV import — parser correctness and the
// header-mapped contact upsert flow.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  integrationFindFirst: vi.fn(),
  integrationUpdate: vi.fn(),
  contactFindUnique: vi.fn(),
  contactCreate: vi.fn(),
  contactUpdate: vi.fn(),
  fetch: vi.fn(),
  assertSafeOutboundUrl: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    integration: {
      findFirst: mocks.integrationFindFirst,
      update: mocks.integrationUpdate,
    },
    contact: {
      findUnique: mocks.contactFindUnique,
      create: mocks.contactCreate,
      update: mocks.contactUpdate,
    },
  },
}));
vi.mock("../lib/ssrfGuard", () => ({
  assertSafeOutboundUrl: mocks.assertSafeOutboundUrl,
}));

import { parseCsv, syncGoogleSheetContacts } from "./googleSheetsSync.service";

describe("parseCsv", () => {
  it("parses plain rows", () => {
    expect(parseCsv("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles quoted fields with commas and escaped quotes", () => {
    expect(parseCsv('name,note\n"K, Asha","said ""hi"""')).toEqual([
      ["name", "note"],
      ["K, Asha", 'said "hi"'],
    ]);
  });

  it("handles CRLF and skips blank lines", () => {
    expect(parseCsv("a,b\r\n1,2\r\n\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
});

describe("syncGoogleSheetContacts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", mocks.fetch);
    mocks.assertSafeOutboundUrl.mockResolvedValue(undefined);
    mocks.integrationFindFirst.mockResolvedValue({
      id: "int-1",
      provider: "GOOGLE_SHEETS",
      config: { csvUrl: "https://docs.google.com/pub?output=csv" },
    });
    mocks.integrationUpdate.mockResolvedValue({});
    mocks.contactFindUnique.mockResolvedValue(null);
    mocks.contactCreate.mockResolvedValue({});
    mocks.contactUpdate.mockResolvedValue({});
  });

  function csvResponse(body: string) {
    return { ok: true, status: 200, text: () => Promise.resolve(body) };
  }

  it("creates contacts from mapped columns", async () => {
    mocks.fetch.mockResolvedValue(
      csvResponse(
        "Name,Phone,Email,Tags\nAsha,+91 99999 88888,asha@x.com,vip;lead\n,badphone,,\n",
      ),
    );

    const result = await syncGoogleSheetContacts("t1", "int-1");

    expect(result).toEqual({ rows: 2, created: 1, updated: 0, skipped: 1 });
    expect(mocks.contactCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: "t1",
        phoneNumber: "+919999988888",
        name: "Asha",
        email: "asha@x.com",
        tags: ["vip", "lead"],
        source: "GOOGLE_SHEETS",
      }),
    });
    // Success stamps lastSyncedAt and clears errors.
    expect(mocks.integrationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "CONNECTED", error: null }),
      }),
    );
  });

  it("merges tags into existing contacts", async () => {
    mocks.fetch.mockResolvedValue(
      csvResponse("phone,tags\n+919999988888,newsletter\n"),
    );
    mocks.contactFindUnique.mockResolvedValue({ id: "c-1", tags: ["vip"] });

    const result = await syncGoogleSheetContacts("t1", "int-1");

    expect(result.updated).toBe(1);
    expect(mocks.contactUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tags: ["vip", "newsletter"] }),
      }),
    );
  });

  it("400s when the sheet has no phone column", async () => {
    mocks.fetch.mockResolvedValue(csvResponse("name,email\nAsha,a@x.com\n"));
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("marks the integration ERROR when the fetch fails", async () => {
    mocks.fetch.mockResolvedValue({ ok: false, status: 404, text: () => Promise.resolve("") });
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(mocks.integrationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "ERROR" }),
      }),
    );
  });

  it("400s when csvUrl is not configured", async () => {
    mocks.integrationFindFirst.mockResolvedValue({
      id: "int-1",
      provider: "GOOGLE_SHEETS",
      config: {},
    });
    await expect(syncGoogleSheetContacts("t1", "int-1")).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});
