import { afterEach, describe, expect, it, vi } from "vitest";
import { launchMetaEmbeddedSignup } from "./metaEmbeddedSignup";

type SignupSdk = Parameters<typeof launchMetaEmbeddedSignup>[0];
type LoginCallback = Parameters<SignupSdk["login"]>[0];

function startSignup(waiting?: () => void, throws = false) {
  const events = new EventTarget();
  const browser = {
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: vi.fn(events.removeEventListener.bind(events)),
    setTimeout: windowTimeout,
    clearTimeout: vi.fn((timeout: number) => clearTimeout(timeout)),
  };
  function windowTimeout(callback: () => void, duration: number) {
    return Number(setTimeout(callback, duration));
  }

  const controller = new AbortController();
  const login = vi.fn((_callback: LoginCallback, _options: Parameters<SignupSdk["login"]>[1]) => {
    if (throws) throw new Error("provider-internal-error");
  });
  const sdk = { init: vi.fn(), login };
  const result = launchMetaEmbeddedSignup(sdk, "configuration-123", controller.signal, browser, waiting);
  const [callback, options] = login.mock.calls[0];

  return {
    browser,
    controller,
    result,
    options,
    callback,
    send(origin: string, data: unknown) {
      events.dispatchEvent(new MessageEvent("message", { origin, data }));
    },
  };
}

describe("Meta Embedded Signup", () => {
  afterEach(() => vi.useRealTimers());
  const assets = {
    type: "WA_EMBEDDED_SIGNUP",
    event: "FINISH",
    data: { waba_id: "123", phone_number_id: "456" },
  };

  it("waits for the trusted asset event when the OAuth code arrives first", async () => {
    const signup = startSignup();
    signup.callback({ authResponse: { code: "oauth-code" } });
    signup.send("https://web.facebook.com.evil.test", { ...assets, data: { waba_id: "111", phone_number_id: "222" } });
    signup.send("https://web.facebook.com", JSON.stringify(assets));

    await expect(signup.result).resolves.toEqual({ code: "oauth-code", wabaId: "123", phoneNumberId: "456" });
    expect(signup.browser.removeEventListener).toHaveBeenCalledOnce();
    expect(signup.browser.clearTimeout).toHaveBeenCalledTimes(2);
    expect(signup.options).toEqual({
      config_id: "configuration-123",
      auth_type: "rerequest",
      response_type: "code",
      override_default_response_type: true,
      extras: { setup: {} },
    });
  });

  it.each(["https://business.facebook.com", "https://m.facebook.com", "https://facebook.com"])("accepts the result from %s", async (origin) => {
    const signup = startSignup();
    signup.send(origin, assets);
    signup.callback({ authResponse: { code: "oauth-code" } });
    await expect(signup.result).resolves.toMatchObject({ phoneNumberId: "456" });
  });

  it("ignores lookalike and insecure origins", async () => {
    const signup = startSignup();
    for (const origin of ["https://evilfacebook.com", "https://facebook.com.evil.test", "http://www.facebook.com"]) signup.send(origin, { ...assets, data: { waba_id: "1", phone_number_id: "2" } });
    signup.send("https://business.facebook.com", assets);
    signup.callback({ authResponse: { code: "oauth-code" } });
    await expect(signup.result).resolves.toMatchObject({ wabaId: "123", phoneNumberId: "456" });
  });

  it("explains an account without a phone number", async () => {
    const signup = startSignup();
    signup.send("https://www.facebook.com", { ...assets, event: "FINISH_ONLY_WABA" });
    await expect(signup.result).rejects.toThrow(/without a phone number/);
  });

  it.each([[{ waba_id: "123" }, {}], [{ waba_id: "123", phone_number_id: "456" }, { phoneNumberId: "456" }]])("accepts a number kept in the Business app (%j)", async (data, phone) => {
    const signup = startSignup();
    signup.send("https://www.facebook.com", { ...assets, data, event: "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" });
    signup.callback({ authResponse: { code: "oauth-code" } });
    await expect(signup.result).resolves.toEqual({ code: "oauth-code", wabaId: "123", businessApp: true, ...phone });
  });

  it("waits for the OAuth code when Meta returns the assets first", async () => {
    const signup = startSignup();
    signup.send("https://www.facebook.com", { ...assets, data: { ...assets.data, business_id: "789" } });
    signup.callback({ authResponse: { code: "oauth-code" } });

    await expect(signup.result).resolves.toEqual({
      code: "oauth-code", wabaId: "123", phoneNumberId: "456", businessId: "789",
    });
  });

  it("cleans up when Meta reports cancellation", async () => {
    const signup = startSignup();
    signup.send("https://www.facebook.com", { type: "WA_EMBEDDED_SIGNUP", event: "CANCEL" });

    await expect(signup.result).rejects.toThrow(/cancelled/i);
    expect(signup.browser.removeEventListener).toHaveBeenCalledOnce();
  });

  it("cleans up when the customer leaves the page during setup", async () => {
    const signup = startSignup();
    signup.controller.abort();

    await expect(signup.result).rejects.toMatchObject({ name: "AbortError" });
    expect(signup.browser.removeEventListener).toHaveBeenCalledOnce();
  });

  it("offers recovery for an unacknowledged popup without assuming it was blocked", async () => {
    vi.useFakeTimers();
    const waiting = vi.fn();
    const signup = startSignup(waiting);
    const rejected = expect(signup.result).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(8_000);
    expect(waiting).toHaveBeenCalledOnce();
    signup.controller.abort();
    await rejected;
    signup.callback({ authResponse: { code: "late-code" } });
    signup.send("https://www.facebook.com", assets);
    expect(signup.browser.removeEventListener).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sanitizes synchronous SDK launch failures and removes both timers", async () => {
    const signup = startSignup(undefined, true);
    await expect(signup.result).rejects.toThrow("Meta sign-in could not open. Allow pop-ups for this site, then try again.");
    expect(signup.browser.removeEventListener).toHaveBeenCalledOnce();
    expect(signup.browser.clearTimeout).toHaveBeenCalledTimes(2);
  });

  it("expires an unfinished attempt and ignores subsequent Meta messages", async () => {
    vi.useFakeTimers();
    const signup = startSignup();
    const rejected = expect(signup.result).rejects.toThrow("Meta signup timed out");
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
    await rejected;
    signup.send("https://www.facebook.com", assets);
    signup.callback({ authResponse: { code: "late-code" } });
    expect(vi.getTimerCount()).toBe(0);
  });
});
