import { describe, expect, it } from "vitest";
import {
  buildGoogleAdsAuthorizationUrl,
  buildMetaAdsAuthorizationUrl,
} from "./adsOAuth.service";

describe("ads OAuth authorization URLs", () => {
  it("binds Meta Ads authorization to state and required scopes", () => {
    const url = new URL(buildMetaAdsAuthorizationUrl({
      appId: "app-1",
      redirectUri: "https://api.example.com/meta/callback",
      state: "state-1",
    }));
    expect(url.searchParams.get("client_id")).toBe("app-1");
    expect(url.searchParams.get("state")).toBe("state-1");
    expect(url.searchParams.get("scope")).toContain("ads_management");
    expect(url.searchParams.get("scope")).toContain("leads_retrieval");
  });

  it("uses PKCE and offline consent for Google Ads", () => {
    const url = new URL(buildGoogleAdsAuthorizationUrl({
      clientId: "google-1",
      redirectUri: "https://api.example.com/google/callback",
      state: "state-2",
      codeChallenge: "challenge-2",
    }));
    expect(url.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/adwords");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe("challenge-2");
  });
});
