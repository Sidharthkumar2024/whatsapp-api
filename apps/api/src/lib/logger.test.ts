import { describe, expect, it } from "vitest";
import { requestLogUrl } from "./logger";

describe("request log URL redaction", () => {
  it.each([
    ["/api/v1/auth/google/callback?code=secret&state=secret", "/api/v1/auth/google/callback"],
    ["/api/v1/auth/google/start/?challenge=secret", "/api/v1/auth/google/start/"],
    ["/webhooks/whatsapp?hub.verify_token=secret", "/webhooks/whatsapp"],
    ["/webhooks/whatsapp/?hub.verify_token=secret", "/webhooks/whatsapp/"],
    ["/api/v1/campaigns?page=2", "/api/v1/campaigns?page=2"],
  ])("redacts the query on sensitive routes only", (url, expected) => {
    expect(requestLogUrl(url)).toBe(expected);
  });
});
