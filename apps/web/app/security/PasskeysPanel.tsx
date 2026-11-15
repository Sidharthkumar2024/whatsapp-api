"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Fingerprint, Plus, Trash2 } from "lucide-react";
import { ApiClientError } from "../../src/lib/api";
import { addPasskey, loadPasskeys, passkeyError, passkeysAvailable, renamePasskey, revokePasskey, supportsPasskeys } from "../../src/lib/passkeys";

type Management = Awaited<ReturnType<typeof loadPasskeys>>;
type Action = { kind: "add" } | { kind: "remove" | "rename"; id: string; name: string };

const button = "nx-workspace-button min-h-10";
const field = "nx-workspace-field mt-1 block w-full px-3 py-2";
const formatDate = (date: string) => new Date(date).toLocaleDateString(undefined, {
  year: "numeric", month: "short", day: "numeric",
});

export function PasskeysPanel() {
  const [data, setData] = useState<Management | null>(null);
  const [availability, setAvailability] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setError("");
    try {
      setData(await loadPasskeys());
      setAvailability(true);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 403) return;
      setAvailability(true);
      setError(passkeyError(err, "Unable to load passkeys."));
    }
  }

  useEffect(() => {
    void passkeysAvailable("management").then((available) => {
      if (available) void load();
    }).catch(() => undefined);
  }, []);

  function choose(next: Action | null) {
    setAction(next);
    setName(next?.kind === "rename" ? next.name : "");
    setPassword("");
    setCode("");
    setNeedsCode(false);
    setError("");
    setNotice("");
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!action || busy) return;
    setBusy(true);
    setError("");
    try {
      const proof = { password, code: code.trim() || undefined };
      if (action.kind === "add") {
        const key = await addPasskey(name.trim(), proof);
        setData((current) => current && { ...current, keys: [key, ...current.keys] });
        choose(null);
        setNotice("Passkey added.");
      } else if (action.kind === "rename") {
        const nextName = name.trim();
        await renamePasskey(action.id, nextName);
        setData((current) => current && { ...current, keys: current.keys.map((key) => key.id === action.id ? { ...key, name: nextName } : key) });
        choose(null);
        setNotice("Passkey renamed.");
      } else {
        await revokePasskey(action.id, proof);
        const id = action.id;
        setData((current) => current && { ...current, keys: current.keys.filter((key) => key.id !== id) });
        choose(null);
        setNotice("Passkey removed.");
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "TWO_FACTOR_REQUIRED") setNeedsCode(true);
      setError(passkeyError(err, "Unable to manage the passkey."));
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  if (!availability) return null;
  return (
    <section id="passkeys" aria-labelledby="passkeys-heading" className="mb-4 nx-surface w-full scroll-mt-24 p-6 sm:p-8">
      <div className="flex items-center gap-2">
        <Fingerprint className="h-5 w-5 text-[#34571b]" aria-hidden="true" />
        <h2 id="passkeys-heading" className="font-semibold text-[var(--nx-text)]">Passkeys</h2>
      </div>
      <p className="mt-1 text-sm text-[var(--nx-muted)]">Use your device screen lock or a security key to sign in to Nexa Flow. Your enabled two-factor check still applies.</p>
      {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-[#34571b]">{notice}</p>}
      {!data ? (
        <button type="button" onClick={() => void load()} className={`mt-3 ${button}`}>Retry</button>
      ) : (
        <>
          {data.keys.length ? (
            <ul className="my-4 divide-y divide-[var(--nx-border)] rounded-lg border border-[var(--nx-border)]">
              {data.keys.map((key) => (
                <li key={key.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                  <div>
                    <p className="text-sm font-semibold text-[var(--nx-text)]">{key.name}</p>
                    <p className="text-xs text-[var(--nx-muted)]">Added {formatDate(key.createdAt)} · {key.lastUsedAt ? `Used ${formatDate(key.lastUsedAt)}` : "Never used"}</p>
                  </div>
                  {data.canManage && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" aria-label={`Rename ${key.name}`} disabled={busy} className={button}
                        onClick={() => choose({ kind: "rename", id: key.id, name: key.name })}>Rename</button>
                      <button type="button" aria-label={`Remove ${key.name}`} disabled={busy}
                        className={button} onClick={() => choose({ kind: "remove", id: key.id, name: key.name })}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-[var(--nx-muted)]">You haven’t added a passkey yet.</p>}
          {!data.canManage && <p className="mt-3 text-sm text-[var(--nx-muted)]">Set an account password before managing passkeys.</p>}
          {data.canManage && !action && (
            !supportsPasskeys() ? (
              <p className="mt-3 text-sm text-[var(--nx-muted)]">Open Security in a browser that supports passkeys to add one.</p>
            ) : data.keys.length < data.limit ? (
              <button type="button" className={`mt-3 ${button}`} onClick={() => choose({ kind: "add" })}>
                <Plus className="h-4 w-4" aria-hidden="true" /> Add passkey
              </button>
            ) : <p className="mt-3 text-sm text-[var(--nx-muted)]">Remove a passkey before adding another.</p>
          )}
          {action && (
            <form onSubmit={submit} className="mt-3 space-y-3 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
              <h3 className="text-sm font-semibold text-[var(--nx-text)]">{action.kind === "add" ? "Add a passkey" : action.kind === "rename" ? "Rename passkey" : `Remove ${action.name}`}</h3>
              {action.kind === "remove" && <p className="text-sm text-[var(--nx-muted)]">This passkey will stop working for future sign-ins.</p>}
              {action.kind !== "remove" && (
                <label className="block text-sm font-medium text-[var(--nx-text)]">
                  Passkey name
                  <input autoFocus className={field} placeholder="Work laptop" maxLength={60} required value={name}
                    onChange={(e) => setName(e.target.value)} disabled={busy} />
                </label>
              )}
              {action.kind !== "rename" && (
                <label className="block text-sm font-medium text-[var(--nx-text)]">
                  Current password
                  <input autoFocus={action.kind === "remove"} className={field} type="password" autoComplete="current-password"
                    maxLength={1024} required value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy} />
                </label>
              )}
              {needsCode && (
                <label className="block text-sm font-medium text-[var(--nx-text)]">
                  Verification code
                  <input autoFocus className={field} autoComplete="one-time-code" maxLength={32} required value={code}
                    onChange={(e) => setCode(e.target.value)} disabled={busy} />
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy} className={button}>
                  {busy ? "Checking…" : action.kind === "add" ? "Continue to device" : action.kind === "rename" ? "Save name" : "Confirm removal"}
                </button>
                <button type="button" disabled={busy} className={button} onClick={() => choose(null)}>Cancel</button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
