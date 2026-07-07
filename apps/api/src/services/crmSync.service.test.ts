import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  integrationFindMany: vi.fn(),
  integrationFindFirst: vi.fn(),
  integrationUpdate: vi.fn(),
  contactFindMany: vi.fn(),
  resolveSecretValue: vi.fn(),
}));

vi.mock("@nexaflow/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nexaflow/db")>();
  return {
    ...actual,
    prisma: {
      integration: {
        findMany: mocks.integrationFindMany,
        findFirst: mocks.integrationFindFirst,
        update: mocks.integrationUpdate,
      },
      contact: { findMany: mocks.contactFindMany },
    },
  };
});
vi.mock("./secretVault.service", () => ({
  resolveSecretValue: mocks.resolveSecretValue,
}));

import { IntegrationProvider } from "@nexaflow/db";
import {
  buildHubspotPayload,
  buildZohoPayload,
  splitName,
  pushToHubspot,
  syncContactToCrms,
} from "./crmSync.service";

const contact = { name: "Asha Rao", phoneNumber: "+919812345678", email: "asha@example.com" };

describe("splitName", () => {
  it("splits multi-word names into first + rest", () => {
    expect(splitName("Asha Rao")).toEqual({ first: "Asha", last: "Rao" });
    expect(splitName("Maria de la Cruz")).toEqual({ first: "Maria", last: "de la Cruz" });
  });
  it("duplicates a single token into both slots", () => {
    expect(splitName("Cher")).toEqual({ first: "Cher", last: "Cher" });
  });
});

describe("buildHubspotPayload", () => {
  it("maps name/phone/email into HubSpot properties", () => {
    expect(buildHubspotPayload(contact)).toEqual({
      properties: {
        phone: "+919812345678",
        firstname: "Asha",
        lastname: "Rao",
        email: "asha@example.com",
      },
    });
  });
  it("omits email when absent", () => {
    const p = buildHubspotPayload({ name: "Sam", phoneNumber: "+100" });
    expect(p.properties).not.toHaveProperty("email");
    expect(p.properties.phone).toBe("+100");
  });
});

describe("buildZohoPayload", () => {
  it("requires Last_Name and de-dupes on Email+Phone when email present", () => {
    const p = buildZohoPayload(contact);
    expect(p.data[0]).toMatchObject({
      Last_Name: "Rao",
      First_Name: "Asha",
      Phone: "+919812345678",
      Email: "asha@example.com",
    });
    expect(p.duplicate_check_fields).toEqual(["Email", "Phone"]);
  });
  it("falls back to phone for Last_Name and de-dupes on Phone only", () => {
    const p = buildZohoPayload({ name: "", phoneNumber: "+100" });
    expect(p.data[0].Last_Name).toBe("+100");
    expect(p.duplicate_check_fields).toEqual(["Phone"]);
  });
});

describe("pushToHubspot", () => {
  const realFetch = global.fetch;
  const fetchMock = vi.fn();
  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("treats a 409 (already exists) as success", async () => {
    fetchMock.mockResolvedValue(new Response("conflict", { status: 409 }));
    const r = await pushToHubspot("tok", contact);
    expect(r.ok).toBe(true);
  });

  it("returns an error result on a 4xx (not 409)", async () => {
    fetchMock.mockResolvedValue(new Response("bad token", { status: 401 }));
    const r = await pushToHubspot("tok", contact);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("HubSpot 401");
  });

  it("sends a Bearer token", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 201 }));
    await pushToHubspot("sekret", contact);
    const [, init] = fetchMock.mock.calls[0];
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sekret");
  });
});

describe("syncContactToCrms", () => {
  const realFetch = global.fetch;
  const fetchMock = vi.fn();
  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    Object.values(mocks).forEach((m) => (m as ReturnType<typeof vi.fn>).mockReset());
    fetchMock.mockReset();
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it("does nothing when no CRM integrations are connected", async () => {
    mocks.integrationFindMany.mockResolvedValue([]);
    const r = await syncContactToCrms("t1", contact);
    expect(r).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pushes to a connected HubSpot and records sync health", async () => {
    mocks.integrationFindMany.mockResolvedValue([
      { id: "i1", provider: IntegrationProvider.HUBSPOT, secretId: "s1", config: null },
    ]);
    mocks.resolveSecretValue.mockResolvedValue("hub-token");
    fetchMock.mockResolvedValue(new Response("{}", { status: 201 }));

    const r = await syncContactToCrms("t1", contact);
    expect(r).toEqual([{ integrationId: "i1", provider: IntegrationProvider.HUBSPOT, ok: true }]);
    expect(mocks.integrationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "i1" }, data: expect.objectContaining({ error: null }) }),
    );
  });

  it("records the error when the vault secret is missing", async () => {
    mocks.integrationFindMany.mockResolvedValue([
      { id: "i2", provider: IntegrationProvider.ZOHO_CRM, secretId: null, config: null },
    ]);
    mocks.resolveSecretValue.mockResolvedValue(null);

    const r = await syncContactToCrms("t1", contact);
    expect(r[0].ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.integrationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ error: expect.stringContaining("token") }) }),
    );
  });
});
