import { describe, expect, it } from "vitest";

process.env.JWT_SECRET ??= "test_jwt_secret_32_chars_minimum_value";

const {
  buildGoogleLoginUrl,
  isEmailDomainAllowed,
  normalizeGoogleLoginInput,
  parseAllowedDomains,
  signLoginState,
  signPendingTwoFactor,
  verifyLoginState,
  verifyPendingTwoFactor,
} = await import("./googleLogin.service");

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

describe("login state (HMAC CSRF token)", () => {
  const secret = "test-secret";
  const now = 1_700_000_000_000;

  it("round-trips a fresh token", () => {
    const state = signLoginState(secret, "nonce1", now);
    expect(verifyLoginState(secret, state, now)).toBe(true);
    expect(verifyLoginState(secret, state, now + 5 * 60_000)).toBe(true);
  });

  it("rejects an expired token", () => {
    const state = signLoginState(secret, "nonce1", now);
    expect(verifyLoginState(secret, state, now + 11 * 60_000)).toBe(false);
  });

  it("rejects future-skewed, wrong-secret, tampered, and malformed tokens", () => {
    const state = signLoginState(secret, "nonce1", now);
    expect(verifyLoginState(secret, state, now - 2 * 60_000)).toBe(false);
    expect(verifyLoginState("other-secret", state, now)).toBe(false);
    expect(verifyLoginState(secret, state.slice(0, -1) + "Z", now)).toBe(false);
    expect(verifyLoginState(secret, "not-a-token", now)).toBe(false);
  });
});

describe("buildGoogleLoginUrl", () => {
  it("builds a consent URL with the right params", () => {
    const url = buildGoogleLoginUrl({
      clientId: "cid",
      redirectUri: "https://api.example.com/api/v1/auth/google/callback",
      state: "st",
    });
    expect(url.startsWith("https://accounts.google.com/o/oauth2/v2/auth?")).toBe(true);
    const u = new URL(url);
    expect(u.searchParams.get("client_id")).toBe("cid");
    expect(u.searchParams.get("redirect_uri")).toBe(
      "https://api.example.com/api/v1/auth/google/callback",
    );
    expect(u.searchParams.get("response_type")).toBe("code");
    expect(u.searchParams.get("scope")).toBe("openid email profile");
    expect(u.searchParams.get("state")).toBe("st");
    expect(u.searchParams.get("prompt")).toBe("select_account");
  });
});

describe("pending 2FA token", () => {
  const secret = "test-secret";
  const now = 1_700_000_000_000;

  it("round-trips and returns the userId", () => {
    const t = signPendingTwoFactor(secret, "user_123", now);
    expect(verifyPendingTwoFactor(secret, t, now)).toEqual({ valid: true, userId: "user_123" });
    expect(verifyPendingTwoFactor(secret, t, now + 4 * 60_000).valid).toBe(true);
  });

  it("rejects expired, future-skewed, wrong-secret, and tampered tokens", () => {
    const t = signPendingTwoFactor(secret, "user_123", now);
    expect(verifyPendingTwoFactor(secret, t, now + 6 * 60_000).valid).toBe(false);
    expect(verifyPendingTwoFactor(secret, t, now - 2 * 60_000).valid).toBe(false);
    expect(verifyPendingTwoFactor("other", t, now).valid).toBe(false);
    expect(verifyPendingTwoFactor(secret, t.slice(0, -1) + "Z", now).valid).toBe(false);
    expect(verifyPendingTwoFactor(secret, "garbage", now).valid).toBe(false);
  });

  it("rejects a login-state token (purpose isolation)", () => {
    const loginState = signLoginState(secret, "nonce", now);
    expect(verifyPendingTwoFactor(secret, loginState, now).valid).toBe(false);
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
