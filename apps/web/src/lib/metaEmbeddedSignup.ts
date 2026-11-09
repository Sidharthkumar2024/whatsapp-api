export interface EmbeddedSignupConfig {
  appId: string;
  configId: string;
}

interface EmbeddedSignupAssets {
  businessId?: string;
  wabaId: string;
  phoneNumberId: string;
}

interface FbSdk {
  init(options: { appId: string; version: string }): void;
  login(
    callback: (response?: { authResponse?: { code?: string } }) => void,
    options: {
      config_id: string;
      auth_type: "rerequest";
      response_type: "code";
      override_default_response_type: true;
      extras: { setup: Record<string, never> };
    },
  ): void;
}

declare global {
  interface Window {
    FB?: FbSdk;
  }
}

const META_SIGNUP_ORIGINS = new Set([
  "https://www.facebook.com",
  "https://web.facebook.com",
]);
const SIGNUP_TIMEOUT_MS = 15 * 60 * 1000;
let sdkLoad: Promise<FbSdk> | undefined;

export async function loadMetaSignupSdk(appId: string) {
  if (!window.FB && !sdkLoad) {
    sdkLoad = new Promise<FbSdk>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://connect.facebook.net/en_US/sdk.js";
      script.async = true;

      const fail = () => {
        window.clearTimeout(timeout);
        script.remove();
        reject(new Error("Meta sign-in could not load. Try again."));
      };
      const timeout = window.setTimeout(fail, 15_000);
      script.onload = () => {
        if (!window.FB) return fail();
        window.clearTimeout(timeout);
        resolve(window.FB);
      };
      script.onerror = fail;
      document.head.appendChild(script);
    }).catch((error: unknown) => {
      sdkLoad = undefined;
      throw error;
    });
  }

  const sdk = window.FB ?? (await sdkLoad);
  if (!sdk) throw new Error("Meta sign-in is unavailable.");
  sdk.init({ appId, version: "v25.0" });
  return sdk;
}

export function launchMetaEmbeddedSignup(
  sdk: FbSdk,
  configId: string,
  signal: AbortSignal,
  browser: Pick<Window, "addEventListener" | "removeEventListener" | "setTimeout" | "clearTimeout"> = window,
): Promise<EmbeddedSignupAssets & { code: string }> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    let assets: EmbeddedSignupAssets | undefined;
    let code: string | undefined;
    let settled = false;

    const finish = () => {
      if (assets && code && cleanup()) {
        resolve({ ...assets, code });
      }
    };
    const fail = (error: unknown) => {
      if (cleanup()) reject(error);
    };
    const abort = () => fail(signal.reason);
    const onMessage = (event: MessageEvent) => {
      if (!META_SIGNUP_ORIGINS.has(event.origin)) return;
      let message;
      try {
        message = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (message?.type !== "WA_EMBEDDED_SIGNUP") return;

      switch (message.event) {
        case "FINISH": {
          const { business_id, waba_id, phone_number_id } = message.data ?? {};
          if (typeof waba_id !== "string" || !waba_id || typeof phone_number_id !== "string" || !phone_number_id) {
            return fail(new Error("Meta did not return the WhatsApp account and phone number. Try again."));
          }
          assets = {
            ...(typeof business_id === "string" && business_id ? { businessId: business_id } : {}),
            wabaId: waba_id,
            phoneNumberId: phone_number_id,
          };
          finish();
          break;
        }
        case "CANCEL":
          fail(new Error("WhatsApp setup was cancelled. You can start it again."));
          break;
        case "ERROR":
          fail(new Error("Meta could not complete WhatsApp setup. Try again."));
          break;
        case "FINISH_ONLY_WABA":
        case "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING":
          fail(new Error("Choose the new-number setup in Meta to connect a phone number here."));
          break;
      }
    };

    const timeout = browser.setTimeout(
      () => fail(new Error("Meta signup timed out. Try again.")),
      SIGNUP_TIMEOUT_MS,
    );
    const cleanup = () => {
      if (settled) return false;
      settled = true;
      browser.clearTimeout(timeout);
      browser.removeEventListener("message", onMessage);
      signal.removeEventListener("abort", abort);
      return true;
    };

    browser.addEventListener("message", onMessage);
    signal.addEventListener("abort", abort, { once: true });

    try {
      sdk.login(
        (response) => {
          code = response?.authResponse?.code;
          if (!code) return fail(new Error("Meta sign-in closed without authorizing the connection."));
          finish();
        },
        {
          config_id: configId,
          auth_type: "rerequest",
          response_type: "code",
          override_default_response_type: true,
          extras: { setup: {} },
        },
      );
    } catch (error) {
      fail(error);
    }
  });
}
