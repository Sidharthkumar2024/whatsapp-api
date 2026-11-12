import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn(),
  store: new Map<string, string>(),
  genReg: vi.fn(), verifyReg: vi.fn(), genAuth: vi.fn(), verifyAuth: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({
  prisma: { passkey: { findUnique: m.findUnique, findMany: m.findMany, create: m.create, updateMany: m.updateMany, deleteMany: m.deleteMany } },
}));
vi.mock("../lib/redis", () => ({
  getRedis: async () => ({
    set: async (k: string, v: string) => { m.store.set(k, v); },
    getDel: async (k: string) => { const v = m.store.get(k) ?? null; m.store.delete(k); return v; },
  }),
}));
vi.mock("@simplewebauthn/server", () => ({
  generateRegistrationOptions: m.genReg,
  verifyRegistrationResponse: m.verifyReg,
  generateAuthenticationOptions: m.genAuth,
  verifyAuthenticationResponse: m.verifyAuth,
}));

import { allowedOrigins, authenticationOptions, counterOk, finishAuthentication, finishRegistration, registrationOptions, siteFor } from "./passkey.service";

const env = { WEB_URL: "https://app.nexaflow.example", WEBAUTHN_ORIGINS: "https://login.nexaflow.example, http://evil.example, not a url" } as NodeJS.ProcessEnv;
const passkeyRow = { id: "pk1", userId: "u1", credentialId: "cred1", publicKey: Buffer.from([1, 2, 3]), counter: BigInt(5), transports: ["internal"], rpId: "app.nexaflow.example" };

beforeEach(() => {
  vi.clearAllMocks();
  m.store.clear();
  process.env.WEB_URL = env.WEB_URL;
  process.env.WEBAUTHN_ORIGINS = env.WEBAUTHN_ORIGINS;
});

describe("sites", () => {
  it("allows the web app and listed https origins only", () => {
    expect(allowedOrigins(env)).toEqual(["https://app.nexaflow.example", "https://login.nexaflow.example"]);
    expect(allowedOrigins({ WEB_URL: "http://localhost:3000" } as NodeJS.ProcessEnv)).toEqual(["http://localhost:3000"]);
  });
  it("maps an allowed Origin to its site and refuses others", () => {
    expect(siteFor("https://login.nexaflow.example", env)).toEqual({ origin: "https://login.nexaflow.example", rpId: "login.nexaflow.example" });
    expect(() => siteFor("https://evil.example", env)).toThrow(/aren't available/);
    expect(() => siteFor(null, env)).toThrow(/aren't available/);
  });
  it("refuses a counter that doesn't go up", () => {
    expect(counterOk(BigInt(0), 0)).toBe(true);
    expect(counterOk(BigInt(5), 6)).toBe(true);
    expect(counterOk(BigInt(5), 5)).toBe(false);
    expect(counterOk(BigInt(5), 0)).toBe(false);
  });
});

describe("registration", () => {
  it("requires user verification and a discoverable passkey, and excludes existing ones", async () => {
    m.findMany.mockResolvedValue([{ credentialId: "old", transports: ["usb"] }]);
    m.genReg.mockResolvedValue({ challenge: "ch-reg" });
    await registrationOptions({ id: "u1", email: "a@b.c", name: "A" }, "https://app.nexaflow.example");
    expect(m.genReg.mock.calls[0][0]).toMatchObject({
      rpID: "app.nexaflow.example", userName: "a@b.c", attestationType: "none",
      excludeCredentials: [{ id: "old", transports: ["usb"] }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    expect(JSON.parse(m.store.get("webauthn:reg:u1")!)).toEqual({ challenge: "ch-reg", origin: "https://app.nexaflow.example", rpId: "app.nexaflow.example" });
  });
  it("verifies against the saved challenge and site, once", async () => {
    m.store.set("webauthn:reg:u1", JSON.stringify({ challenge: "ch-reg", origin: "https://app.nexaflow.example", rpId: "app.nexaflow.example" }));
    m.verifyReg.mockResolvedValue({ verified: true, registrationInfo: { credential: { id: "cred9", publicKey: new Uint8Array([9]), counter: 0, transports: ["internal"] }, credentialDeviceType: "multiDevice", credentialBackedUp: true } });
    m.create.mockImplementation(async ({ data }) => ({ id: "pk9", createdAt: new Date(), lastUsedAt: null, ...data }));
    const out = await finishRegistration("u1", { response: {} } as never, " Laptop ");
    expect(m.verifyReg.mock.calls[0][0]).toMatchObject({ expectedChallenge: "ch-reg", expectedOrigin: "https://app.nexaflow.example", expectedRPID: "app.nexaflow.example", requireUserVerification: true });
    expect(out).toMatchObject({ id: "pk9", name: "Laptop", site: "app.nexaflow.example", synced: true });
    await expect(finishRegistration("u1", { response: {} } as never, "x")).rejects.toThrow(/expired/);
  });
});

describe("sign-in", () => {
  async function challenge() {
    m.genAuth.mockResolvedValue({ challenge: "ch-auth" });
    return (await authenticationOptions("https://app.nexaflow.example")).challengeId;
  }
  it("signs in when the passkey verifies and its counter goes up", async () => {
    const id = await challenge();
    m.findUnique.mockResolvedValue(passkeyRow);
    m.verifyAuth.mockResolvedValue({ verified: true, authenticationInfo: { newCounter: 6, credentialBackedUp: false } });
    m.updateMany.mockResolvedValue({ count: 1 });
    expect(await finishAuthentication(id, { id: "cred1" } as never)).toBe("u1");
    expect(m.verifyAuth.mock.calls[0][0]).toMatchObject({ expectedChallenge: "ch-auth", expectedRPID: "app.nexaflow.example", requireUserVerification: true, credential: { id: "cred1", counter: 5 } });
    expect(m.updateMany.mock.calls[0][0].where).toEqual({ id: "pk1", counter: BigInt(5) });
    await expect(finishAuthentication(id, { id: "cred1" } as never)).rejects.toThrow(/expired/);
  });
  it("refuses a passkey from another site, a failed check, or a counter going back", async () => {
    m.findUnique.mockResolvedValue({ ...passkeyRow, rpId: "other.example" });
    await expect(finishAuthentication(await challenge(), { id: "cred1" } as never)).rejects.toMatchObject({ statusCode: 401 });
    m.findUnique.mockResolvedValue(passkeyRow);
    m.verifyAuth.mockRejectedValueOnce(new Error("bad signature"));
    await expect(finishAuthentication(await challenge(), { id: "cred1" } as never)).rejects.toMatchObject({ statusCode: 401 });
    m.verifyAuth.mockResolvedValueOnce({ verified: true, authenticationInfo: { newCounter: 3, credentialBackedUp: false } });
    await expect(finishAuthentication(await challenge(), { id: "cred1" } as never)).rejects.toMatchObject({ statusCode: 401 });
    expect(m.updateMany).not.toHaveBeenCalled();
  });
  it("lets only one of two identical sign-ins through", async () => {
    m.findUnique.mockResolvedValue(passkeyRow);
    m.verifyAuth.mockResolvedValue({ verified: true, authenticationInfo: { newCounter: 6, credentialBackedUp: false } });
    m.updateMany.mockResolvedValue({ count: 0 });
    await expect(finishAuthentication(await challenge(), { id: "cred1" } as never)).rejects.toMatchObject({ statusCode: 401 });
  });
});
