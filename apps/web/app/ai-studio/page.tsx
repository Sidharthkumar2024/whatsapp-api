"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { useCustomerTextAi } from "../../src/hooks/useCustomerTextAi";
import { CustomerAiSetupNotice } from "../../src/components/CustomerAiSetupNotice";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { useI18n } from "../../src/i18n/I18nProvider";

const CHANNELS = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "facebook_ad", label: "Facebook Ad" },
  { value: "google_ad", label: "Google Search Ad" },
  { value: "instagram_caption", label: "Instagram Caption" },
  { value: "email", label: "Email" },
  { value: "sms", label: "SMS" },
] as const;

const TONES = [
  { value: "professional", label: "Professional" },
  { value: "friendly", label: "Friendly" },
  { value: "casual", label: "Casual" },
  { value: "urgent", label: "Urgent" },
  { value: "playful", label: "Playful" },
] as const;

interface Variant {
  id: string;
  text: string;
}

export default function AiStudioPage() {
  const { t } = useI18n();
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const canGenerate = Boolean(user && features?.aiStudio !== false && RolePermissions[user.role].includes(Permissions.CAMPAIGN_CREATE) && (!access || access.permissions.includes(Permissions.CAMPAIGN_CREATE)));
  const canManage = Boolean(user && RolePermissions[user.role].includes(Permissions.AI_PROVIDER_MANAGE) && (!access || access.permissions.includes(Permissions.AI_PROVIDER_MANAGE)));
  const connection = useCustomerTextAi("/api/v1/ai/copy/capabilities", canGenerate);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const [notice, setNotice] = useState("");
  const [prompt, setPrompt] = useState("");
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]["value"]>("whatsapp");
  const [tone, setTone] = useState<(typeof TONES)[number]["value"]>("friendly");
  const [audience, setAudience] = useState("");
  const [variants, setVariants] = useState<Variant[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function generate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!connection.available || busy || running.current || !canGenerate) return;
    const controller = new AbortController(); running.current = controller;
    const session = captureBrowserSession();
    setErr(null); setNotice("");
    setBusy(true);
    try {
      const data = await api.post<{ variants: Variant[] }>("/api/v1/ai/copy", {
        prompt,
        channel,
        tone,
        audienceDescription: audience || undefined,
        variantCount: 3,
      }, { signal: controller.signal });
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setVariants(data.variants);
    } catch (e) {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setErr(e instanceof ApiClientError ? e.message : t("aiStudio.failed"));
    } finally {
      if (running.current === controller) running.current = null;
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setNotice("Draft copied. Review it in the destination editor before sending or publishing."); }
    catch { setNotice("Copy was blocked. Select the draft text and copy it manually."); }
  }

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">{t("common.loading")}</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">{t("aiStudio.title")}</h1>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Create text drafts for messages, captions, emails and ads. Choose a channel and tone, then review and copy a variant into its editor. Nothing is sent or published here.</p>
      </header>

      <section aria-label="How AI Studio works" className="nx-surface mb-5 space-y-3 p-5">
        <h2 className="font-semibold">Your copywriting workspace</h2>
        <p className="text-sm text-[var(--nx-muted)]">Connect your own text AI provider and enable Copywriting. Your provider bills generation directly; this tool does not use the platform’s AI key or debit a Nexa Flow wallet. Image editing has its own OpenAI connection requirements in Ads planner.</p>
        <CustomerAiSetupNotice {...connection} canManage={canManage} />
      </section>
      <form
        onSubmit={generate}
        className="nx-surface grid gap-4 p-5 md:grid-cols-3"
      >
        <div className="md:col-span-3">
          <label htmlFor="ai-copy-prompt" className="block text-sm font-medium text-[var(--nx-text)]">
            {t("aiStudio.messageLabel")}
          </label>
          <textarea
            id="ai-copy-prompt"
            minLength={5}
            maxLength={2000}
            required
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t("aiStudio.messagePlaceholder")}
            className="nx-workspace-field mt-1 min-h-11 w-full"
          />
        </div>
        <div>
          <label htmlFor="ai-copy-channel" className="block text-sm font-medium text-[var(--nx-text)]">
            {t("aiStudio.channelLabel")}
          </label>
          <select
            id="ai-copy-channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value as typeof channel)}
            className="nx-workspace-field mt-1 min-h-11 w-full"
          >
            {CHANNELS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ai-copy-tone" className="block text-sm font-medium text-[var(--nx-text)]">
            {t("aiStudio.toneLabel")}
          </label>
          <select
            id="ai-copy-tone"
            value={tone}
            onChange={(e) => setTone(e.target.value as typeof tone)}
            className="nx-workspace-field mt-1 min-h-11 w-full"
          >
            {TONES.map((tn) => (
              <option key={tn.value} value={tn.value}>
                {t("aiStudio.tone." + tn.value)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ai-copy-audience" className="block text-sm font-medium text-[var(--nx-text)]">
            {t("aiStudio.audienceLabel")}
          </label>
          <input
            id="ai-copy-audience"
            maxLength={400}
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            placeholder={t("aiStudio.audiencePlaceholder")}
            className="nx-workspace-field mt-1 min-h-11 w-full"
          />
        </div>
        <div className="md:col-span-3 flex justify-end">
          <button
            type="submit"
            disabled={busy || !connection.available}
            className="rounded-md bg-emerald-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? t("aiStudio.generating") : t("aiStudio.generate")}
          </button>
        </div>
      </form>

      {err && (
        <div role="alert" className="nx-status-danger mt-4 rounded-xl border p-3 text-sm">
          {err}
        </div>
      )}

      {notice && <p role="status" className="mt-4 text-sm text-[var(--nx-text)]">{notice}</p>}
      {variants.length > 0 && (
        <section className="mt-6 space-y-3">
          <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--nx-muted)]">
            {t("aiStudio.variants")}
          </h2>
          {variants.map((v, i) => (
            <div
              key={v.id}
              className="nx-surface p-4 text-sm"
            >
              <div className="mb-2 text-xs font-medium uppercase tracking-wide text-emerald-700">
                {t("aiStudio.variantN", { n: i + 1 })}
              </div>
              <p className="whitespace-pre-wrap">{v.text}</p>
              <button
                type="button"
                onClick={() => void copy(v.text)}
                className="nx-workspace-button mt-3 min-h-10 px-3 text-xs"
              >
                {t("aiStudio.copy")}
              </button>
            </div>
          ))}
        </section>
      )}
    </DashboardShell>
  );
}
