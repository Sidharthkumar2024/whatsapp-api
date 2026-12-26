"use client";

// "Ask Vani" (ADR-130): ask by voice or text. Answers come from
// POST /api/v1/ai/assistant, which only reads. Speech is recognised by the
// browser itself; browsers without it still work by typing. Requests to write
// something go to the "AI draft" bar, and an image is made only on a click.

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Loader2, Mic, Phone, Send, Sparkles, Square, Volume2, VolumeX, X } from "lucide-react";
import { api, ApiClientError } from "../lib/api";
import { isUsernameOnly, phoneLabel } from "../lib/contactIdentity";
import { platformAppHref } from "../lib/platformOrigins";
import { AI_DRAFT_EVENT } from "./AiCommandBar";

interface Item { name: string; phoneNumber?: string; detail: string; href: string; at?: string }
interface Answer {
  intent: string; reply: string; prompt?: string; groups: Array<{ title: string; total: number; href: string; items: Item[] }>;
  metrics?: Array<{ label: string; value: number; href: string }>;
  chart?: { title: string; rows: Array<{ label: string; href: string; values: Array<{ label: string; value: number }> }> };
  next?: string[];
}
type Language = "hi" | "en";
interface Recognition {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}

const EXAMPLES: Record<Language, string[]> = {
  hi: ["आज किसको call करना है?", "किसका जवाब बाकी है?", "आज का हाल बताओ", "दिवाली offer की image बनाओ"],
  en: ["Whom should I call today?", "Who is waiting for a reply?", "How is today going?", "Make an image for a Diwali offer"],
};
const LANGUAGE_KEY = "nx_assistant_language";
const VOICE_KEY = "nx_assistant_voice";
const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-focus-ring)]";
const saved = (key: string) => { try { return window.localStorage.getItem(key); } catch { return null; } };
const save = (key: string, value: string) => { try { window.localStorage.setItem(key, value); } catch { /* applies to this page only */ } };

function recognitionClass(): (new () => Recognition) | null {
  const scope = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

function micError(error: string) {
  if (error === "not-allowed" || error === "service-not-allowed") return "Microphone access is off for this site. Allow it in your browser, or type your question.";
  if (error === "no-speech") return "I didn’t hear anything. Try again, or type your question.";
  if (error === "aborted") return "";
  return "Voice input stopped. Try again, or type your question.";
}

export function WorkspaceAssistant({ canDraft }: { canDraft: boolean }) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<Language>("hi");
  const [speak, setSpeak] = useState(true);
  const [voiceReady, setVoiceReady] = useState(false);
  const [listening, setListening] = useState(false);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [image, setImage] = useState<{ url: string } | null>(null);
  const [brief, setBrief] = useState("");
  const recognition = useRef<Recognition | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const request = useRef(0);

  useEffect(() => {
    if (saved(LANGUAGE_KEY) === "en") setLanguage("en");
    if (saved(VOICE_KEY) === "off") setSpeak(false);
    setVoiceReady(Boolean(recognitionClass()));
    return () => { request.current += 1; recognition.current?.abort(); window.speechSynthesis?.cancel(); };
  }, []);

  const close = useCallback(() => {
    recognition.current?.abort();
    window.speechSynthesis?.cancel();
    setOpen(false);
    requestAnimationFrame(() => launcher.current?.focus());
  }, []);

  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  function say(text: string) {
    if (!speak || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = language === "hi" ? "hi-IN" : "en-IN";
    window.speechSynthesis.speak(speech);
  }

  async function ask(text: string) {
    const message = text.trim();
    if (message.length < 2 || busy) return;
    const current = ++request.current;
    setBusy(true); setError(""); setImage(null);
    try {
      const result = await api.post<Answer>("/api/v1/ai/assistant", { message, language, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      if (current !== request.current) return;
      setAnswer(result);
      setBrief(result.prompt ?? "");
      say(result.reply);
    } catch (e) {
      if (current !== request.current) return;
      setAnswer(null);
      setError(e instanceof ApiClientError ? e.message : "The assistant could not be reached. Try again.");
    } finally {
      if (current === request.current) setBusy(false);
    }
  }

  function listen() {
    if (listening) { recognition.current?.stop(); return; }
    const Speech = recognitionClass();
    if (!Speech) return;
    window.speechSynthesis?.cancel();
    const active = new Speech();
    recognition.current = active;
    active.lang = language === "hi" ? "hi-IN" : "en-IN";
    active.interimResults = true;
    active.continuous = false;
    let heard = "";
    active.onresult = (event) => {
      heard = Array.from(event.results, (result) => result[0]?.transcript ?? "").join(" ").trim();
      setQuestion(heard);
    };
    active.onerror = (event) => { heard = ""; setError(micError(event.error)); };
    active.onend = () => { setListening(false); if (heard) void ask(heard); };
    setError(""); setQuestion(""); setListening(true);
    try { active.start(); } catch { setListening(false); setError(micError("failed")); }
  }

  async function makeImage() {
    if (brief.trim().length < 5 || busy) return;
    const current = ++request.current;
    setBusy(true); setError("");
    try {
      const result = await api.post<{ variants: Array<{ url: string }> }>("/api/v1/ai/assistant/image", { brief: brief.trim(), format: "SQUARE" });
      if (current === request.current) setImage(result.variants[0] ?? null);
    } catch (e) {
      if (current === request.current) setError(e instanceof ApiClientError ? e.message : "The image could not be made. Try again.");
    } finally {
      if (current === request.current) setBusy(false);
    }
  }

  const time = (at?: string) => at ? new Date(at).toLocaleString(language === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";

  return (
    <>
      <button ref={launcher} type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" title="Ask by voice or text"
        className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2.5 text-xs font-medium text-[var(--nx-text)] shadow-sm hover:bg-[var(--nx-surface-raised)] ${focusRing}`}>
        <Mic aria-hidden="true" className="size-3.5 text-[var(--ag-green-strong)]" />Ask Vani
      </button>
      {open && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-3 md:bottom-5">
          <section role="dialog" aria-label="Ask Vani" className="pointer-events-auto flex max-h-[calc(100dvh-7rem)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-xl md:max-h-[min(42rem,calc(100dvh-2.5rem))]">
            <header className="flex items-center gap-2 border-b border-[var(--nx-border)] px-4 py-3">
              <Sparkles aria-hidden="true" className="size-4 text-[var(--ag-green-strong)]" />
              <h2 className="text-sm font-semibold">Ask Vani</h2>
              <div role="group" aria-label="Language" className="ms-auto flex gap-1">
                {([["hi", "हिन्दी"], ["en", "English"]] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={language === value} onClick={() => { setLanguage(value); save(LANGUAGE_KEY, value); }}
                    className={`min-h-8 rounded-lg px-2.5 text-xs font-medium ${focusRing} ${language === value ? "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)] hover:text-[var(--nx-text)]"}`}>{label}</button>
                ))}
              </div>
              <button type="button" aria-label={speak ? "Turn spoken answers off" : "Turn spoken answers on"} aria-pressed={speak}
                onClick={() => { if (speak) window.speechSynthesis?.cancel(); save(VOICE_KEY, speak ? "off" : "on"); setSpeak(!speak); }}
                className={`grid size-8 place-items-center rounded-lg text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] ${focusRing}`}>
                {speak ? <Volume2 aria-hidden="true" className="size-4" /> : <VolumeX aria-hidden="true" className="size-4" />}
              </button>
              <button type="button" aria-label="Close assistant" onClick={close} className={`grid size-8 place-items-center rounded-lg text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] ${focusRing}`}><X aria-hidden="true" className="size-4" /></button>
            </header>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4" aria-live="polite">
              {!answer && !error && !busy && (
                <div>
                  <p className="text-sm text-[var(--nx-muted)]">{language === "hi" ? "बोलकर या लिखकर पूछें। जैसे:" : "Speak or type. For example:"}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {EXAMPLES[language].map((example) => (
                      <button key={example} type="button" onClick={() => { setQuestion(example); void ask(example); }} className={`min-h-9 rounded-lg border border-[var(--nx-border)] px-3 text-start text-sm hover:bg-[var(--nx-surface-raised)] ${focusRing}`}>{example}</button>
                    ))}
                  </div>
                </div>
              )}
              {error && <p role="alert" className="rounded-lg border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] px-3 py-2 text-sm text-[var(--nx-danger-text)]">{error}</p>}
              {answer && <p className="text-base font-medium leading-relaxed">{answer.reply}</p>}
              {answer?.metrics && answer.metrics.length > 0 && (
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {answer.metrics.map((metric) => (
                    <li key={metric.label}>
                      <Link href={platformAppHref(metric.href)} onClick={() => setOpen(false)} className={`block h-full rounded-xl border border-[var(--nx-border)] px-3 py-2.5 hover:bg-[var(--nx-surface-raised)] ${focusRing}`}>
                        <span className="block text-2xl font-semibold tabular-nums">{metric.value.toLocaleString("en-IN")}</span>
                        <span className="block text-xs text-[var(--nx-muted)]">{metric.label}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {answer?.chart && (
                <section aria-label={answer.chart.title}>
                  <h3 className="mb-2 text-sm font-semibold">{answer.chart.title}</h3>
                  <ul className="space-y-3">
                    {answer.chart.rows.map((row) => {
                      const most = Math.max(1, ...row.values.map((item) => item.value));
                      return (
                        <li key={row.href} className="rounded-xl border border-[var(--nx-border)] p-3">
                          <Link href={platformAppHref(row.href)} onClick={() => setOpen(false)} className={`mb-2 flex items-center justify-between gap-2 rounded text-sm font-medium hover:underline ${focusRing}`}><span className="min-w-0 truncate">{row.label}</span><ArrowRight aria-hidden="true" className="size-3.5 shrink-0" /></Link>
                          <dl className="space-y-1.5">
                            {row.values.map((item) => (
                              <div key={item.label} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2 text-xs">
                                <dt className="text-[var(--nx-muted)]">{item.label}</dt>
                                <dd aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[var(--nx-surface-raised)]"><span className="nx-vani-bar block h-full rounded-full bg-[#1b8f5f]" style={{ width: `${(item.value / most) * 100}%` }} /></dd>
                                <dd className="min-w-14 text-end font-medium tabular-nums">{item.value.toLocaleString("en-IN")}</dd>
                              </div>
                            ))}
                          </dl>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
              {answer?.groups.map((group) => (
                <section key={group.title} aria-label={group.title}>
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold">{group.title} <span className="font-normal text-[var(--nx-muted)]">{group.total}</span></h3>
                    <Link href={platformAppHref(group.href)} onClick={() => setOpen(false)} className={`inline-flex items-center gap-1 rounded text-xs font-medium text-[var(--ag-green-strong)] hover:underline ${focusRing}`}>{language === "hi" ? "सब देखें" : "See all"}<ArrowRight aria-hidden="true" className="size-3" /></Link>
                  </div>
                  <ul className="divide-y divide-[var(--nx-border)] rounded-xl border border-[var(--nx-border)]">
                    {group.items.map((item, index) => {
                      const dial = item.phoneNumber && !isUsernameOnly(item.phoneNumber) && !item.phoneNumber.includes("•") ? item.phoneNumber : null;
                      return (
                        <li key={index} className="flex items-center gap-2 px-3 py-2.5">
                          <Link href={platformAppHref(item.href)} onClick={() => setOpen(false)} className={`min-w-0 flex-1 rounded ${focusRing}`}>
                            <span className="block truncate text-sm font-medium">{item.name}</span>
                            <span className="block truncate text-xs text-[var(--nx-muted)]">{[item.phoneNumber && phoneLabel(item.phoneNumber), item.detail, time(item.at)].filter(Boolean).join(" · ")}</span>
                          </Link>
                          {dial && <a href={`tel:${dial}`} aria-label={`Call ${item.name}`} className={`grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--nx-border)] text-[var(--ag-green-strong)] hover:bg-[var(--nx-surface-raised)] ${focusRing}`}><Phone aria-hidden="true" className="size-4" /></a>}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
              {answer?.intent === "draft" && canDraft && (
                <button type="button" className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4" onClick={() => { setOpen(false); window.dispatchEvent(new CustomEvent(AI_DRAFT_EVENT, { detail: brief })); }}>{language === "hi" ? "लिखकर दिखाओ" : "Write the draft"}</button>
              )}
              {answer?.intent === "make_image" && (
                <div className="space-y-3">
                  <label className="block text-sm font-medium" htmlFor="assistant-brief">{language === "hi" ? "Image में क्या हो" : "What the image should show"}</label>
                  <textarea id="assistant-brief" rows={3} maxLength={1200} value={brief} onChange={(event) => setBrief(event.target.value)} className="nx-workspace-field block w-full resize-none rounded-xl px-3 py-2 text-sm" />
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" disabled={busy || brief.trim().length < 5} onClick={() => void makeImage()} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 disabled:opacity-50">Create image</button>
                    <p className="text-xs text-[var(--nx-muted)]">{language === "hi" ? "आपके अपने OpenAI खाते से खर्च होगा।" : "Charged to your own OpenAI account."}</p>
                  </div>
                  {image && <figure className="space-y-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={image.url} alt={brief} className="w-full max-w-sm rounded-xl border border-[var(--nx-border)]" />
                    <a href={image.url} target="_blank" rel="noopener noreferrer" className="nx-workspace-button min-h-10 px-4">{language === "hi" ? "पूरी image खोलें" : "Open full image"}</a>
                  </figure>}
                </div>
              )}
              {answer?.next && answer.next.length > 0 && !busy && (
                <div role="group" aria-label={language === "hi" ? "आगे पूछें" : "Ask next"} className="flex flex-wrap gap-2 border-t border-[var(--nx-border)] pt-3">
                  {answer.next.map((item) => <button key={item} type="button" onClick={() => { setQuestion(item); void ask(item); }} className={`min-h-9 rounded-full border border-[var(--nx-border)] px-3 text-start text-xs font-medium hover:bg-[var(--nx-surface-raised)] ${focusRing}`}>{item}</button>)}
                </div>
              )}
              {busy && <p role="status" className="flex items-center gap-2 text-sm text-[var(--nx-muted)]"><Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />{language === "hi" ? "देख रही हूँ…" : "Checking…"}</p>}
            </div>

            <form onSubmit={(event: FormEvent) => { event.preventDefault(); void ask(question); }} className="flex items-center gap-2 border-t border-[var(--nx-border)] p-3">
              {voiceReady && (
                <button type="button" onClick={listen} disabled={busy} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Speak your question"}
                  className={`relative grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-50 ${focusRing} ${listening ? "bg-red-600 text-white" : "bg-[#126641] text-white hover:bg-[#0b5133]"}`}>
                  {listening && <span aria-hidden="true" className="absolute inset-0 rounded-full border-2 border-red-500 motion-safe:animate-ping" />}
                  {listening ? <Square aria-hidden="true" className="size-4 fill-current" /> : <Mic aria-hidden="true" className="size-5" />}
                </button>
              )}
              <label className="sr-only" htmlFor="assistant-question">Your question</label>
              <input id="assistant-question" ref={field} value={question} maxLength={500} autoComplete="off" onChange={(event) => setQuestion(event.target.value)}
                placeholder={listening ? (language === "hi" ? "सुन रही हूँ…" : "Listening…") : language === "hi" ? "अपना सवाल लिखें" : "Type your question"} className="nx-workspace-field min-h-11 min-w-0 flex-1 rounded-xl px-3 text-sm" />
              <button type="submit" aria-label="Ask" disabled={busy || question.trim().length < 2} className="nx-workspace-button min-h-11 w-11 justify-center px-0 disabled:opacity-50"><Send aria-hidden="true" className="size-4" /></button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
