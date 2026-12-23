"use client";

// AI command bar (ADR-094): a floating "Draft with AI" bar on console screens
// (⌘J / Ctrl+J). It drafts a broadcast, a quick reply or a template body via
// POST /api/v1/ai/command; nothing is sent or saved. The buttons open the
// matching editor already filled in (aiDraftHandoff); the user still reviews
// and saves there. A chatbot request only creates an inactive draft flow when
// the user clicks "Create draft chatbot".

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Copy, Loader2, Sparkles, X } from "lucide-react";
import { api, ApiClientError } from "../lib/api";
import { handOffAiDraft, templateFromBroadcast } from "../lib/aiDraftHandoff";

type Kind = "auto" | "broadcast" | "quick_reply" | "template";
type Result =
  | { kind: "broadcast"; draft: { title: string; message: string; audienceHint: string } }
  | { kind: "quick_reply"; draft: { shortcut: string; title: string; body: string } }
  | { kind: "template"; draft: { name: string; category: string; body: string; examples: string[] } }
  | { kind: "flow"; prompt: string };

const KINDS: Array<[Kind, string]> = [["auto", "Auto"], ["broadcast", "Broadcast"], ["quick_reply", "Quick reply"], ["template", "Template"]];
const SUGGESTIONS = ["Diwali offer: 20% off all services this weekend", "Quick reply for when someone asks about parking", "Build a chatbot that books appointments"];
/** Dispatch with the request as `detail` to open the panel and draft it. */
export const AI_DRAFT_EVENT = "nx-ai-draft";
const HIDE_KEY = "nx_ai_bar_hidden";

function readHidden() {
  try { return window.localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; }
}
function writeHidden(value: boolean) {
  try { window.localStorage.setItem(HIDE_KEY, value ? "1" : "0"); } catch { /* storage blocked: applies to this page only */ }
}

function errorText(e: unknown) {
  if (!(e instanceof ApiClientError)) return "Could not reach the AI service. Try again.";
  if (e.status === 503) return "AI drafting isn't set up for this workspace yet. Ask your admin to add an AI key.";
  if (e.status === 429) return "That's a lot of drafts in a minute. Wait a moment and try again.";
  if (e.status === 403) return "Your role or plan doesn't include this kind of draft.";
  return e.message;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="nx-workspace-button min-h-9 gap-1.5 rounded-lg px-3 text-xs" onClick={async () => {
      try { await navigator.clipboard.writeText(value); setDone(true); } catch { setDone(false); }
    }}>
      {done ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}{done ? "Copied" : label}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--nx-subtle)]">{label}</p>
      <div className="mt-0.5 text-sm text-[var(--nx-text)]">{children}</div>
    </div>
  );
}

export function AiCommandBar() {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [kind, setKind] = useState<Kind>("auto");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [flowId, setFlowId] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => { setHidden(readHidden()); }, []);

  const show = useCallback(() => {
    if (!open) previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setOpen(true);
    requestAnimationFrame(() => input.current?.focus());
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => {
      if (previousFocus.current?.isConnected) previousFocus.current.focus();
      else launcher.current?.focus();
    });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "j") {
        event.preventDefault();
        show();
      } else if (event.key === "Escape" && open) {
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, open, show]);

  async function draft(event?: FormEvent, request = prompt) {
    event?.preventDefault();
    const text = request.trim();
    if (text.length < 5 || busy) return;
    setBusy(true);
    setErr(null);
    setFlowId(null);
    try {
      setResult(await api.post<Result>("/api/v1/ai/command", { prompt: text, kind }));
    } catch (e) {
      setResult(null);
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const latest = useRef({ show, draft });
  useEffect(() => { latest.current = { show, draft }; });
  useEffect(() => {
    const onRequest = (event: Event) => {
      const text = String((event as CustomEvent<unknown>).detail ?? "").slice(0, 1000);
      setPrompt(text);
      latest.current.show();
      void latest.current.draft(undefined, text);
    };
    window.addEventListener(AI_DRAFT_EVENT, onRequest);
    return () => window.removeEventListener(AI_DRAFT_EVENT, onRequest);
  }, []);

  async function createFlow(text: string) {
    setBusy(true);
    setErr(null);
    try {
      const flow = await api.post<{ id: string }>("/api/v1/flows/generate", { prompt: text });
      setFlowId(flow.id);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {!hidden && <div className={`mb-2 flex justify-end ${open ? "invisible" : ""}`} aria-label="AI drafting tools" aria-hidden={open || undefined}>
        <div className="pointer-events-auto inline-flex max-w-full items-center gap-0.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-0.5 shadow-sm">
          <button ref={launcher} type="button" onClick={show} aria-label="Draft with AI" aria-haspopup="dialog" title="Draft with AI (⌘J / Ctrl+J)" className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-console-accent,#16a34a)]">
            <Sparkles aria-hidden="true" className="size-3.5 text-[var(--nx-console-accent,#16a34a)]" />
            AI draft
            <kbd aria-hidden="true" className="hidden rounded border border-[var(--nx-border)] px-1 font-mono text-[9px] text-[var(--nx-subtle)] lg:inline">⌘J</kbd>
          </button>
          <button type="button" aria-label="Hide the AI bar (⌘J still opens it)" title="Hide (⌘J still opens it)" onClick={() => { setHidden(true); writeHidden(true); }}
            className="grid size-7 place-items-center rounded-md text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-console-accent,#16a34a)]">
            <X aria-hidden="true" className="size-3" />
          </button>
        </div>
      </div>}
    {open && <div className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-3 md:bottom-5">
      <section role="dialog" aria-label="Draft with AI" className="pointer-events-auto max-h-[calc(100dvh-7rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 shadow-xl md:max-h-[min(36rem,calc(100dvh-2.5rem))]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm font-bold text-[var(--nx-text)]">
            <Sparkles aria-hidden="true" className="size-4 text-[var(--nx-console-accent,#16a34a)]" />Draft with AI
          </p>
          <div className="flex items-center gap-1">
            {hidden && (
              <button type="button" className="rounded-md px-2 py-1 text-xs font-semibold text-[var(--nx-muted)] hover:text-[var(--nx-text)]" onClick={() => { setHidden(false); writeHidden(false); }}>
                Show bar on screens
              </button>
            )}
            <button type="button" aria-label="Close" onClick={close} className="grid size-8 place-items-center rounded-lg text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-console-accent,#16a34a)]">
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>

        <form onSubmit={draft}>
          <div role="group" aria-label="What to draft" className="mb-2 flex flex-wrap gap-1">
            {KINDS.map(([value, label]) => (
              <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)}
                className={`min-h-8 rounded-full border px-3 text-xs font-semibold ${kind === value ? "border-[var(--nx-console-primary-bg,#0a0a0b)] bg-[var(--nx-console-primary-bg,#0a0a0b)] text-[var(--nx-console-primary-text,#fff)]" : "border-[var(--nx-border)] text-[var(--nx-muted)] hover:text-[var(--nx-text)]"}`}>
                {label}
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor="ai-command-input">Describe what you want</label>
          <textarea
            id="ai-command-input"
            ref={input}
            rows={2}
            maxLength={1000}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void draft(); } }}
            placeholder="Describe it: a festive offer, a reply about parking, a reminder template, a booking chatbot…"
            className="nx-workspace-field block w-full resize-none rounded-xl px-3 py-2 text-sm"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            {!result && !prompt && (
              <div className="flex flex-wrap gap-1">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => setPrompt(s)} className="rounded-full bg-[var(--nx-surface-raised)] px-2.5 py-1 text-[11px] text-[var(--nx-muted)] hover:text-[var(--nx-text)]">{s}</button>
                ))}
              </div>
            )}
            <p className="text-[11px] text-[var(--nx-subtle)]">Drafts only. Nothing is sent. Uses AI credits.</p>
            <button type="submit" disabled={busy || prompt.trim().length < 5} className="nx-workspace-button nx-workspace-button-primary ms-auto min-h-9 gap-1.5 rounded-lg px-4 text-sm disabled:opacity-50">
              {busy ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <Sparkles aria-hidden="true" className="size-4" />}
              {busy ? "Drafting…" : result ? "Draft again" : "Draft"}
            </button>
          </div>
        </form>

        {err && <p role="alert" className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-800 dark:text-red-200">{err}</p>}

        {result && (
          <div aria-live="polite" className="mt-3 max-h-[45dvh] space-y-3 overflow-y-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
            {result.kind === "broadcast" && (
              <>
                <Field label="Broadcast · name">{result.draft.title}</Field>
                <Field label="Message"><p className="whitespace-pre-wrap">{result.draft.message}</p></Field>
                {result.draft.audienceHint && <Field label="Send to">{result.draft.audienceHint}</Field>}
                <p className="text-[11px] text-[var(--nx-subtle)]">Broadcasts go out as approved templates. Make this a template for Meta review, then pick it in a campaign.</p>
                <div className="flex flex-wrap gap-2">
                  <Link href="/templates/create" onClick={() => { handOffAiDraft("template", templateFromBroadcast(result.draft.title, result.draft.message)); setOpen(false); }}
                    className="nx-workspace-button nx-workspace-button-primary min-h-9 rounded-lg px-3 text-xs">Make it a template</Link>
                  <Link href="/broadcast/create" onClick={() => { handOffAiDraft("campaign", { name: result.draft.title }); setOpen(false); }}
                    className="nx-workspace-button min-h-9 rounded-lg px-3 text-xs">Start campaign</Link>
                  <CopyButton value={result.draft.message} label="Copy message" />
                </div>
              </>
            )}
            {result.kind === "quick_reply" && (
              <>
                <Field label="Quick reply"><code className="me-2 rounded bg-[var(--nx-surface)] px-1.5">{result.draft.shortcut}</code>{result.draft.title}</Field>
                <Field label="Reply"><p className="whitespace-pre-wrap">{result.draft.body}</p></Field>
                <div className="flex flex-wrap gap-2">
                  <Link href="/canned-replies" onClick={() => { handOffAiDraft("quick_reply", result.draft); setOpen(false); }}
                    className="nx-workspace-button nx-workspace-button-primary min-h-9 rounded-lg px-3 text-xs">Open in Quick replies</Link>
                  <CopyButton value={result.draft.body} label="Copy reply" />
                </div>
              </>
            )}
            {result.kind === "template" && (
              <>
                <Field label="Template"><code className="me-2 rounded bg-[var(--nx-surface)] px-1.5">{result.draft.name}</code>{result.draft.category === "UTILITY" ? "Utility" : "Marketing"}</Field>
                <Field label="Body"><p className="whitespace-pre-wrap">{result.draft.body}</p></Field>
                {result.draft.examples.length > 0 && <Field label="Sample values">{result.draft.examples.map((e, i) => `{{${i + 1}}} ${e}`).join(" · ")}</Field>}
                <p className="text-[11px] text-[var(--nx-subtle)]">Meta reviews every template before it can be used.</p>
                <div className="flex flex-wrap gap-2">
                  <Link href="/templates/create" onClick={() => { handOffAiDraft("template", { ...result.draft, category: result.draft.category === "UTILITY" ? "UTILITY" : "MARKETING" }); setOpen(false); }}
                    className="nx-workspace-button nx-workspace-button-primary min-h-9 rounded-lg px-3 text-xs">Open in template editor</Link>
                  <CopyButton value={result.draft.body} label="Copy body" />
                </div>
              </>
            )}
            {result.kind === "flow" && (
              <>
                <Field label="Chatbot">The flow builder drafts chatbots. This creates an inactive draft you can review and edit before turning it on.</Field>
                <div className="flex flex-wrap gap-2">
                  {flowId ? (
                    <Link href={`/flows/${flowId}`} onClick={() => setOpen(false)} className="nx-workspace-button nx-workspace-button-primary min-h-9 rounded-lg px-3 text-xs">Open the draft chatbot</Link>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => void createFlow(result.prompt)} className="nx-workspace-button nx-workspace-button-primary min-h-9 rounded-lg px-3 text-xs disabled:opacity-50">
                      Create draft chatbot
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </div>}
    </>
  );
}
