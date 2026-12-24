import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  integrationFindMany: vi.fn(),
  integrationFindFirst: vi.fn(),
  integrationUpdate: vi.fn(),
  secretUpdate: vi.fn(),
  transaction: vi.fn(),
  linkFindFirst: vi.fn(),
  linkUpsert: vi.fn(),
  linkDeleteMany: vi.fn(),
  contactFindUnique: vi.fn(),
  contactUpdate: vi.fn(),
  contactCreate: vi.fn(),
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
      contact: { findMany: mocks.contactFindMany, findUnique: mocks.contactFindUnique, update: mocks.contactUpdate, create: mocks.contactCreate },
      integrationObjectLink: { findFirst: mocks.linkFindFirst, upsert: mocks.linkUpsert, deleteMany: mocks.linkDeleteMany },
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
  pullContactsFromCrm,
  syncAllContactsToCrm,
  syncContactToCrms,
} from "./crmSync.service";
import { CRM_CLIENTS, crmOrigin, soqlString } from "./crmClients";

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
    const p = buildHubspotPayload({ name: "Sam", phoneNumber: "+9198123456" });
    expect(p.properties).not.toHaveProperty("email");
    expect(p.properties.phone).toBe("+9198123456");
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
    const p = buildZohoPayload({ name: "", phoneNumber: "+9198123456" });
    expect(p.data[0].Last_Name).toBe("+9198123456");
    expect(p.duplicate_check_fields).toEqual(["Phone"]);
  });
});

describe("CRM clients", () => {
  const fetchMock = vi.fn();
  const cred = { token: "tok", config: { apiDomain: "https://acme.pipedrive.com" } };
  beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => vi.unstubAllGlobals());
  const calls = () => fetchMock.mock.calls.map(([url, init]) => `${init.method ?? "GET"} ${url}`);

  it("updates the HubSpot person with the same phone instead of adding another", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ results: [{ id: "77" }] })).mockResolvedValueOnce(Response.json({ id: "77" }));
    await expect(CRM_CLIENTS.HUBSPOT!.push(cred, contact, null)).resolves.toBe("77");
    expect(calls()).toEqual(["POST https://api.hubapi.com/crm/v3/objects/contacts/search", "PATCH https://api.hubapi.com/crm/v3/objects/contacts/77"]);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer tok");
  });
  it("updates the HubSpot person named in an email conflict", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ results: [] }))
      .mockResolvedValueOnce(new Response('{"message":"Contact already exists. Existing ID: 501"}', { status: 409 }))
      .mockResolvedValueOnce(Response.json({ id: "501" }));
    await expect(CRM_CLIENTS.HUBSPOT!.push(cred, contact, null)).resolves.toBe("501");
    expect(calls()[2]).toBe("PATCH https://api.hubapi.com/crm/v3/objects/contacts/501");
  });
  it("creates again when the remembered record was deleted, and reports other errors", async () => {
    fetchMock.mockResolvedValueOnce(new Response("gone", { status: 404 })).mockResolvedValueOnce(Response.json({ results: [] })).mockResolvedValueOnce(Response.json({ id: "9" }));
    await expect(CRM_CLIENTS.HUBSPOT!.push(cred, contact, "8")).resolves.toBe("9");
    fetchMock.mockResolvedValueOnce(new Response("bad token", { status: 401 }));
    await expect(CRM_CLIENTS.HUBSPOT!.push(cred, contact, "8")).rejects.toThrow("HubSpot 401");
  });
  it("reads the next HubSpot page and only recent changes when asked", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ results: [{ id: "1", properties: { firstname: "Asha", phone: "+91 98123 45678" } }], paging: { next: { after: "abc" } } }));
    const page = await CRM_CLIENTS.HUBSPOT!.page(cred, null, null);
    expect(page).toMatchObject({ next: "abc", contacts: [{ remoteId: "1", phoneNumber: "+919812345678", name: "Asha" }] });
    fetchMock.mockResolvedValueOnce(Response.json({ results: [] }));
    await CRM_CLIENTS.HUBSPOT!.page(cred, "abc", new Date(1000));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ after: "abc", filterGroups: [{ filters: [{ value: "1000" }] }] });
  });
  it("reports a contact Zoho refuses inside a successful answer", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: [{ status: "error", message: "duplicate data" }] }));
    await expect(CRM_CLIENTS.ZOHO_CRM!.push({ token: "t", config: {} }, contact, null)).rejects.toThrow("duplicate data");
  });
  it("finds a Pipedrive person by phone and leaves their other numbers alone", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ data: { items: [{ item: { id: 12 } }] } })).mockResolvedValueOnce(Response.json({ data: { id: 12 } }));
    await expect(CRM_CLIENTS.PIPEDRIVE!.push(cred, contact, null)).resolves.toBe("12");
    expect(calls()[0]).toContain("https://acme.pipedrive.com/api/v2/persons/search?term=%2B919812345678&fields=phone&exact_match=true");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ name: "Asha Rao" });
  });
  it("reads Salesforce pages only from its own data path", async () => {
    const sf = { token: "t", config: { apiDomain: "https://acme.my.salesforce.com" } };
    fetchMock.mockResolvedValueOnce(Response.json({ records: [{ Id: "003", Name: "Asha", MobilePhone: "919812345678" }], nextRecordsUrl: "/services/data/v60.0/query/01g-2000" }));
    await expect(CRM_CLIENTS.SALESFORCE!.page(sf, null, null)).resolves.toMatchObject({ next: "/services/data/v60.0/query/01g-2000", contacts: [{ remoteId: "003" }] });
    await expect(CRM_CLIENTS.SALESFORCE!.page(sf, "https://attacker.test/", null)).rejects.toThrow("unexpected next page");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(soqlString("O'Neil\\")).toBe("'O\\'Neil\\\\'");
  });
  it.each(["https://acme.pipedrive.com.attacker.test", "http://acme.pipedrive.com", "https://a@acme.pipedrive.com", "https://attackerpipedrive.com", undefined])("refuses the account address %s", (value) => {
    expect(() => crmOrigin(value, ".pipedrive.com", "Pipedrive")).toThrow("Reconnect Pipedrive");
  });
});

describe("two-way contact sync", () => {
  const fetchMock = vi.fn();
  const remote = (over = {}) => Response.json({ results: [{ id: "1", properties: { firstname: "Asha", lastname: "Rao", phone: "+919812345678", lastmodifieddate: "2026-12-20T00:00:00Z", ...over } }] });
  beforeEach(() => {
    Object.values(mocks).forEach((m) => (m as ReturnType<typeof vi.fn>).mockReset());
    fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock);
    mocks.integrationFindFirst.mockResolvedValue({ id: "i1", tenantId: "t1", provider: "HUBSPOT", authMethod: "MANUAL", secretId: "s", config: {} });
    mocks.resolveSecretValue.mockResolvedValue("tok");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps a name edited here when the CRM record has not changed since", async () => {
    fetchMock.mockResolvedValue(remote());
    mocks.contactFindUnique.mockResolvedValue({ id: "c1", name: "Asha R (VIP)", email: null });
    mocks.linkFindFirst.mockResolvedValue({ remoteUpdatedAt: new Date("2026-12-20T00:00:00Z") });
    await expect(pullContactsFromCrm("t1", "i1")).resolves.toMatchObject({ total: 1, updated: 0, skipped: 1, more: false });
    expect(mocks.contactUpdate).not.toHaveBeenCalled();
  });
  it("writes nothing when both sides already match, so syncs do not chase each other", async () => {
    fetchMock.mockResolvedValue(remote());
    mocks.contactFindUnique.mockResolvedValue({ id: "c1", name: "Asha Rao", email: null });
    mocks.linkFindFirst.mockResolvedValue(null);
    await pullContactsFromCrm("t1", "i1");
    expect(mocks.contactUpdate).not.toHaveBeenCalled();
    expect(mocks.linkUpsert).toHaveBeenCalledOnce();
  });
  it("goes on after one contact cannot be saved", async () => {
    fetchMock.mockResolvedValue(remote());
    mocks.contactFindUnique.mockResolvedValue(null);
    mocks.contactCreate.mockRejectedValue(new Error("unique"));
    await expect(pullContactsFromCrm("t1", "i1")).resolves.toMatchObject({ failed: 1, created: 0 });
  });
  it("does not send web chat or username contacts as phone numbers", async () => {
    mocks.contactFindMany.mockResolvedValue([{ id: "c", name: "Visitor", phoneNumber: "whatsapp:US.123", email: null }]);
    await expect(syncAllContactsToCrm("t1", "i1")).resolves.toEqual({ total: 1, synced: 0, skipped: 1, failed: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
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
    fetchMock.mockImplementation(async () => Response.json({ results: [] }));
    const integration = { id: "i1", provider: IntegrationProvider.HUBSPOT, secretId: "s1", config: null };
    mocks.integrationFindMany.mockResolvedValue([integration]);
    mocks.integrationFindFirst.mockResolvedValue(integration);
    mocks.resolveSecretValue.mockResolvedValue("hub-token");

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

    await expect(syncAllContactsToCrm("t1", "i2")).resolves.toEqual({ total: 1, synced: 0, skipped: 0, failed: 1 });
    await expect(pullContactsFromCrm("t1", "i2")).rejects.toThrow("Unsupported Zoho CRM API origin");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
