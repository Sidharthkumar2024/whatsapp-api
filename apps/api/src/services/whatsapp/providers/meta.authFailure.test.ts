import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { metaProvider } from "./meta";
import { isRetryableSendError } from "../retry";

const args = { phoneNumberId: "fixture-phone", accessToken: "synthetic-meta-secret", to: "15550000001" };
const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
const sends = {
  text: () => metaProvider.sendText({ ...args, body: "Test reply" }),
  template: () => metaProvider.sendTemplate({ ...args, templateName: "fixture_template", languageCode: "en_US" }),
  location: () => metaProvider.sendLocation({ ...args, latitude: 28.6, longitude: 77.2 }),
};

describe.each(Object.entries(sends))("Meta credential boundary: %s", (_label, send) => {
  it.each([
    { status: 401, code: 0 },
    { status: 403, code: 10 },
    { status: 400, code: 190 },
    { status: 400, code: 102 },
  ])("reports upstream $status/code $code as a connection failure, not an app-session rejection", async ({ status, code }) => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code, message: "Authentication Error synthetic-meta-secret" } }), { status }));
    const error = await send().catch(e => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: ErrorCodes.BAD_REQUEST, statusCode: 502 });
    expect(error.message).toMatch(/WhatsApp.*connection|connection.*WhatsApp/i);
    expect(error.message).toMatch(/settings/i);
    expect(error.message).not.toContain(args.accessToken);
    expect(isRetryableSendError(error)).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("preserves accepted sends and the provider message ID", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: "wamid.fixture" }] }), { status: 200 }));
    await expect(send()).resolves.toMatchObject({ providerMessageId: "wamid.fixture" });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

it.each([400, 429, 503])("preserves non-authentication provider status %s and its retry policy", async status => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code: 12345, message: "Provider rejected request" } }), { status }));
  const error = await sends.text().catch(e => e);
  expect(error).toMatchObject({ code: ErrorCodes.BAD_REQUEST, statusCode: status, message: "Provider rejected request" });
  expect(isRetryableSendError(error)).toBe(status === 429 || status === 503);
});

it.each([401, 403])("handles an unreadable authentication response %s without forwarding app authentication status", async status => {
  fetchMock.mockResolvedValue(new Response("upstream unavailable", { status }));
  await expect(sends.text()).rejects.toMatchObject({ code: ErrorCodes.BAD_REQUEST, statusCode: 502 });
});
