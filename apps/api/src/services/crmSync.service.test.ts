import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  integrationFindMany: vi.fn(),
  integrationFindFirst: vi.fn(),
  integrationUpdate: vi.fn(),
  secretUpdate: vi.fn(),
  transaction: vi.fn(),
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
      secretVaultEntry: { update: mocks.secretUpdate },
      $transaction: mocks.transaction,
    },
  };
});
vi.mock("./secretVault.service", () => ({
  resolveSecretValue: mocks.resolveSecretValue,
}));

vi.mock("./planIntegrationAccess.service", () => ({ assertIntegrationDispatchAllowed: vi.fn(async () => undefined), assertOwnedIntegrationDispatchAllowed: vi.fn(async () => undefined) }));

import { IntegrationProvider } from "@nexaflow/db";
import {
  buildHubspotPayload,
  buildZohoPayload,
  splitName,
  pushToHubspot,
  pullContactsFromCrm,
  syncAllContactsToCrm,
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
    vi.unstubAllEnvs();
  });

  it("does nothing when no CRM integrations are connected", async () => {
    mocks.integrationFindMany.mockResolvedValue([]);
    const r = await syncContactToCrms("t1", contact);
    expect(r).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("pushes to a connected HubSpot and records sync health", async () => {
    const integration = { id: "i1", provider: IntegrationProvider.HUBSPOT, secretId: "s1", config: null };
    mocks.integrationFindMany.mockResolvedValue([integration]);
    mocks.integrationFindFirst.mockResolvedValue(integration);
    mocks.resolveSecretValue.mockResolvedValue("hub-token");
    fetchMock.mockResolvedValue(new Response("{}", { status: 201 }));

    const r = await syncContactToCrms("t1", contact);
    expect(r).toEqual([{ integrationId: "i1", provider: IntegrationProvider.HUBSPOT, ok: true }]);
    expect(mocks.integrationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "i1" }, data: expect.objectContaining({ error: null }) }),
    );
  });

  it("records the error when the vault secret is missing", async () => {
    const integration = { id: "i2", provider: IntegrationProvider.ZOHO_CRM, secretId: null, config: null };
    mocks.integrationFindMany.mockResolvedValue([integration]);
    mocks.integrationFindFirst.mockResolvedValue(integration);
    mocks.resolveSecretValue.mockResolvedValue(null);

    const r = await syncContactToCrms("t1", contact);
    expect(r[0].ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.integrationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ error: expect.stringContaining("credential") }) }),
    );
  });

  function mockZohoConnection(overrides = {}) {
    const integration = {
      id: "i2",
      tenantId: "t1",
      provider: IntegrationProvider.ZOHO_CRM,
      authMethod: "OAUTH",
      tokenExpiresAt: null,
      secretId: "s2",
      config: {},
      ...overrides,
    };
    mocks.integrationFindMany.mockResolvedValue([integration]);
    mocks.integrationFindFirst.mockResolvedValue(integration);
  }

  it("refreshes the OAuth credential and sends only the access token to the regional fallback", async () => {
    mockZohoConnection({
      config: { accountsUrl: "https://accounts.zoho.eu" },
      tokenExpiresAt: new Date(0),
    });
    vi.stubEnv("ZOHO_CLIENT_ID", "test-client");
    vi.stubEnv("ZOHO_CLIENT_SECRET", "test-secret");
    mocks.resolveSecretValue.mockResolvedValue(JSON.stringify({
      accessToken: "expired-access",
      refreshToken: "test-refresh",
    }));
    fetchMock
      .mockResolvedValueOnce(Response.json({ access_token: "fresh-access", expires_in: 3600 }))
      .mockResolvedValueOnce(Response.json({ data: [] }));

    expect((await syncContactToCrms("t1", contact))[0].ok).toBe(true);
    expect(mocks.integrationFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "i2", tenantId: "t1" },
    }));
    expect(fetchMock).toHaveBeenNthCalledWith(1, "https://accounts.zoho.eu/oauth/v2/token", expect.objectContaining({
      redirect: "error",
    }));
    expect((fetchMock.mock.calls[0][1].body as URLSearchParams).get("refresh_token")).toBe("test-refresh");
    expect(fetchMock).toHaveBeenNthCalledWith(2, "https://www.zohoapis.eu/crm/v2/Contacts/upsert", expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Zoho-oauthtoken fresh-access" }),
      redirect: "error",
    }));
    expect(mocks.secretUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "s2" },
      data: expect.objectContaining({ ciphertext: expect.stringMatching(/^v1:/) }),
    }));
  });

  it("still accepts a manual token and a supported Zoho sandbox origin", async () => {
    mockZohoConnection({
      authMethod: "MANUAL",
      config: { apiDomain: "https://sandbox.zohoapis.ca/" },
    });
    mocks.resolveSecretValue.mockResolvedValue("manual-access");
    fetchMock.mockResolvedValue(Response.json({ data: [] }));

    expect((await syncContactToCrms("t1", contact))[0].ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledWith(
      "https://sandbox.zohoapis.ca/crm/v2/Contacts/upsert",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Zoho-oauthtoken manual-access" }),
      }),
    );
  });

  it("rejects an OAuth bundle without an access token before making a request", async () => {
    mockZohoConnection();
    mocks.resolveSecretValue.mockResolvedValue(JSON.stringify({ refreshToken: "never-send-this" }));

    expect((await syncContactToCrms("t1", contact))[0].ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    "http://www.zohoapis.com",
    "https://127.0.0.1",
    "https://www.zohoapis.com.attacker.test",
    "https://www.zohoapis.com@attacker.test",
    "https://www.zohoapis.com:8443",
    "https://www.zohoapis.com/other",
  ])("rejects a non-approved API origin for automatic export: %s", async (apiDomain) => {
    mockZohoConnection({ config: { apiDomain } });
    mocks.resolveSecretValue.mockResolvedValue(JSON.stringify({ accessToken: "test-access" }));

    expect((await syncContactToCrms("t1", contact))[0].ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not send credentials to an unapproved origin during bulk export or import", async () => {
    mockZohoConnection({ config: { apiDomain: "https://attacker.test" } });
    mocks.contactFindMany.mockResolvedValue([contact]);
    mocks.resolveSecretValue.mockResolvedValue(JSON.stringify({ accessToken: "test-access" }));

    await expect(syncAllContactsToCrm("t1", "i2")).resolves.toEqual({ total: 1, synced: 0, failed: 1 });
    await expect(pullContactsFromCrm("t1", "i2")).rejects.toThrow("Unsupported Zoho CRM API origin");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
