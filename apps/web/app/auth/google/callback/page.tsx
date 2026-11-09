"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthTokens } from "@nexaflow/shared";
import { api } from "../../../../src/lib/api";
import { isPlatformSessionOrigin, navigatePlatform } from "../../../../src/lib/platformOrigins";
import {
  completeGoogleSession,
  consumeGoogleBrowserFlow,
  saveGoogleTwoFactor,
  type GoogleTwoFactor,
} from "../../../../src/lib/googleLogin";

export default function GoogleCallbackPage() {
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const hosted = isPlatformSessionOrigin();
    const ticket = params.get("ticket");
    const isLink = params.get("link") === "1" || new URLSearchParams(window.location.search).get("link") === "1";
    setLinking(isLink);
    window.history.replaceState(null, "", window.location.pathname);

    void (async () => {
      const flow = (hosted || ticket) && consumeGoogleBrowserFlow(isLink ? "link" : "login");
      if (!flow) throw new Error("Your Google sign-in expired. Please try again.");
      const input = { ...(ticket && { ticket }), verifier: flow.verifier };
      const credentials = hosted ? "include" : "same-origin";
      if (isLink) {
        await api.post("/api/v1/auth/google/link/complete", input, { credentials });
        router.replace("/security?google=connected");
        return;
      }
      const result = await api.post<AuthTokens | GoogleTwoFactor>("/api/v1/auth/google/complete", input, { auth: false, credentials });
      if ("pendingToken" in result) {
        saveGoogleTwoFactor(result, flow.billingIntent, flow.inboxRequested);
        router.replace("/login/2fa");
        return;
      }
      navigatePlatform(await completeGoogleSession(result, flow.billingIntent, flow.inboxRequested), router.replace);
    })().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Google sign-in could not be completed.");
    });
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      {error ? (
        <div role="alert" className="max-w-sm rounded-md border border-red-200 bg-red-50 px-4 py-3 text-center text-sm text-red-700">
          {error}{" "}
          <a href={linking ? "/security" : "/login"} className="font-semibold underline">
            {linking ? "Back to Security" : "Back to sign in"}
          </a>
        </div>
      ) : (
        <div role="status" className="text-sm text-slate-500">Completing Google sign-in…</div>
      )}
    </div>
  );
}
