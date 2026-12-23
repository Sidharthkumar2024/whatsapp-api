export interface EmbeddedSignupConfig {
  appId: string;
  configId: string;
}

interface EmbeddedSignupAssets {
  businessId?: string;
  wabaId: string;
  /** Missing when Meta reports only the account of a Business app number. */
  phoneNumberId?: string;
  businessApp?: true;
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
      extras: { setup: Record<string, never>; featureType?: "whatsapp_business_app_onboarding"; sessionInfoVersion?: "3" };
    },
  ): void;
}

declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

/** Meta posts the result from any facebook.com host (www, web, business, mobile). */
function isMetaSignupOrigin(origin: string) {
  return /^https:\/\/(?:[a-z0-9-]+\.)*facebook\.com$/.test(origin);
}
const SIGNUP_TIMEOUT_MS = 15 * 60 * 1000;
let sdkLoad: Promise<FbSdk> | undefined;
let initializedSdk: FbSdk | undefined;
let initializedAppId: string | undefined;

function readyMetaSdk(): FbSdk | undefined {
  const sdk = window.FB;
  // sdk.js first installs a queued stub and loads the real SDK separately.
  // Capturing that stub would keep login queued even after window.FB changes.
  return sdk && !Object.prototype.hasOwnProperty.call(sdk, "__buffer") &&
    typeof sdk.init === "function" && typeof sdk.login === "function" ? sdk : undefined;
}

export async function loadMetaSignupSdk(appId: string) {
  let sdk = readyMetaSdk();
  if (!sdk) {
    sdkLoad ??= new Promise<FbSdk>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://connect.facebook.net/en_US/sdk.js";
      script.async = true;
      const previous = window.fbAsyncInit;
      let settled = false;
      const cleanup = () => {
        window.clearTimeout(timeout);
        script.onload = null;
        script.onerror = null;
        if (window.fbAsyncInit === onReady) {
          if (previous) window.fbAsyncInit = previous;
          else delete window.fbAsyncInit;
        }
      };
      const fail = () => {
        if (settled) return;
        settled = true;
        cleanup();
        script.remove();
        // A failed bootstrap must not prevent its replacement from loading.
        if (window.FB && Object.prototype.hasOwnProperty.call(window.FB, "__buffer")) delete window.FB;
        reject(new Error("Meta sign-in could not load. Try again."));
      };
      const resolveReady = () => {
        const current = readyMetaSdk();
        if (settled || !current) return;
        settled = true;
        cleanup();
        resolve(current);
      };
      const onReady = () => {
        try { previous?.(); }
        finally { resolveReady(); }
      };
      const timeout = window.setTimeout(fail, 15_000);
      window.fbAsyncInit = onReady;
      // Also accepts an already-real SDK supplied by another script/test.
      // Bootstrap onload alone is deliberately not sufficient.
      script.onload = resolveReady;
      script.onerror = fail;
      document.head.appendChild(script);
    }).catch((error: unknown) => {
      sdkLoad = undefined;
      throw error;
    });
    sdk = await sdkLoad;
  }
  if (initializedSdk === sdk && initializedAppId && initializedAppId !== appId) {
    throw new Error("The Meta app configuration changed. Reload this page before connecting.");
  }
  if (initializedSdk !== sdk) {
    sdk.init({ appId, version: "v25.0" });
    initializedSdk = sdk;
    initializedAppId = appId;
  }
  return sdk;
}

export function launchMetaEmbeddedSignup(
  sdk: FbSdk,
  configId: string,
  signal: AbortSignal,
  browser: Pick<Window, "addEventListener" | "removeEventListener" | "setTimeout" | "clearTimeout"> = window,
  onWaiting?: () => void,
  /** Offer the steps that keep the number in the WhatsApp Business app. */
  businessApp = false,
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
      if (!isMetaSignupOrigin(event.origin)) return;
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
          fail(new Error("Meta saved the WhatsApp account without a phone number. Start again and finish the add phone number step."));
          break;
        case "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING": {
          const { business_id, waba_id, phone_number_id } = message.data ?? {};
          if (typeof waba_id !== "string" || !waba_id) return fail(new Error("Meta did not return the WhatsApp account. Try again."));
          assets = {
            ...(typeof business_id === "string" && business_id ? { businessId: business_id } : {}),
            wabaId: waba_id,
            ...(typeof phone_number_id === "string" && phone_number_id ? { phoneNumberId: phone_number_id } : {}),
            businessApp: true,
          };
          finish();
          break;
        }
      }
    };

    const timeout = browser.setTimeout(
      () => fail(new Error("Meta signup timed out. Try again.")),
      SIGNUP_TIMEOUT_MS,
    );
    // Meta has no reliable popup-open acknowledgement. Offer recovery without
    // claiming the browser blocked it or cancelling a legitimate signup window.
    const waiting = browser.setTimeout(() => { if (!settled) onWaiting?.(); }, 8_000);
    const cleanup = () => {
      if (settled) return false;
      settled = true;
      browser.clearTimeout(timeout);
      browser.clearTimeout(waiting);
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
          extras: businessApp
            ? { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" }
            : { setup: {} },
        },
      );
    } catch {
      fail(new Error("Meta sign-in could not open. Allow pop-ups for this site, then try again."));
    }
  });
}
