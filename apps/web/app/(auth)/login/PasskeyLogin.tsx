"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Fingerprint } from "lucide-react";
import { ApiClientError, assertBrowserSessionCurrent, type BrowserSessionSnapshot } from "../../../src/lib/api";
import {
  beginPasskeySignIn, passkeyError, passkeysAvailable, resendPasskeyFactor, verifyPasskeyFactor,
  type PasskeyFactor,
} from "../../../src/lib/passkeys";
import type { AuthTokens } from "@nexaflow/shared";

export function PasskeyLogin({
  disabled, showDivider, onBusy, onSignIn,
}: {
  disabled: boolean;
  showDivider: boolean;
  onBusy: (busy: boolean) => void;
  onSignIn: (tokens: AuthTokens, session: BrowserSessionSnapshot) => Promise<void>;
}) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [factor, setFactor] = useState<PasskeyFactor | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let mounted = true;
    void passkeysAvailable("login").then(enabled => {
      if (mounted) setAvailable(enabled);
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, []);

  async function run(action: () => Promise<void>) {
    if (disabled || busy) return;
    setError("");
    setNotice("");
    setBusy(true);
    onBusy(true);
    try {
      await action();
    } catch (err) {
      setError(passkeyError(err, "Unable to sign in with your passkey."));
      if (err instanceof ApiClientError && err.code === "INVALID_CREDENTIALS") setFactor(null);
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  function signIn() {
    return run(async () => {
      const result = await beginPasskeySignIn();
      assertBrowserSessionCurrent(result.session);
      if ("tokens" in result) await onSignIn(result.tokens, result.session);
      else {
        setCode("");
        setFactor(result);
      }
    });
  }

  function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!factor) return;
    void run(async () => {
      const tokens = await verifyPasskeyFactor(factor, code.trim());
      assertBrowserSessionCurrent(factor.session);
      await onSignIn(tokens, factor.session);
    });
  }

  if (!available) return null;
  return (
    <div className="mt-3 space-y-2">
      {showDivider && (
        <div aria-hidden="true" className="my-4 flex items-center gap-3 text-xs font-semibold uppercase tracking-wide text-[#596957]">
          <span className="h-px flex-1 bg-slate-200" />or<span className="h-px flex-1 bg-slate-200" />
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-[#34571b]">{notice}</p>}
      {factor ? (
        <form onSubmit={verify} className="space-y-2 rounded-xl border border-[#ccd9c5] p-3">
          <label htmlFor="passkey-factor" className="block text-sm font-semibold">
            {factor.method === "EMAIL" ? "Email verification code" : "Authenticator code"}
          </label>
          <p id="passkey-factor-help" className="text-xs text-slate-600">You can also enter a recovery code.</p>
          <input autoFocus id="passkey-factor" aria-describedby="passkey-factor-help" autoComplete="one-time-code" required maxLength={32}
            value={code} onChange={(e) => setCode(e.target.value)} className="min-h-11 w-full px-3 py-2" />
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy || disabled} className="min-h-11 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
              {busy ? "Verifying…" : "Verify and sign in"}
            </button>
            {factor.method === "EMAIL" && (
              <button type="button" disabled={busy || disabled} onClick={() => void run(async () => {
                await resendPasskeyFactor(factor);
                setNotice("A new verification code was sent.");
              })} className="min-h-11 text-sm font-semibold text-[#34571b]">Resend code</button>
            )}
            <button type="button" disabled={busy} onClick={() => {
              setFactor(null);
              setCode("");
              setError("");
              setNotice("");
            }} className="min-h-11 text-sm font-semibold text-slate-600">Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" disabled={busy || disabled} onClick={() => void signIn()}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#80937b] bg-white px-4 py-2.5 text-sm font-semibold text-[#39483a] hover:bg-[#f5f8ef] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] disabled:opacity-60">
          <Fingerprint className="size-5 shrink-0" aria-hidden="true" />
          {busy ? "Checking passkey…" : "Sign in with a passkey"}
        </button>
      )}
    </div>
  );
}
