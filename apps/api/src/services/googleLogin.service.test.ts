import { generateKeyPairSync } from "node:crypto";
import jwt from "jsonwebtoken";
import { afterEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET ??= "test_jwt_secret_32_chars_minimum_value";

const configStore = vi.hoisted(() => ({ findUnique: vi.fn(), upsert: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { googleLoginConfig: configStore } }));

const {
  buildGoogleLoginUrl,
  exchangeCodeForGoogleUser,
  googleLoginProof,
  isEmailDomainAllowed,
  normalizeGoogleLoginInput,
  parseAllowedDomains,
  saveGoogleLoginConfig,
} = await import("./googleLogin.service");

const nonce = "expected-nonce";
const redirectUri = "https://api.example.com/api/v1/auth/google/callback";
const creds = { clientId: "google-client", clientSecret: "google-secret" };
const verifier = "pkce-verifier";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const forgedKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;

afterEach(() => vi.unstubAllGlobals());

describe("normalizeGoogleLoginInput", () => {
  it("trims and defaults enabled=false", () => {
    const n = normalizeGoogleLoginInput({ clientId: "  cid  ", allowedDomains: " a.com " });
    expect(n.clientId).toBe("cid");
    expect(n.allowedDomains).toBe("a.com");
    expect(n.enabled).toBe(false);
  });

  it("coerces enabled", () => {
    expect(normalizeGoogleLoginInput({ enabled: true }).enabled).toBe(true);
  });
});

describe("saveGoogleLoginConfig", () => {
  it("rejects enabling Google sign-in without a client ID or secret", async () => {
    configStore.findUnique.mockResolvedValue(null);
    configStore.upsert.mockReset().mockImplementation(async ({ create }) => create);

    await expect(saveGoogleLoginConfig({ enabled: true, clientSecret: "google-secret" }))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("client ID") });
    await expect(saveGoogleLoginConfig({ enabled: true, clientId: "google-client", clientSecret: "  " }))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("client secret") });
    expect(configStore.upsert).not.toHaveBeenCalled();
  });

  it("keeps the stored secret when enabling Google sign-in with a blank replacement", async () => {
    const row = { ...creds, enabled: true, allowedDomains: "", clientSecretCipher: "v1:stored", clientSecretLast4: "cret" };
    configStore.findUnique.mockResolvedValue(row);
    configStore.upsert.mockResolvedValue(row);

    const result = await saveGoogleLoginConfig({ enabled: true, clientId: creds.clientId });

    expect(configStore.upsert.mock.lastCall?.[0].update).not.toHaveProperty("clientSecretCipher");
    expect(result).toMatchObject({ enabled: true, hasSecret: true });
    expect(result).not.toHaveProperty("clientSecret");
    expect(result).not.toHaveProperty("clientSecretCipher");
  });
});

describe("Google authorization code flow", () => {
  it("requests state, nonce and S256 PKCE with login-only scopes", () => {
    const url = new URL(buildGoogleLoginUrl({
      clientId: creds.clientId, redirectUri, state: "state", nonce, verifier,
    }));
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.pathname).toBe("/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: creds.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state: "state",
      nonce,
      code_challenge: googleLoginProof(verifier),
      code_challenge_method: "S256",
      prompt: "select_account",
    });
  });

  function mockGoogleIdToken(claims: object = {}, key = privateKey) {
    const payload = {
      sub: "google-subject",
      email: "User@Example.com",
      email_verified: true,
      iss: "https://accounts.google.com",
      aud: creds.clientId,
      exp: Math.floor(Date.now() / 1000) + 300,
      nonce,
      ...claims,
    };
    const idToken = jwt.sign(Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined)),
      key, { algorithm: "RS256", keyid: "test-key" });
    const fetchGoogle = vi.fn(async (url: string) => {
      if (url === "https://oauth2.googleapis.com/token") return Response.json({ id_token: idToken });
      expect(url).toBe("https://www.googleapis.com/oauth2/v3/certs");
      return Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "test-key" }] });
    });
    vi.stubGlobal("fetch", fetchGoogle);
    return fetchGoogle;
  }

  it("exchanges using the PKCE verifier and returns a signed verified subject", async () => {
    const fetchGoogle = mockGoogleIdToken();
    await expect(exchangeCodeForGoogleUser("authorization-code", creds, redirectUri, verifier, nonce))
      .resolves.toMatchObject({ sub: "google-subject", email: "user@example.com", emailVerified: true });
    const [, request] = fetchGoogle.mock.calls[0] as unknown as [string, RequestInit];
    const form = new URLSearchParams(String(request.body));
    expect(form.get("code_verifier")).toBe(verifier);
    expect(form.get("redirect_uri")).toBe(redirectUri);
  });

  it.each([
    { aud: "another-client" },
    { azp: "another-client" },
    { iss: "https://wrong.example.com" },
    { nonce: "replayed-nonce" },
    { exp: 1 },
    { exp: undefined },
  ])("rejects invalid claims %j", async (claims) => {
    mockGoogleIdToken(claims);
    await expect(exchangeCodeForGoogleUser("code", creds, redirectUri, verifier, nonce)).rejects.toThrow();
  });

  it("rejects a token signed by another key with the same kid", async () => {
    mockGoogleIdToken({}, forgedKey);
    await expect(exchangeCodeForGoogleUser("code", creds, redirectUri, verifier, nonce)).rejects.toThrow();
  });

  it("does not treat a string email_verified as verification", async () => {
    mockGoogleIdToken({ email_verified: "true" });
    await expect(exchangeCodeForGoogleUser("code", creds, redirectUri, verifier, nonce))
      .resolves.toMatchObject({ emailVerified: false });
  });
});

describe("allowed domains", () => {
  it("parses a CSV (trim, lowercase, strip @)", () => {
    expect(parseAllowedDomains(" Acme.com, @Beta.io ,, ")).toEqual(["acme.com", "beta.io"]);
  });

  it("allows everything when the allowlist is empty", () => {
    expect(isEmailDomainAllowed("x@anywhere.com", "")).toBe(true);
  });

  it("enforces the allowlist when set", () => {
    expect(isEmailDomainAllowed("x@acme.com", "acme.com")).toBe(true);
    expect(isEmailDomainAllowed("X@ACME.COM", "acme.com")).toBe(true);
    expect(isEmailDomainAllowed("x@evil.com", "acme.com")).toBe(false);
    expect(isEmailDomainAllowed("no-at-sign", "acme.com")).toBe(false);
  });
});
