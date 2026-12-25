import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rows: [] as Array<{ id: string; label: string; ciphertext: string; updatedAt: Date; metadata?: string }>, audits: [] as unknown[] }));
vi.mock("@nexaflow/db", async (importOriginal) => {
  const secretVaultEntry = {
    findMany: vi.fn(async () => state.rows),
    create: vi.fn(async ({ data }: { data: { label: string; ciphertext: string } }) => { state.rows.push({ id: data.label, updatedAt: new Date(), ...data }); }),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) => { Object.assign(state.rows.find(row => row.id === where.id)!, data); }),
    deleteMany: vi.fn(async ({ where }: { where: { label: string } }) => {
      const before = state.rows.length;
      state.rows = state.rows.filter(row => row.label !== where.label);
      return { count: before - state.rows.length };
    }),
  };
  const client = { secretVaultEntry, $executeRaw: vi.fn() };
  return { ...await importOriginal<typeof import("@nexaflow/db")>(), prisma: { ...client, $transaction: (run: (tx: typeof client) => unknown) => run(client) } };
});
vi.mock("./audit.service", () => ({ logAudit: vi.fn(async (entry: unknown) => { state.audits.push(entry); }) }));
vi.mock("./platformSettings.service", () => ({ getApiUrl: async () => "https://api.example.com/" }));

import { PLATFORM_APPS, applyPlatformAppKeys, listPlatformAppKeys, removePlatformAppKeys, savePlatformAppKeys } from "./platformAppKeys.service";
import { connectorOAuthReadiness } from "./integrationOAuth.service";

const actor = { userId: "owner" };
const names = [...PLATFORM_APPS.flatMap(app => app.env ?? app.fields.map(field => field.name)), "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"];
const hubspot = { HUBSPOT_CLIENT_ID: "panel-client", HUBSPOT_CLIENT_SECRET: "panel-secret-abcd" };

describe("platform app keys", () => {
  beforeEach(() => { state.rows = []; state.audits = []; for (const name of names) vi.stubEnv(name, undefined); });
  afterEach(async () => { state.rows = []; await applyPlatformAppKeys(); vi.unstubAllEnvs(); });

  it("turns a connector on at once, encrypts the keys and never returns or audits a secret", async () => {
    expect(connectorOAuthReadiness().HUBSPOT).toBe(false);
    const apps = await savePlatformAppKeys("hubspot", hubspot, actor);
    expect(connectorOAuthReadiness().HUBSPOT).toBe(true);
    const saved = apps.find(app => app.id === "hubspot")!;
    expect(saved).toMatchObject({ source: "panel", callbackUrls: ["https://api.example.com/api/v1/integrations/oauth/hubspot/callback"] });
    expect(saved.fields[1]).toMatchObject({ saved: true, last4: "abcd", value: null });
    for (const exposed of [apps, state.rows, state.audits]) expect(JSON.stringify(exposed)).not.toContain("panel-secret");
  });

  it("keeps the saved secret when it is left blank, and restores the server value on removal", async () => {
    vi.stubEnv("HUBSPOT_CLIENT_ID", "server-client");
    vi.stubEnv("HUBSPOT_CLIENT_SECRET", "server-secret");
    expect((await listPlatformAppKeys()).find(app => app.id === "hubspot")!.source).toBe("server");
    await savePlatformAppKeys("hubspot", hubspot, actor);
    await savePlatformAppKeys("hubspot", { HUBSPOT_CLIENT_ID: "second-client", HUBSPOT_CLIENT_SECRET: "" }, actor);
    expect(process.env.HUBSPOT_CLIENT_ID).toBe("second-client");
    expect(process.env.HUBSPOT_CLIENT_SECRET).toBe("panel-secret-abcd");
    await removePlatformAppKeys("hubspot", actor);
    expect(process.env.HUBSPOT_CLIENT_ID).toBe("server-client");
    expect(process.env.HUBSPOT_CLIENT_SECRET).toBe("server-secret");
  });

  it("saves nothing for missing, malformed or foreign keys", async () => {
    await expect(savePlatformAppKeys("hubspot", { HUBSPOT_CLIENT_ID: "only-id" }, actor)).rejects.toThrow("client secret");
    await expect(savePlatformAppKeys("google", { INTEGRATIONS_GOOGLE_CLIENT_ID: "wrong", INTEGRATIONS_GOOGLE_CLIENT_SECRET: "secret" }, actor)).rejects.toThrow("apps.googleusercontent.com");
    await expect(savePlatformAppKeys("hubspot", { ...hubspot, JWT_SECRET: "x" }, actor)).rejects.toThrow("does not belong");
    await expect(savePlatformAppKeys("unknown", {}, actor)).rejects.toThrow("not in the list");
    expect(state.rows).toHaveLength(0);
    expect(process.env.JWT_SECRET).not.toBe("x");
  });

  it("lets the worker pick up a change, and one unreadable app does not block another", async () => {
    await savePlatformAppKeys("hubspot", hubspot, actor);
    state.rows.push({ id: "bad", label: "Platform app keys: zoho", ciphertext: "v1:broken", updatedAt: new Date() });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    delete process.env.HUBSPOT_CLIENT_ID;
    await applyPlatformAppKeys();
    expect(process.env.HUBSPOT_CLIENT_ID).toBe("panel-client");
    expect(process.env.ZOHO_CLIENT_ID).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("builds the call server setting", async () => {
    await savePlatformAppKeys("call-server", { url: "turns:turn.example.com:443", username: "u", credential: "p" }, actor);
    expect(JSON.parse(process.env.WHATSAPP_CALL_ICE_SERVERS_JSON!)).toEqual([{ urls: "turns:turn.example.com:443", username: "u", credential: "p" }]);
  });
});
