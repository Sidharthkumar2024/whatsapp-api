import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Tier 4 — verify the 360dialog adapter speaks the Cloud-API-compatible
// wire format. We mock global fetch so the tests run without a live
// 360dialog account.

describe("dialog360Provider", () => {
  const originalFetch = global.fetch;
  const env = process.env;
  const fetchMock = vi.fn();

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env = {
      ...env,
      DIALOG_360_API_KEY: "d360_test_key",
    };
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

  it("sends text via /messages with the D360-API-KEY header and Cloud-API JSON shape", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "d360-123" }] }));

    const { dialog360Provider } = await import("./dialog360");
    const result = await dialog360Provider.sendText({
      phoneNumberId: "ignored-by-360dialog",
      accessToken: "ignored-by-360dialog",
      to: "919999999999",
      body: "Hello there",
    });

    expect(result.providerMessageId).toBe("d360-123");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://waba-v2.360dialog.io/messages");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toMatchObject({
      "D360-API-KEY": "d360_test_key",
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

  it("sends a template with body params in the Cloud-API components shape", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "d360-tpl-1" }] }));

    const { dialog360Provider } = await import("./dialog360");
    await dialog360Provider.sendTemplate({
      phoneNumberId: "n/a",
      accessToken: "n/a",
      to: "919999999999",
      templateName: "appointment_reminder",
      languageCode: "en_US",
      bodyParams: ["Sid", "Friday 3pm"],
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.template).toEqual({
      name: "appointment_reminder",
      language: { code: "en_US" },
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: "Sid" },
            { type: "text", text: "Friday 3pm" },
          ],
        },
      ],
    });
  });

  it("sends interactive buttons (full interface parity with Meta, unlike Gupshup/Twilio)", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "d360-btn-1" }] }));

    const { dialog360Provider } = await import("./dialog360");
    const result = await dialog360Provider.sendButtons({
      phoneNumberId: "n/a",
      accessToken: "n/a",
      to: "919999999999",
      body: "Pick one",
      buttons: [{ id: "yes", title: "Yes" }, { id: "no", title: "No" }],
    });

    expect(result.providerMessageId).toBe("d360-btn-1");
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(init?.body as string);
    expect(body.interactive).toEqual({
      type: "button",
      body: { text: "Pick one" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "yes", title: "Yes" } },
          { type: "reply", reply: { id: "no", title: "No" } },
        ],
      },
    });
  });

  it("throws a clean ApiError on a 360dialog error envelope", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ error: { message: "Invalid recipient" } }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { dialog360Provider } = await import("./dialog360");
    await expect(
      dialog360Provider.sendText({
        phoneNumberId: "n/a",
        accessToken: "n/a",
        to: "bad-number",
        body: "hi",
      }),
    ).rejects.toMatchObject({ statusCode: 400, message: /Invalid recipient/ });
  });

  it("refuses to send when DIALOG_360_API_KEY is missing", async () => {
    delete process.env.DIALOG_360_API_KEY;

    const { dialog360Provider } = await import("./dialog360");
    await expect(
      dialog360Provider.sendText({
        phoneNumberId: "n/a",
        accessToken: "n/a",
        to: "919999999999",
        body: "hi",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: /360dialog adapter is not configured/,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("prefers ctx.config over env vars", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "d360-ctx-1" }] }));
    process.env.DIALOG_360_API_KEY = "d360_env_default";

    const { dialog360Provider } = await import("./dialog360");
    await dialog360Provider.sendText(
      { phoneNumberId: "n/a", accessToken: "n/a", to: "919999999999", body: "tenant creds" },
      { config: { apiKey: "d360_tenant_abc" } },
    );

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toMatchObject({ "D360-API-KEY": "d360_tenant_abc" });
  });

  it("falls through to env when ctx.config is missing required fields", async () => {
    fetchMock.mockResolvedValue(okResponse({ messages: [{ id: "d360-fallback-1" }] }));

    const { dialog360Provider } = await import("./dialog360");
    await dialog360Provider.sendText(
      { phoneNumberId: "n/a", accessToken: "n/a", to: "919999999999", body: "partial ctx" },
      { config: {} },
    );

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toMatchObject({ "D360-API-KEY": "d360_test_key" });
  });
});
