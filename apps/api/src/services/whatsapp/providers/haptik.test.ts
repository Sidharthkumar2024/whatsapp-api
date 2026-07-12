import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Tier 4 — verify the Haptik adapter's request-building logic against its
// assumed (lower-confidence, see haptik.ts header comment) wire format.
// We mock global fetch so the tests run without a live Haptik account.

describe("haptikProvider", () => {
  const originalFetch = global.fetch;
  const env = process.env;
  const fetchMock = vi.fn();

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env = {
      ...env,
      HAPTIK_API_KEY: "haptik_test_key",
      HAPTIK_API_BASE_URL: "https://api.haptik.example/v1",
    };
    delete process.env.HAPTIK_AUTH_HEADER;
    fetchMock.mockReset();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = env;
  });

  function okResponse(body: Record<string, unknown>): Response {
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  it("sends text to {baseUrl}/messages with a Bearer Authorization header by default", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "hap-123" }] }));

    const { haptikProvider } = await import("./haptik");
    const result = await haptikProvider.sendText({
      phoneNumberId: "ignored-by-haptik",
      accessToken: "ignored-by-haptik",
      to: "919999999999",
      body: "Hello there",
    });

    expect(result.providerMessageId).toBe("hap-123");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.haptik.example/v1/messages");
    expect(init?.headers).toMatchObject({
      Authorization: "Bearer haptik_test_key",
      "Content-Type": "application/json",
    });
    const body = JSON.parse(init?.body as string);
    expect(body).toEqual({
      messaging_product: "whatsapp",
      to: "919999999999",
      type: "text",
      text: { body: "Hello there" },
    });
  });

  it("uses a custom auth header name when configured (not Authorization/Bearer)", async () => {
    process.env.HAPTIK_AUTH_HEADER = "X-API-Key";
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "hap-124" }] }));

    const { haptikProvider } = await import("./haptik");
    await haptikProvider.sendText({
      phoneNumberId: "n/a",
      accessToken: "n/a",
      to: "919999999999",
      body: "hi",
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toMatchObject({ "X-API-Key": "haptik_test_key" });
  });

  it("sends a template with body params in the Cloud-API-shaped components array", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "hap-tpl-1" }] }));

    const { haptikProvider } = await import("./haptik");
    await haptikProvider.sendTemplate({
      phoneNumberId: "n/a",
      accessToken: "n/a",
      to: "919999999999",
      templateName: "appointment_reminder",
      languageCode: "en_US",
      bodyParams: ["Sid"],
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(body.template).toEqual({
      name: "appointment_reminder",
      language: { code: "en_US" },
      components: [{ type: "body", parameters: [{ type: "text", text: "Sid" }] }],
    });
  });

  it("throws a clean ApiError on a Haptik error envelope", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Invalid recipient" } }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { haptikProvider } = await import("./haptik");
    await expect(
      haptikProvider.sendText({
        phoneNumberId: "n/a",
        accessToken: "n/a",
        to: "bad",
        body: "hi",
      }),
    ).rejects.toMatchObject({ statusCode: 400, message: /Invalid recipient/ });
  });

  it("refuses to send when Haptik credentials are missing", async () => {
    delete process.env.HAPTIK_API_KEY;
    delete process.env.HAPTIK_API_BASE_URL;

    const { haptikProvider } = await import("./haptik");
    await expect(
      haptikProvider.sendText({
        phoneNumberId: "n/a",
        accessToken: "n/a",
        to: "919999999999",
        body: "hi",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: /Haptik adapter is not configured/,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("prefers ctx.config over env vars", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "hap-ctx-1" }] }));

    const { haptikProvider } = await import("./haptik");
    await haptikProvider.sendText(
      { phoneNumberId: "n/a", accessToken: "n/a", to: "919999999999", body: "tenant creds" },
      { config: { apiKey: "hap_tenant_abc", baseUrl: "https://tenant.haptik.example" } },
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://tenant.haptik.example/messages");
    expect(init?.headers).toMatchObject({ Authorization: "Bearer hap_tenant_abc" });
  });

  it("falls through to env when ctx.config is missing the api key", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "hap-fallback-1" }] }));

    const { haptikProvider } = await import("./haptik");
    await haptikProvider.sendText(
      { phoneNumberId: "n/a", accessToken: "n/a", to: "919999999999", body: "partial ctx" },
      { config: { baseUrl: "https://tenant.haptik.example" } },
    );

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toMatchObject({ Authorization: "Bearer haptik_test_key" });
  });

  it("stub-throws interactive send types rather than guessing a wire format", async () => {
    const { haptikProvider } = await import("./haptik");
    await expect(
      haptikProvider.sendList({
        phoneNumberId: "n/a",
        accessToken: "n/a",
        to: "919999999999",
        body: "pick",
        buttonLabel: "Choose",
        rows: [{ id: "a", title: "A" }],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
