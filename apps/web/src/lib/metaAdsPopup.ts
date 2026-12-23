export type MetaAdsOutcome = "success" | "error" | "choose" | "no-accounts" | "closed";

/** Only a trusted Meta authorization URL may navigate the reserved popup. */
export function metaAdsAuthorizationUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "https:" || !["www.facebook.com", "facebook.com"].includes(url.hostname) || url.username || url.password || url.port || !/^\/v\d+\.\d+\/dialog\/oauth\/?$/.test(url.pathname)) throw new Error("Meta returned an invalid sign-in destination. Try again.");
  return url.href;
}

/** Observe only the owned popup and an exact same-origin return route. */
export function waitForMetaAdsPopup(popup: Window, origin: string, signal: AbortSignal): Promise<MetaAdsOutcome> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = Date.now() + 10 * 60_000;
    const finish = (outcome?: MetaAdsOutcome, error?: Error) => {
      clearTimeout(timer); signal.removeEventListener("abort", cancel);
      if (error) reject(error); else resolve(outcome!);
    };
    const cancel = () => finish(undefined, new Error("Meta sign-in was stopped. Refresh the connection to check whether authorization completed."));
    const check = () => {
      if (signal.aborted) { cancel(); return; }
      if (popup.closed) { finish("closed"); return; }
      try {
        const url = new URL(popup.location.href);
        if (url.origin === origin && url.pathname === "/meta-ads") {
          const outcome = url.searchParams.get("oauth");
          if (outcome === "success" || outcome === "error" || outcome === "choose" || outcome === "no-accounts") { finish(outcome); return; }
        }
      } catch { /* Cross-origin Meta window: wait for the verified return. */ }
      if (Date.now() >= deadline) { finish(undefined, new Error("Meta sign-in timed out. Check the saved connection before trying again.")); return; }
      timer = setTimeout(check, 350);
    };
    signal.addEventListener("abort", cancel, { once: true });
    check();
  });
}
