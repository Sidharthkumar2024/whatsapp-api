import { describe, expect, it } from "vitest";
import { requestLogUrl } from "./logger";

describe("request log URL redaction", () => {
  it.each([
    ["/api/v1/auth/google/callback?code=secret&state=secret", "/api/v1/auth/google/callback"],
    ["/api/v1/auth/google/start/?challenge=secret", "/api/v1/auth/google/start/"],
    ["/api/v1/integrations/oauth/shopify/callback?code=secret&state=secret&hmac=secret", "/api/v1/integrations/oauth/shopify/callback"],
    ["/api/v1/integrations/oauth/google/callback?code=secret&state=secret", "/api/v1/integrations/oauth/google/callback"],
    ["/api/v1/social/meta/oauth/callback?code=secret&state=secret", "/api/v1/social/meta/oauth/callback"],
    ["/api/v1/social/youtube/oauth/callback?code=secret&state=secret&error=secret", "/api/v1/social/youtube/oauth/callback"],
    ["/API/V1/SOCIAL/YOUTUBE/OAUTH/CALLBACK/?code=secret&state=secret", "/API/V1/SOCIAL/YOUTUBE/OAUTH/CALLBACK/"],
    ["/webhooks/leads/secret?name=Asha&phone=secret", "/webhooks/leads/:token"],
    ["/webhooks/whatsapp?hub.verify_token=secret", "/webhooks/whatsapp"],
    ["/webhooks/whatsapp/?hub.verify_token=secret", "/webhooks/whatsapp/"],
    ["/api/v1/instagram/webhook?hub.mode=subscribe&hub.verify_token=secret&hub.challenge=secret", "/api/v1/instagram/webhook"],
    ["/api/v1/facebook/webhook?hub.mode=subscribe&hub.verify_token=secret&hub.challenge=secret", "/api/v1/facebook/webhook"],
    ["/API/V1/INSTAGRAM/WEBHOOK/?%68ub.verify_token=secret&extra=secret", "/API/V1/INSTAGRAM/WEBHOOK/"],
    ["/API/V1/FACEBOOK/WEBHOOK/?hub.verify_token=encoded%3Fsecret&extra=secret", "/API/V1/FACEBOOK/WEBHOOK/"],
    ["/api/v1/campaigns?page=2", "/api/v1/campaigns?page=2"],
  ])("redacts the query on sensitive routes only", (url, expected) => {
    expect(requestLogUrl(url)).toBe(expected);
  });
});
