import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Tier 4 — verify the Twilio adapter speaks Twilio's Programmable
// Messaging API wire format. We mock global fetch so the tests run
// without a live Twilio account.

describe("twilioProvider", () => {
  const originalFetch = global.fetch;
  const env = process.env;
  const fetchMock = vi.fn();

  beforeEach(() => {
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env = {
      ...env,
      TWILIO_ACCOUNT_SID: "ACtest123",
      TWILIO_AUTH_TOKEN: "authtoken_test",
      TWILIO_WHATSAPP_FROM: "+15551234567",
    };
    fetchMock.mockReset();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = env;
  });

  function okResponse(body: Record<string, unknown>): Response {
    return new Response(JSON.stringify(body), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    });
  }

  it("sends text via Messages.json with whatsapp: addresses and Basic auth", async () => {
    fetchMock.mockResolvedValue(okResponse({ sid: "SM123", status: "queued" }));

    const { twilioProvider } = await import("./twilio");
    const result = await twilioProvider.sendText({
      phoneNumberId: "ignored-by-twilio",
      accessToken: "ignored-by-twilio",
      to: "+919999999999",
      body: "Hello there",
    });

    expect(result.providerMessageId).toBe("SM123");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(
      "https://api.twilio.com/2010-04-01/Accounts/ACtest123/Messages.json",
    );
    expect(init?.method).toBe("POST");
    const expectedAuth = `Basic ${Buffer.from("ACtest123:authtoken_test").toString("base64")}`;
    expect(init?.headers).toMatchObject({
      Authorization: expectedAuth,
      "Content-Type": "application/x-www-form-urlencoded",
    });
    const form = new URLSearchParams(init?.body as string);
    expect(form.get("From")).toBe("whatsapp:+15551234567");
    expect(form.get("To")).toBe("whatsapp:+919999999999");
    expect(form.get("Body")).toBe("Hello there");
  });

  it("normalizes a bare E.164-without-plus recipient to whatsapp:+...", async () => {
    fetchMock.mockResolvedValue(okResponse({ sid: "SM124" }));
    const { twilioProvider } = await import("./twilio");
    await twilioProvider.sendText({
      phoneNumberId: "n/a",
      accessToken: "n/a",
      to: "919999999999",
      body: "hi",
    });
    const form = new URLSearchParams(fetchMock.mock.calls[0][1]?.body as string);
    expect(form.get("To")).toBe("whatsapp:+919999999999");
  });

  it("sends a template as ContentSid + positional ContentVariables", async () => {
    fetchMock.mockResolvedValue(okResponse({ sid: "SM-tpl-1" }));

    const { twilioProvider } = await import("./twilio");
    await twilioProvider.sendTemplate({
      phoneNumberId: "n/a",
      accessToken: "n/a",
      to: "919999999999",
      templateName: "HXappointment123",
      bodyParams: ["Sid", "Friday 3pm"],
    });

    const form = new URLSearchParams(fetchMock.mock.calls[0][1]?.body as string);
    expect(form.get("ContentSid")).toBe("HXappointment123");
    expect(JSON.parse(form.get("ContentVariables")!)).toEqual({
      "1": "Sid",
      "2": "Friday 3pm",
    });
  });

  it("sends media via a repeatable MediaUrl field", async () => {
    fetchMock.mockResolvedValue(okResponse({ sid: "SM-media-1" }));

    const { twilioProvider } = await import("./twilio");
    await twilioProvider.sendMedia({
      phoneNumberId: "n/a",
      accessToken: "n/a",
      to: "919999999999",
      mediaType: "image",
      link: "https://example.com/pic.jpg",
      caption: "look at this",
    });

    const form = new URLSearchParams(fetchMock.mock.calls[0][1]?.body as string);
    expect(form.get("MediaUrl")).toBe("https://example.com/pic.jpg");
    expect(form.get("Body")).toBe("look at this");
  });

  it("throws a clean ApiError on a Twilio error response", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ code: 21211, message: "Invalid 'To' Phone Number" }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { twilioProvider } = await import("./twilio");
    await expect(
      twilioProvider.sendText({
        phoneNumberId: "n/a",
        accessToken: "n/a",
        to: "bad",
        body: "hi",
      }),
    ).rejects.toMatchObject({ statusCode: 400, message: /Invalid 'To' Phone Number/ });
  });

  it("refuses to send when Twilio credentials are missing", async () => {
    delete process.env.TWILIO_ACCOUNT_SID;

    const { twilioProvider } = await import("./twilio");
    await expect(
      twilioProvider.sendText({
        phoneNumberId: "n/a",
        accessToken: "n/a",
        to: "919999999999",
        body: "hi",
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: /Twilio adapter is not configured/,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("prefers ctx.config over env vars", async () => {
    fetchMock.mockResolvedValue(okResponse({ sid: "SM-ctx-1" }));

    const { twilioProvider } = await import("./twilio");
    await twilioProvider.sendText(
      { phoneNumberId: "n/a", accessToken: "n/a", to: "919999999999", body: "tenant creds" },
      {
        config: {
          accountSid: "ACtenant",
          authToken: "tenanttoken",
          fromNumber: "+15559998888",
        },
      },
    );

    const [, init] = fetchMock.mock.calls[0];
    const expectedAuth = `Basic ${Buffer.from("ACtenant:tenanttoken").toString("base64")}`;
    expect(init?.headers).toMatchObject({ Authorization: expectedAuth });
    const form = new URLSearchParams(init?.body as string);
    expect(form.get("From")).toBe("whatsapp:+15559998888");
  });

  it("falls through to env when ctx.config is missing required fields", async () => {
    fetchMock.mockResolvedValue(okResponse({ sid: "SM-fallback-1" }));

    const { twilioProvider } = await import("./twilio");
    await twilioProvider.sendText(
      { phoneNumberId: "n/a", accessToken: "n/a", to: "919999999999", body: "partial ctx" },
      { config: { accountSid: "ACpartial" } },
    );

    const form = new URLSearchParams(fetchMock.mock.calls[0][1]?.body as string);
    expect(form.get("From")).toBe("whatsapp:+15551234567"); // env fallback
  });

  it("stub-throws interactive send types rather than guessing a wire format", async () => {
    const { twilioProvider } = await import("./twilio");
    await expect(
      twilioProvider.sendButtons({
        phoneNumberId: "n/a",
        accessToken: "n/a",
        to: "919999999999",
        body: "pick",
        buttons: [{ id: "a", title: "A" }],
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
