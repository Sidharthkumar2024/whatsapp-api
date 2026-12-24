"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiClientError, api, tokenStore } from "../../../src/lib/api";

/** Approval page an AI app opens in the browser (ADR-112). */
interface Asked { clientId: string; redirectUri: string; codeChallenge: string; state?: string; send: boolean }

function readRequest(search: string): Asked | null {
  const q = new URLSearchParams(search);
  const clientId = q.get("client_id"); const redirectUri = q.get("redirect_uri"); const codeChallenge = q.get("code_challenge");
  if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" || !clientId || !redirectUri || !codeChallenge) return null;
  const scope = q.get("scope");
  return { clientId, redirectUri, codeChallenge, state: q.get("state") ?? undefined, send: scope === null || scope.split(" ").includes("send") };
}

export default function ConnectAiAppPage() {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [app, setApp] = useState<{ appName: string; returnsTo: string } | null>(null);
  const [step, setStep] = useState<"loading" | "sign-in" | "approve" | "done" | "stopped">("loading");
  const [error, setError] = useState("");
  const [allowSend, setAllowSend] = useState(false);
  const [busy, setBusy] = useState(false);

  const start = useCallback(async () => {
    setError("");
    const request = readRequest(window.location.search);
    setAsked(request);
    if (!request) { setError("This connection link isn't complete. Start again from your AI app."); setStep("stopped"); return; }
    if (!tokenStore.getAccess()) { setStep("sign-in"); return; }
    try {
      setApp(await api.get(`/api/v1/ai-apps/request?${new URLSearchParams({ clientId: request.clientId, redirectUri: request.redirectUri })}`));
      setStep("approve");
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) { setStep("sign-in"); return; }
      setError(err instanceof ApiClientError && err.status === 403 ? "Only a business admin can connect AI apps, and your plan must include developer tools." : err instanceof ApiClientError ? err.message : "Could not open this request. Try again.");
      setStep("stopped");
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the link from the address bar after mount
  useEffect(() => { void start(); }, [start]);

  async function approve() {
    if (!asked) return;
    setBusy(true); setError("");
    try {
      const { clientId, redirectUri, codeChallenge, state } = asked;
      const { redirectTo } = await api.post<{ redirectTo: string }>("/api/v1/ai-apps/approve", { clientId, redirectUri, codeChallenge, state, scopes: allowSend ? ["read", "send"] : ["read"] });
      setStep("done");
      window.location.assign(redirectTo);
    } catch (err) { setError(err instanceof ApiClientError ? err.message : "Could not connect the app. Try again."); }
    finally { setBusy(false); }
  }
  function refuse() {
    if (!asked || !app) return;
    const back = new URL(asked.redirectUri);
    back.searchParams.set("error", "access_denied");
    if (asked.state !== undefined) back.searchParams.set("state", asked.state);
    window.location.assign(back.toString());
  }

  const primary = "nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4";
  const plain = "nx-workspace-button min-h-10 rounded-xl px-4";
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--nx-bg)] p-4">
      <div className="w-full max-w-md rounded-2xl border border-[var(--nx-border)] bg-white p-6 text-slate-950 [--nx-border:#e2e8f0] [--nx-muted:#475569] [--nx-surface:#fff] [--nx-text:#020617]">
        <h1 className="break-words text-xl font-semibold">{app ? `Connect ${app.appName}?` : "Connect an AI app"}</h1>
        {error && <p role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {step === "loading" && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Checking the request…</p>}
        {step === "sign-in" && (
          <>
            <p className="mt-3 text-sm leading-6 text-[var(--nx-muted)]">Sign in to your business account first. It opens in a new tab; then come back here and continue.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <a href="/login" target="_blank" rel="noreferrer" className={primary}>Open sign-in</a>
              <button type="button" onClick={() => void start()} className={plain}>I&apos;ve signed in</button>
            </div>
          </>
        )}
        {step === "approve" && app && (
          <>
            <p className="mt-3 text-sm leading-6 text-[var(--nx-muted)]">You will return to <strong className="break-all text-[var(--nx-text)]">{app.returnsTo}</strong>. Continue only if you started this yourself.</p>
            <p className="mt-4 text-sm font-semibold">It will be able to see</p>
            <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">Contact names and tags, campaign results, chatbots, templates and wallet credits. Not your chats, email addresses or full phone numbers.</p>
            {asked?.send && (
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--nx-border)] p-3 text-sm">
                <input type="checkbox" checked={allowSend} onChange={(event) => setAllowSend(event.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0b8560]" />
                <span><strong className="block">Also let it send messages</strong><span className="text-[var(--nx-muted)]">Approved templates only, one person at a time, up to 25 a day. Each message costs the usual rate. Keep your AI app&apos;s own confirmation switched on.</span></span>
              </label>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void approve()} className={primary}>{busy ? "Connecting…" : "Connect"}</button>
              <button type="button" disabled={busy} onClick={refuse} className={plain}>Cancel</button>
            </div>
          </>
        )}
        {step === "done" && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Connected. Returning to your AI app…</p>}
      </div>
    </main>
  );
}
