"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, generateAdImageVariants, resolveMediaUrl, type AdImageVariant, type AdImageVariantFormat } from "../../src/lib/api";

type Capability = { available: boolean; model: string; reason: string | null };

export function AdImageVariants({
  source, preferredFormat, onUse,
}: { source: File | null; preferredFormat: AdImageVariantFormat; onUse: (url: string) => void }) {
  const [request, setRequest] = useState(0);
  const [capability, setCapability] = useState<Capability | null>(null);
  const [connectionError, setConnectionError] = useState("");
  const [error, setError] = useState("");
  const [brief, setBrief] = useState("");
  const [formatOverride, setFormatOverride] = useState<AdImageVariantFormat | null>(null);
  const [variants, setVariants] = useState<AdImageVariant[]>([]);
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  const format = formatOverride ?? preferredFormat;
  useEffect(() => {
    const controller = new AbortController();
    const session = captureBrowserSession();
    void api.get<Capability>("/api/v1/ad-creative/capabilities", { signal: controller.signal, cache: "no-store" })
      .then(result => {
        if (!controller.signal.aborted && browserSessionIsCurrent(session)) setCapability(result);
      }).catch(error => {
        if (!controller.signal.aborted && browserSessionIsCurrent(session)) {
          setConnectionError(error instanceof ApiClientError ? error.message : "Image model availability could not be checked.");
        }
      });
    return () => controller.abort();
  }, [request]);
  useEffect(() => () => running.current?.abort(), []);

  async function generate() {
    if (!source || !capability?.available || running.current || brief.trim().length < 5) return;
    const controller = new AbortController();
    const session = captureBrowserSession();
    running.current = controller;
    setBusy(true);
    setError("");
    try {
      const result = await generateAdImageVariants(source, format, brief.trim(), controller.signal);
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setVariants(result.variants);
    } catch (error) {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) {
        setError(error instanceof ApiClientError ? error.message : "Image variants could not be generated.");
      }
    } finally {
      if (running.current === controller) {
        running.current = null;
        if (!controller.signal.aborted && browserSessionIsCurrent(session)) setBusy(false);
      }
    }
  }

  const button = "nx-workspace-button min-h-11 px-3";
  const field = "nx-workspace-field min-h-11 w-full";
  return <section className="space-y-3 rounded-xl border border-[var(--nx-border)] p-4" aria-label="AI image variations">
    <h3 className="font-semibold">AI image variations</h3>
    {!capability && !connectionError && <p role="status" className="text-sm text-[var(--nx-muted)]">Checking image model…</p>}
    {connectionError && <div role="alert" className="nx-status-danger flex flex-wrap gap-3 rounded-xl border p-3 text-sm">
      <p>{connectionError}</p>
      <button type="button" className={button} onClick={() => { setConnectionError(""); setCapability(null); setRequest(value => value + 1); }}>Retry model check</button>
    </div>}
    {capability && !capability.available && <div className="nx-status-danger space-y-2 rounded-xl border p-3 text-sm">
      <p>{capability.reason ?? "Connect an OpenAI provider to generate image variations."}</p>
      <Link className={button} href="/ai-providers" target="_blank" rel="noopener noreferrer">Open AI Providers</Link>
      <button type="button" className={`${button} ml-2`} onClick={() => { setCapability(null); setRequest(value => value + 1); }}>Recheck model</button>
    </div>}
    {capability?.available && <>
      <p className="text-sm text-[var(--nx-muted)]">{capability.model} uses this workspace’s OpenAI account. Generating sends the source image and brief to that provider.</p>
      {!source && <p className="text-sm text-[var(--nx-muted)]">Upload a JPEG or PNG in Ad image to start.</p>}
      <label className="grid gap-1.5 text-sm font-medium">Variation format
        <select className={field} value={format} onChange={e => setFormatOverride(e.target.value as AdImageVariantFormat)} disabled={busy}>
          <option value="FEED">Feed 4:5</option>
          <option value="STORY">Stories and Reels image 9:16</option>
          <option value="SQUARE">Square 1:1</option>
        </select>
      </label>
      <label className="grid gap-1.5 text-sm font-medium">Variation brief
        <textarea className={field} maxLength={1200} rows={3} disabled={busy} value={brief} onChange={e => setBrief(e.target.value)} placeholder="Describe the changes to composition, background or styling." />
      </label>
      <button type="button" className={button} disabled={!source || busy || brief.trim().length < 5} onClick={() => void generate()}>
        {busy ? "Generating variations…" : "Generate image variations"}
      </button>
      {error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{error}</p>}
      {variants.length > 0 && <ul className="grid gap-3 sm:grid-cols-2">
        {variants.map((variant, index) => <li key={variant.id} className="grid gap-2 rounded-xl border border-[var(--nx-border)] p-3">
          <Image unoptimized src={resolveMediaUrl(variant.url)} alt={`Image variation ${index + 1}`} width={variant.width} height={variant.height} className="h-auto w-full rounded-lg object-contain" />
          <button type="button" className={button} onClick={() => onUse(variant.url)}>Use variation {index + 1}</button>
        </li>)}
      </ul>}
    </>}
  </section>;
}
