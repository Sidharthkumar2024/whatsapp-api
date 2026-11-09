import { describe, expect, it, vi } from "vitest";
import { launchMetaEmbeddedSignup } from "./metaEmbeddedSignup";

type SignupSdk = Parameters<typeof launchMetaEmbeddedSignup>[0];
type LoginCallback = Parameters<SignupSdk["login"]>[0];

function startSignup() {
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
  const login = vi.fn((_callback: LoginCallback, _options: Parameters<SignupSdk["login"]>[1]) => {});
  const sdk = { init: vi.fn(), login };
  const result = launchMetaEmbeddedSignup(sdk, "configuration-123", controller.signal, browser);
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
    expect(signup.browser.clearTimeout).toHaveBeenCalledOnce();
    expect(signup.options).toEqual({
      config_id: "configuration-123",
      auth_type: "rerequest",
      response_type: "code",
      override_default_response_type: true,
      extras: { setup: {} },
    });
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
});
