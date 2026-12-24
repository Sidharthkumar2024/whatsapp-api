"use client";

import Link from "next/link";
import { PortalLoading } from "../../src/components/PortalLoading";
import Image from "next/image";
import { cloneElement, Suspense, useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { useSearchParams } from "next/navigation";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession, resolveMediaUrl, tokenStore, uploadAdCreativeImage } from "../../src/lib/api";
import { isImpersonating } from "../../src/lib/jwtDecode";
import { MetaAudienceFields, MetaGoalFields, MetaPlacementFields, metaDraftForObjective, metaObjectives, metaPlacements, type MetaDraft } from "./MetaDraftSetup";
import { useCustomerTextAi } from "../../src/hooks/useCustomerTextAi";
import { CustomerAiSetupNotice } from "../../src/components/CustomerAiSetupNotice";
import { AdImageVariants } from "./AdImageVariants";

type Platform = "META" | "GOOGLE";
type Creative = { headline: string; primaryText: string; description: string; callToAction: string; imageUrl: string | null; meta?: MetaDraft };
type Plan = { id: string; platform: Platform; name: string; objective: string; businessName: string; audience: string; destinationUrl: string | null; currency: string; dailyBudgetMinor: number | null; durationDays: number; countries: string[]; creative: Creative; keywords: string[]; revision: number; status: "DRAFT" | "READY_FOR_REVIEW"; readinessIssues: string[]; plannedSpendMinor: number | null; publication: { available: false; reason: string } };
type Form = Omit<Plan, "id" | "platform" | "revision" | "status" | "readinessIssues" | "plannedSpendMinor" | "publication" | "dailyBudgetMinor" | "countries" | "keywords"> & { budget: string; countries: string; keywords: string };
const button = "nx-workspace-button min-h-10 px-4";
const field = "nx-workspace-field min-h-11 w-full";
const adBrands = {
  META: { name: "Meta Ads", icon: "/integrations/meta.svg" },
  GOOGLE: { name: "Google Ads", icon: "/integrations/google-ads.png" },
} as const;
function creativeImageUrl(value: string | null) {
  if (value?.startsWith("/api/v1/media/file/")) return resolveMediaUrl(value);
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
const money = (minor: number | null, currency: string) => minor === null ? "Not set" : new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(minor / 100);
const blank = (platform: Platform): Form => ({ name: "", objective: platform === "META" ? "WHATSAPP_MESSAGES" : "WEBSITE_TRAFFIC", businessName: "", audience: "", destinationUrl: null, currency: "INR", budget: "", durationDays: 7, countries: "", keywords: "", creative: { headline: "", primaryText: "", description: "", callToAction: "LEARN_MORE", imageUrl: null, ...(platform === "META" && { meta: metaDraftForObjective("WHATSAPP_MESSAGES") }) } });
const edit = (plan: Plan): Form => ({ name: plan.name, objective: plan.objective, businessName: plan.businessName, audience: plan.audience, destinationUrl: plan.destinationUrl, currency: plan.currency, budget: plan.dailyBudgetMinor === null ? "" : (plan.dailyBudgetMinor / 100).toFixed(2), durationDays: plan.durationDays, countries: plan.countries.join(", "), keywords: plan.keywords.join("\n"), creative: { ...plan.creative } });
function minorUnits(value: string): number | null {
  if (!value.trim()) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(value)) throw new Error("Enter a positive daily budget with at most two decimal places.");
  const [whole, fraction = ""] = value.split(".");
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(result) || result < 1 || result > 100_000_000) throw new Error("Daily budget must be between 0.01 and 1,000,000.00.");
  return result;
}
function payload(form: Form) {
  const { budget, countries, keywords, ...rest } = form;
  return { ...rest, dailyBudgetMinor: minorUnits(budget), countries: countries.split(",").map(x => x.trim().toUpperCase()).filter(Boolean), keywords: keywords.split("\n").map(x => x.trim()).filter(Boolean) };
}
function Label({ title, children, help }: { title: string; children: ReactElement<{ id?: string; "aria-describedby"?: string }>; help?: string }) {
  const id = useId();
  return <div className="grid gap-2 text-sm font-medium text-[var(--nx-text)]"><label htmlFor={id}>{title}</label>{cloneElement(children, { id, "aria-describedby": help ? `${id}-help` : undefined })}{help && <p id={`${id}-help`} className="text-xs font-normal leading-5 text-[var(--nx-muted)]">{help}</p>}</div>;
}

function Planner({ canView, canManage, canAi, canManageAi }: { canView: (p: Platform) => boolean; canManage: (p: Platform) => boolean; canAi: boolean; canManageAi: boolean }) {
  const params = useSearchParams();
  const googleRequested = params?.get("platform") === "google" && canView("GOOGLE");
  const [platform, setPlatform] = useState<Platform>(googleRequested || !canView("META") ? "GOOGLE" : "META");
  const copyAi = useCustomerTextAi("/api/v1/ai/copy/capabilities", canAi && canManage(platform));
  const [plans, setPlans] = useState<Plan[]>([]);
  const [saved, setSaved] = useState<Plan | null>(null);
  const [form, setForm] = useState<Form>(() => blank(platform));
  const [step, setStep] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [stale, setStale] = useState(false);
  const [sessionChanged, setSessionChanged] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiText, setAiText] = useState("");
  const [imageSource, setImageSource] = useState<File | null>(null);
  const [imageRevision, setImageRevision] = useState(0);
  const [aiTarget, setAiTarget] = useState<"headline" | "primaryText" | "description">("primaryText");
  const generation = useRef(0);
  const edits = useRef(0);
  const controllers = useRef(new Set<AbortController>());
  const listController = useRef<AbortController | null>(null);
  const manage = canManage(platform) && !isImpersonating(tokenStore.getAccess());
  const invalidate = useCallback(() => {
    generation.current += 1; controllers.current.forEach(c => c.abort());
    setImageSource(null);
    setPlans([]); setSaved(null); setForm(blank("META")); setAiText(""); setAiPrompt(""); setDirty(false); setStale(false); setError(""); setNotice(""); setSessionChanged(true); setBusy(false); setLoading(false); setAiBusy(false);
  }, []);
  const load = useCallback(async () => {
    listController.current?.abort();
    const controller = new AbortController(); listController.current = controller; controllers.current.add(controller);
    const session = captureBrowserSession(); const gen = generation.current;
    setLoading(true); setError("");
    try {
      const result = await api.get<Plan[]>(`/api/v1/ad-plans?platform=${platform}`, { signal: controller.signal });
      if (controller.signal.aborted || gen !== generation.current) return;
      if (!browserSessionIsCurrent(session)) return invalidate();
      setPlans(result);
    } catch (e) {
      if (!controller.signal.aborted && gen === generation.current) {
        if (!browserSessionIsCurrent(session)) return invalidate();
        setError(e instanceof ApiClientError ? e.message : "Advertising plans could not load. Retry loading plans.");
      }
    } finally { controllers.current.delete(controller); if (!controller.signal.aborted && gen === generation.current) setLoading(false); }
  }, [platform, invalidate]);
  useEffect(() => {
    const session = captureBrowserSession();
    const check = () => { if (!browserSessionIsCurrent(session)) invalidate(); };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, check); window.addEventListener("storage", check);
    return () => { generation.current += 1; controllers.current.forEach(c => c.abort()); window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, check); window.removeEventListener("storage", check); };
  }, [invalidate]);
  useEffect(() => { void load(); return () => { listController.current?.abort(); }; }, [load]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  function update(next: Partial<Form>) { edits.current += 1; setForm(old => ({ ...old, ...next })); setDirty(true); setNotice(""); setAiText(""); }
  function creative(next: Partial<Creative>) { update({ creative: { ...form.creative, ...next } }); }
  const meta = form.creative.meta ?? metaDraftForObjective(form.objective);
  function changeObjective(objective: string) {
    if (platform !== "META") return update({ objective });
    const { conversionLocation } = metaDraftForObjective(objective);
    update({ objective, creative: { ...form.creative, meta: { ...meta, conversionLocation, assetReference: "", conversionEvent: "" } } });
  }
  function updateMeta(changes: Partial<MetaDraft>) {
    creative({ meta: { ...meta, ...changes } });
  }
  function mayLeave() { return !dirty || window.confirm("Discard unsaved changes to this advertising plan?"); }
  function choose(next: Plan | null, nextPlatform = platform) {
    if (!mayLeave()) return;
    generation.current += 1; controllers.current.forEach(c => c.abort()); controllers.current.clear(); edits.current += 1;
    setImageSource(null);
    setImageRevision(value => value + 1);
    setPlatform(nextPlatform); setSaved(next); setForm(next ? edit(next) : blank(nextPlatform)); setStep(0); setDirty(false); setStale(false); setError(""); setNotice(""); setAiText(""); setAiBusy(false); setAiPrompt(""); setAiTarget(nextPlatform === "META" ? "primaryText" : "description");
    if (nextPlatform !== platform) setPlans([]);
  }
  async function save(ready: boolean) {
    if (!manage || busy || stale) return;
    let body: ReturnType<typeof payload>;
    try { body = payload(form); } catch (e) { setError((e as Error).message); return; }
    // An older list response must not replace the just-saved plan/revision.
    listController.current?.abort(); setLoading(false);
    const session = captureBrowserSession(); const gen = generation.current;
    const controller = new AbortController(); controllers.current.add(controller);
    setBusy(true); setError(""); setNotice("");
    try {
      const result = saved ? await api.patch<Plan>(`/api/v1/ad-plans/${saved.id}`, { ...body, expectedRevision: saved.revision, status: ready ? "READY_FOR_REVIEW" : "DRAFT" }, { signal: controller.signal })
        : await api.post<Plan>("/api/v1/ad-plans", { ...body, platform }, { signal: controller.signal });
      if (controller.signal.aborted || gen !== generation.current) return;
      if (!browserSessionIsCurrent(session)) return invalidate();
      setSaved(result); setForm(edit(result)); setDirty(false); edits.current += 1;
      setPlans(old => [result, ...old.filter(p => p.id !== result.id)]);
      setNotice(ready ? "Plan marked ready for review. No ad has been published." : "Draft saved. No ad has been published.");
    } catch (e) {
      if (!controller.signal.aborted && gen === generation.current) {
        if (!browserSessionIsCurrent(session)) return invalidate();
        setStale(Boolean(saved) && e instanceof ApiClientError && e.status === 409);
        setError(e instanceof ApiClientError ? e.message : "The plan could not save. Your edits are still here.");
      }
    } finally { controllers.current.delete(controller); if (!controller.signal.aborted && gen === generation.current) setBusy(false); }
  }
  async function reloadSaved() {
    if (!saved || !mayLeave()) return;
    listController.current?.abort(); setLoading(false);
    const controller = new AbortController(); controllers.current.add(controller);
    const session = captureBrowserSession(); const gen = generation.current; setBusy(true);
    try {
      const result = await api.get<Plan>(`/api/v1/ad-plans/${saved.id}`, { signal: controller.signal });
      if (controller.signal.aborted || gen !== generation.current) return;
      if (!browserSessionIsCurrent(session)) return invalidate();
      setSaved(result); setForm(edit(result)); setDirty(false); setStale(false); setError(""); setAiText(""); edits.current += 1;
      setPlans(old => [result, ...old.filter(plan => plan.id !== result.id)]);
      setNotice("Latest saved plan loaded. Review it before saving again.");
    } catch (e) { if (!controller.signal.aborted && gen === generation.current) { if (!browserSessionIsCurrent(session)) return invalidate(); setError(e instanceof ApiClientError ? e.message : "The latest plan could not load."); } }
    finally { controllers.current.delete(controller); if (!controller.signal.aborted && gen === generation.current) setBusy(false); }
  }
  async function generate() {
    if (!manage || !canAi || !copyAi.available || aiBusy || aiPrompt.trim().length < 5) return;
    const controller = new AbortController(); controllers.current.add(controller);
    const session = captureBrowserSession(); const gen = generation.current; const version = edits.current;
    setAiBusy(true); setError(""); setAiText("");
    try {
      const result = await api.post<{ variants: { text: string }[] }>("/api/v1/ai/copy", { channel: platform === "META" ? "facebook_ad" : "google_ad", prompt: `Draft only the ${aiTarget} for this ${form.objective.toLowerCase().replaceAll("_", " ")} ad. ${aiPrompt}`.slice(0, 2000), brandName: form.businessName, audienceDescription: form.audience.slice(0, 400), variantCount: 1, tone: "professional" }, { signal: controller.signal });
      if (controller.signal.aborted || gen !== generation.current) return;
      if (!browserSessionIsCurrent(session)) return invalidate();
      if (version !== edits.current) { setNotice("Your creative changed while AI was drafting. Generate again for the current version."); return; }
      const text = result.variants[0]?.text;
      if (!text) throw new Error("No draft was returned. Try a more specific prompt.");
      setAiText(text);
    } catch (e) { if (!controller.signal.aborted && gen === generation.current) { if (!browserSessionIsCurrent(session)) return invalidate(); setError(e instanceof Error ? e.message : "AI drafting is unavailable."); } }
    finally { controllers.current.delete(controller); if (!controller.signal.aborted && gen === generation.current) setAiBusy(false); }
  }
  async function uploadImage(file: File | undefined) {
    if (!file || !manage || busy || platform !== "META") return;
    if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError("Choose a JPEG or PNG up to 5 MB.");
      return;
    }
    const gen = generation.current;
    const session = captureBrowserSession();
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await uploadAdCreativeImage(file);
      if (gen !== generation.current) return;
      if (!browserSessionIsCurrent(session)) return invalidate();
      creative({ imageUrl: result.url });
      setImageSource(file);
      setImageRevision(value => value + 1);
    } catch (error) {
      if (gen !== generation.current) return;
      if (!browserSessionIsCurrent(session)) return invalidate();
      setError(error instanceof ApiClientError ? error.message : "The creative image could not upload.");
    } finally {
      if (gen === generation.current) setBusy(false);
    }
  }
  const imagePreview = platform === "META" ? creativeImageUrl(form.creative.imageUrl) : null;
  const headlineLength = form.creative.headline.length;
  const primaryLength = form.creative.primaryText.length;
  const descriptionLength = form.creative.description.length;
  const headlineHint = platform === "GOOGLE" ? `${headlineLength}/30 characters for Google Search.`
    : meta.placement === "FEED" ? `${headlineLength} characters. Image guides suggest 27 for Facebook Feed and 40 for Instagram Feed.`
      : `${headlineLength} characters. Headline visibility varies by placement.`;
  const primaryHint = meta.placement === "FEED" ? `${primaryLength} characters. Facebook Feed suggests 50–150 and Instagram Feed suggests 125 for image ads.`
    : `${primaryLength} characters. ${meta.placement === "STORY" ? "The Stories image guide suggests 125." : "The Instagram Reels image guide suggests 44."}`;
  const descriptionHint = platform === "GOOGLE" ? `${descriptionLength}/90 characters for Google Search.`
    : `${descriptionLength}/200 draft characters. Some Meta placements omit the description.`;
  let spend: number | null = null;
  try { const daily = minorUnits(form.budget); if (daily !== null && form.durationDays >= 1 && form.durationDays <= 90) spend = daily * form.durationDays; } catch { /* The budget field remains editable; save explains invalid input. */ }
  if (sessionChanged) return <section className="nx-surface space-y-3 p-5"><h2 className="font-semibold">Your browser account changed</h2><p role="alert">Reload to load plans for the current account.</p><button className={button} onClick={() => window.location.reload()}>Reload planner</button></section>;
  return <div className="space-y-5 text-[var(--nx-text)]">
    <div className="flex flex-wrap gap-2" role="group" aria-label="Advertising platform">
      {(["META", "GOOGLE"] as const).filter(canView).map(p => (
        <button key={p} type="button" disabled={busy} aria-pressed={platform === p}
          className={`${button} gap-2 ${platform === p ? "nx-workspace-button-primary" : ""}`}
          onClick={() => { if (p !== platform) choose(null, p); }}>
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-white"><Image unoptimized src={adBrands[p].icon} alt="" width={19} height={19} /></span>
          {adBrands[p].name}
        </button>
      ))}
      <Link className={button} aria-disabled={busy} href={platform === "META" ? "/meta-ads" : "/google-ads"} onClick={event => { if (busy || !mayLeave()) event.preventDefault(); }}>Connected account & reports</Link>
    </div>
    <section className="nx-surface space-y-4 p-4 sm:p-5" aria-label="Saved advertising plans">
      <div className="flex flex-wrap items-end gap-3"><div className="min-w-0 flex-1"><Label title="Saved plan"><select className={field} value={saved?.id ?? ""} disabled={busy || loading} onChange={e => choose(plans.find(p => p.id === e.target.value) ?? null)}><option value="">New draft</option>{plans.map(p => <option key={p.id} value={p.id}>{p.name || "Untitled plan"} · {p.status === "DRAFT" ? "Draft" : "Ready for review"}</option>)}</select></Label></div><button type="button" className={button} disabled={busy || loading} onClick={() => void load()}>Refresh plans</button></div>
      {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading saved plans…</p>}
      {!manage && <p role="status" className="text-sm text-[var(--nx-muted)]">You can view plans. Editing requires this platform’s management permission in your own account.</p>}
      {error && <div role="alert" className="nx-status-danger rounded-xl border p-3 text-sm font-medium">{error}</div>}
      {stale && saved && <div role="status" className="space-y-3 rounded-xl border border-[var(--nx-border-strong)] p-3 text-sm"><p>A newer version needs review. Reload the saved plan before saving again.</p><button type="button" className={button} disabled={busy} onClick={() => void reloadSaved()}>Reload saved plan</button></div>}
      {notice && <p role="status" className="rounded-xl border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] p-3 text-sm">{notice}</p>}
    </section>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(280px,.65fr)]">
      <section className="nx-surface min-w-0 space-y-5 p-4 sm:p-5" aria-label="Advertising plan editor">
        <nav className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Plan steps">{["Goal", "Audience & budget", "Creative", "Review"].map((name, i) => <button key={name} type="button" className={`${button} justify-center px-2 ${i === step ? "nx-workspace-button-primary" : ""}`} aria-current={i === step ? "step" : undefined} onClick={() => setStep(i)}>{i + 1}. {name}</button>)}</nav>
        <fieldset disabled={!manage || busy} className="min-w-0 space-y-4 disabled:opacity-70">
          {step === 0 && <>
            <h2 className="text-lg font-semibold">Campaign goal</h2>
            <Label title="Plan name"><input className={field} maxLength={120} value={form.name} onChange={e => update({ name: e.target.value })} /></Label>
            <Label title="Business name"><input className={field} maxLength={80} value={form.businessName} onChange={e => update({ businessName: e.target.value })} /></Label>
            <Label title="Objective"><select className={field} value={form.objective} onChange={e => changeObjective(e.target.value)}>
              {(platform === "META" ? Object.entries(metaObjectives) : [["WEBSITE_TRAFFIC", "Website traffic"], ["LEAD_GENERATION", "Lead generation"], ["SALES", "Sales"]]).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
            </select></Label>
            {platform === "META" && <MetaGoalFields objective={form.objective} meta={meta} update={updateMeta} />}
            <Label title="Destination website" help="Use the HTTPS landing page for website ads.">
              <input className={field} type="url" value={form.destinationUrl ?? ""} onChange={e => update({ destinationUrl: e.target.value || null })} placeholder="https://your-business.example" />
            </Label>
          </>}
          {step === 1 && <><h2 className="text-lg font-semibold">Audience & budget</h2><Label title="Intended audience"><textarea className={field} rows={4} maxLength={600} value={form.audience} onChange={e => update({ audience: e.target.value })} /></Label><Label title="Country codes" help="Comma-separated ISO country codes, such as IN, US. Up to 10 unique countries."><input className={field} value={form.countries} onChange={e => update({ countries: e.target.value })} /></Label><div className="grid gap-4 sm:grid-cols-2"><Label title="Currency"><select className={field} value={form.currency} onChange={e => update({ currency: e.target.value })}>{Array.from(new Set([form.currency, "INR", "USD", "EUR", "GBP", "AED", "CAD", "AUD", "SGD"])).map(c => <option key={c}>{c}</option>)}</select></Label><Label title="Daily budget"><input className={field} inputMode="decimal" value={form.budget} onChange={e => update({ budget: e.target.value })} /></Label></div><Label title="Duration in days" help="1–90 days. Planning amounts do not debit a wallet or start provider billing."><input className={field} type="number" min={1} max={90} value={form.durationDays} onChange={e => update({ durationDays: Number(e.target.value) })} /></Label>{platform === "GOOGLE" && <Label title="Search keywords" help="One per line; up to 30 keywords."><textarea className={field} rows={4} value={form.keywords} onChange={e => update({ keywords: e.target.value })} /></Label>}{platform === "META" && <MetaAudienceFields meta={meta} update={updateMeta} />}</>}
          {step === 2 && <>
            <h2 className="text-lg font-semibold">Creative</h2>
            {platform === "META" && <MetaPlacementFields meta={meta} update={updateMeta} />}
            <Label title="Headline" help={headlineHint}>
              <input className={field} maxLength={200} value={form.creative.headline} onChange={e => creative({ headline: e.target.value })} />
            </Label>
            {platform === "META" && <Label title="Primary ad text" help={primaryHint}>
              <textarea className={field} rows={4} maxLength={2000} value={form.creative.primaryText} onChange={e => creative({ primaryText: e.target.value })} />
            </Label>}
            <Label title="Description" help={descriptionHint}>
              <textarea className={field} maxLength={200} value={form.creative.description} onChange={e => creative({ description: e.target.value })} />
            </Label>
            <Label title="Call to action"><select className={field} value={form.creative.callToAction} onChange={e => creative({ callToAction: e.target.value })}>
              {["LEARN_MORE", "SHOP_NOW", "SEND_MESSAGE", "SIGN_UP"].map(c => <option key={c} value={c}>{c.toLowerCase().replaceAll("_", " ")}</option>)}
            </select></Label>
            {platform === "META" && <section aria-labelledby="ad-image-heading" className="space-y-3 rounded-xl border border-[var(--nx-border)] p-4">
              <h3 id="ad-image-heading" className="font-semibold">Ad image</h3>
              <Label title="Upload image" help="JPEG or PNG up to 5 MB.">
                <input type="file" accept="image/jpeg,image/png" className={field} onChange={e => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  void uploadImage(file);
                }} />
              </Label>
              <Label title="Image URL" help="Optional HTTPS image link.">
                <input className={field} type="url" value={form.creative.imageUrl?.startsWith("/") ? "" : form.creative.imageUrl ?? ""} onChange={e => {
                  setImageSource(null);
                  creative({ imageUrl: e.target.value || null });
                }} />
              </Label>
              {form.creative.imageUrl && <button type="button" className={button} onClick={() => {
                setImageSource(null);
                setImageRevision(value => value + 1);
                creative({ imageUrl: null });
              }}>Remove image</button>}
            </section>}
            {platform === "META" && canAi && manage && <AdImageVariants key={imageRevision} source={imageSource}
              preferredFormat={meta.placement === "FEED" ? "FEED" : "STORY"}
              onUse={imageUrl => creative({ imageUrl })} />}
          </>}
          {step === 3 && <><h2 className="text-lg font-semibold">Review your plan</h2><p className="text-sm text-[var(--nx-muted)]">Save a draft to run server validation. Ready for review is an internal status; provider approval and publication are separate.</p><dl className="grid gap-3 text-sm"><div><dt className="text-[var(--nx-muted)]">Objective</dt><dd>{platform === "META" ? metaObjectives[form.objective as keyof typeof metaObjectives] : form.objective.toLowerCase().replaceAll("_", " ")}</dd></div>{platform === "META" && <div><dt className="text-[var(--nx-muted)]">Creative</dt><dd>{meta.format.toLowerCase()} · {metaPlacements[meta.placement].label} · {metaPlacements[meta.placement].ratio}</dd></div>}<div><dt className="text-[var(--nx-muted)]">Countries</dt><dd>{form.countries || "Not set"}</dd></div><div><dt className="text-[var(--nx-muted)]">Planned total budget</dt><dd>{money(spend, form.currency)}</dd></div></dl>{dirty && <p role="status" className="text-sm">Unsaved changes. Save to refresh the readiness check.</p>}{saved && !dirty && <><h3 className="font-semibold">Server readiness check</h3>{saved.readinessIssues.length ? <ul aria-label="Plan readiness issues" className="list-disc space-y-1 pl-5 text-sm">{saved.readinessIssues.map(issue => <li key={issue}>{issue}</li>)}</ul> : <p role="status">All planner fields are complete.</p>}</>}<button type="button" className={`${button} nx-workspace-button-primary`} disabled={!saved || dirty || stale || (saved?.readinessIssues.length ?? 1) > 0} onClick={() => void save(true)}>Mark ready for review</button></>}
        </fieldset>
        {step === 2 && canAi && manage && <section className="space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4" aria-label="AI creative assistant"><h3 className="font-semibold">Draft with AI</h3><p className="text-xs text-[var(--nx-muted)]">Optional text drafting uses your own text provider with Copywriting enabled. Your provider bills generation directly. Review and insert the suggestion yourself; manual creative fields work without AI.</p><CustomerAiSetupNotice {...copyAi} canManage={canManageAi} /><Label title="AI draft field"><select className={field} disabled={aiBusy || busy} value={aiTarget} onChange={e => { setAiTarget(e.target.value as typeof aiTarget); setAiText(""); }}>{(platform === "META" ? ["headline", "primaryText", "description"] : ["headline", "description"]).map(target => <option key={target} value={target}>{target === "primaryText" ? "Primary text" : target}</option>)}</select></Label><Label title="What should the ad say?"><textarea className={field} disabled={busy || aiBusy} maxLength={1700} value={aiPrompt} onChange={e => setAiPrompt(e.target.value)} /></Label><button type="button" className={button} disabled={busy || aiBusy || !copyAi.available || aiPrompt.trim().length < 5} onClick={() => void generate()}>{aiBusy ? "Drafting…" : "Generate suggestion"}</button>{aiText && <><Label title="AI suggestion"><textarea className={field} rows={5} value={aiText} onChange={e => setAiText(e.target.value)} /></Label><button type="button" className={button} disabled={busy} onClick={() => { const limit = aiTarget === "primaryText" ? 2000 : 200; if (aiText.length > limit) { setError(`Shorten the suggestion to ${limit} characters before inserting.`); return; } creative({ [aiTarget]: aiText }); }}>Use suggestion</button></>}</section>}
        <div className="flex flex-wrap items-center gap-2"><button type="button" className={`${button} nx-workspace-button-primary`} disabled={!manage || busy || stale} onClick={() => void save(false)}>{busy ? "Saving…" : "Save draft"}</button>{step < 3 && <button type="button" className={button} onClick={() => setStep(step + 1)}>Next step</button>}<span className="text-xs text-[var(--nx-muted)]">{dirty ? "Unsaved changes" : saved ? saved.status === "DRAFT" ? "Saved draft" : "Ready for review" : "New plan"}</span></div>
      </section>
      <aside className="min-w-0 space-y-4"><section className="nx-surface space-y-4 p-5" aria-label="Ad creative preview"><p className="text-xs font-semibold uppercase tracking-widest text-[var(--nx-muted)]">{platform === "META" ? "Meta" : "Google search"} · Draft preview</p><p className="break-words font-semibold">{form.businessName || "Your business"}</p><div className="space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4"><h2 className="break-words text-xl font-semibold">{form.creative.headline || "Your headline"}</h2><p className="whitespace-pre-wrap break-words text-sm">{platform === "META" ? form.creative.primaryText || "Your primary ad text" : form.creative.description || "Your ad description"}</p>{imagePreview && <Image unoptimized src={imagePreview} alt="Ad image preview" width={720} height={900} referrerPolicy="no-referrer" style={{ aspectRatio: metaPlacements[meta.placement].preview }} className="h-auto w-full rounded-lg object-contain" />}
          {platform === "META" && form.creative.description && <p className="break-words text-xs text-[var(--nx-muted)]">{form.creative.description}</p>}<p className="text-sm font-medium text-[var(--ag-green-strong)]">{form.creative.callToAction.toLowerCase().replaceAll("_", " ")}</p></div><p className="text-sm text-[var(--nx-muted)]">Planned budget: <strong className="text-[var(--nx-text)]">{money(spend, form.currency)}</strong></p><p className="text-xs text-[var(--nx-muted)]">A planning estimate before provider taxes, fees and delivery variations.</p></section><section role="note" className="nx-surface space-y-2 border-amber-500 p-5"><h2 className="font-semibold">Live publication is unavailable</h2><p className="text-sm leading-6 text-[var(--nx-muted)]">This planner saves your objective, audience, creative and budget. It does not create an active provider ad or spend money. Connected account reporting remains available separately.</p></section></aside>
    </div>
  </div>;
}

export default function AdsPlannerPage() {
  const auth = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  if (auth.loading || !auth.user) return <PortalLoading label="Loading Ads planner…" />;
  const { user, access, features, products, signOut } = auth;
  const can = (p: Permission) => RolePermissions[user.role].includes(p) && (!access || access.permissions.includes(p));
  const canView = (p: Platform) => features?.adsIntegration !== false && can(p === "META" ? Permissions.META_ADS_VIEW : Permissions.GOOGLE_ADS_VIEW);
  const canManage = (p: Platform) => canView(p) && can(p === "META" ? Permissions.META_ADS_MANAGE : Permissions.GOOGLE_ADS_MANAGE);
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <header className="nx-surface mb-5 space-y-2 p-5 sm:p-6">
      <h1 className="text-2xl font-bold text-[var(--nx-text)]">Ads planner</h1>
      <p className="max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">Prepare your Meta and Google ad creative and review the budget.</p>
    </header>
    {canView("META") || canView("GOOGLE") ? (
      <Suspense fallback={<p role="status" className="p-5 text-sm">Loading Ads planner…</p>}>
        <Planner key={`${user.id}:${user.tenantId}:${user.role}`} canView={canView} canManage={canManage} canAi={features?.aiStudio !== false && can(Permissions.CAMPAIGN_CREATE)} canManageAi={can(Permissions.AI_PROVIDER_MANAGE)} />
      </Suspense>
    ) : <p role="status" className="nx-surface p-5 text-[var(--nx-text)]">Ads planning requires advertising access for this business account.</p>}
  </DashboardShell>;
}
