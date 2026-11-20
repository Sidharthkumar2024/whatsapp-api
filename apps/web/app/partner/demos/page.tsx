"use client";

import { ArrowUpRight, Copy, Plus, RefreshCcw, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { ApiClientError, api } from "../../../src/lib/api";

interface DemoTenantRow {
  id: string;
  tenantId: string;
  demoUrl?: string;
  expiresAt: string;
  renewalCount: number;
  createdAt: string;
  tenant: {
    name: string;
    status: string;
    _count: { contacts: number; users: number };
  };
}

interface DemoCreateResult {
  tenantId: string;
  demoTenantId: string;
  demoUrl: string;
  expiresAt: string;
  credentials: { email: string; password: string };
  renewalCount: number;
}

interface DemoRecommendation {
  demoId: string;
  tenantName: string;
  score: number;
  stage: "COLD" | "NURTURE" | "WARM" | "HOT" | "EXPIRED";
  recommendedAction:
    | "CONVERT_NOW"
    | "SCHEDULE_CALL"
    | "EXTEND_DEMO"
    | "NUDGE_USAGE"
    | "REACTIVATE_DEMO"
    | "ARCHIVE";
  subject: string;
  message: string;
  reasoning: string;
  aiUsed: boolean;
  aiFallbackReason?: string;
  signals: {
    daysToExpire: number;
    contacts: number;
    users: number;
    campaigns: number;
    messages: number;
    inboundMessages: number;
  };
}

interface DemoSeedPlan {
  industry?: string;
  contacts?: Array<{
    name: string;
    phoneNumber: string;
    email?: string;
    tags?: string[];
  }>;
  templates?: Array<{
    name: string;
    bodyText: string;
    category?: "MARKETING" | "UTILITY" | "AUTHENTICATION";
    headerText?: string;
    footerText?: string;
    language?: string;
  }>;
  campaignName?: string;
  leadTitle?: string;
  leadValue?: number;
  agentPersona?: {
    name: string;
    role: string;
    systemPrompt: string;
  };
  welcomeMessage?: string;
}

interface DemoBlueprintResult {
  blueprint: DemoSeedPlan;
  source: "ai" | "fallback";
  rationale?: string;
}

export default function PartnerDemosPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });
  const [demos, setDemos] = useState<DemoTenantRow[]>([]);
  const [recommendations, setRecommendations] = useState<Record<string, DemoRecommendation>>({});
  const [created, setCreated] = useState<DemoCreateResult | null>(null);
  const [demoName, setDemoName] = useState("");
  const [brief, setBrief] = useState({
    prospectName: "",
    industry: "salon",
    goals: "",
    scale: "",
    channels: "WhatsApp",
    language: "en",
  });
  const [blueprint, setBlueprint] = useState<DemoBlueprintResult | null>(null);
  const [blueprintJson, setBlueprintJson] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [renderedAt] = useState(Date.now);

  async function load() {
    try {
      setErr(null);
      const data = await api.get<DemoTenantRow[]>("/api/v1/partner/demo?limit=50");
      setDemos(data);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to load demos");
    }
  }

  useEffect(() => {
    if (user) void load();
  }, [user]);

  async function createDemo() {
    if (!demoName.trim()) return;
    setBusy("create");
    setErr(null);
    try {
      const result = await api.post<DemoCreateResult>("/api/v1/partner/demo/create", {
        demoName: demoName.trim(),
        expiryDays: 30,
      });
      setCreated(result);
      setDemoName("");
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to create demo");
    } finally {
      setBusy(null);
    }
  }

  async function generateBlueprint() {
    if (!brief.prospectName.trim() || !brief.industry.trim()) return;
    setBusy("blueprint");
    setErr(null);
    try {
      const result = await api.post<DemoBlueprintResult>("/api/v1/partner/demo/blueprint", {
        prospectName: brief.prospectName.trim(),
        industry: brief.industry.trim(),
        goals: brief.goals.trim() || undefined,
        scale: brief.scale.trim() || undefined,
        channels: brief.channels.trim() || undefined,
        language: brief.language.trim() || "en",
      });
      setBlueprint(result);
      setBlueprintJson(JSON.stringify(result.blueprint, null, 2));
      if (!demoName.trim()) {
        setDemoName(`${brief.prospectName.trim()} Demo`);
      }
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to generate demo blueprint");
    } finally {
      setBusy(null);
    }
  }

  async function createBlueprintDemo() {
    if (!blueprintJson.trim()) return;
    setBusy("create-blueprint");
    setErr(null);
    try {
      const parsed = JSON.parse(blueprintJson) as DemoSeedPlan;
      const result = await api.post<DemoCreateResult>(
        "/api/v1/partner/demo/create-with-blueprint",
        {
          demoName: demoName.trim() || `${brief.prospectName.trim() || "Prospect"} Demo`,
          expiryDays: 30,
          blueprint: parsed,
        },
      );
      setCreated(result);
      setDemoName("");
      setBlueprint(null);
      setBlueprintJson("");
      await load();
    } catch (e) {
      if (e instanceof SyntaxError) {
        setErr("Blueprint JSON is invalid. Fix the JSON before creating the demo.");
      } else {
        setErr(e instanceof ApiClientError ? e.message : "Failed to create blueprint demo");
      }
    } finally {
      setBusy(null);
    }
  }

  async function recommend(id: string) {
    setBusy(id);
    setErr(null);
    try {
      const rec = await api.post<DemoRecommendation>(
        `/api/v1/partner/demo/${id}/recommend-conversion`,
        { useAi: true },
      );
      setRecommendations((prev) => ({ ...prev, [id]: rec }));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to recommend follow-up");
    } finally {
      setBusy(null);
    }
  }

  async function renew(id: string) {
    setBusy(`renew:${id}`);
    setErr(null);
    try {
      await api.post(`/api/v1/partner/demo/${id}/renew`, { expiryDays: 30 });
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to renew demo");
    } finally {
      setBusy(null);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this demo account? This cannot be undone.")) return;
    setBusy(`delete:${id}`);
    setErr(null);
    try {
      await api.delete(`/api/v1/partner/demo/${id}`);
      setRecommendations((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to delete demo");
    } finally {
      setBusy(null);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-center text-sm text-[var(--nx-muted)]">Loading demos...</div>;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-8 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-700">Automation-first</p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[var(--nx-text)]">Demo-to-Paid Engine</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            Track sandbox activity, score conversion readiness, and generate the next partner follow-up.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <input
            value={demoName}
            onChange={(e) => setDemoName(e.target.value)}
            aria-label="Demo account name"
            placeholder="Demo account name"
            className="min-h-12 min-w-0 flex-1 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)] outline-none focus:border-indigo-500 sm:w-72"
          />
          <button
            onClick={createDemo}
            disabled={busy === "create" || !demoName.trim()}
            className="min-h-12 inline-flex items-center gap-2 rounded-lg bg-[#0b8560] px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-black/5 hover:bg-[#0b7454] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Create
          </button>
        </div>
      </div>

      <div className="mb-6 rounded-xl border border-violet-500/20 bg-[var(--nx-surface)] p-5 shadow-xl shadow-black/5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/20 bg-violet-500/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
              <Sparkles className="h-3.5 w-3.5" />
              AI Demo Builder
            </div>
            <h2 className="mt-3 text-lg font-black tracking-tight text-[var(--nx-text)]">
              Generate a tailored demo account from a prospect brief
            </h2>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">
              Build contacts, templates, a starter campaign, lead example, and AI agent persona before creating the sandbox.
            </p>
          </div>
          {blueprint && (
            <span className="w-fit rounded-full border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--nx-text)]">
              Source: {blueprint.source}
            </span>
          )}
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-[0.85fr_1.15fr]">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-[var(--nx-text)]">
              Prospect name
              <input
                value={brief.prospectName}
                onChange={(e) => setBrief((prev) => ({ ...prev, prospectName: e.target.value }))}
                placeholder="Cutz & Bangs"
                className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)] outline-none focus:border-violet-500"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--nx-text)]">
              Industry
              <input
                value={brief.industry}
                onChange={(e) => setBrief((prev) => ({ ...prev, industry: e.target.value }))}
                placeholder="salon, clinic, real estate"
                className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)] outline-none focus:border-violet-500"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--nx-text)] sm:col-span-2">
              Goals
              <textarea
                value={brief.goals}
                onChange={(e) => setBrief((prev) => ({ ...prev, goals: e.target.value }))}
                placeholder="Book appointments, recover missed leads, send reminders..."
                rows={3}
                className="min-h-28 mt-1 w-full resize-none rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)] outline-none focus:border-violet-500"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--nx-text)]">
              Scale
              <input
                value={brief.scale}
                onChange={(e) => setBrief((prev) => ({ ...prev, scale: e.target.value }))}
                placeholder="2 branches, 5 agents"
                className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)] outline-none focus:border-violet-500"
              />
            </label>
            <label className="text-xs font-semibold text-[var(--nx-text)]">
              Channels
              <input
                value={brief.channels}
                onChange={(e) => setBrief((prev) => ({ ...prev, channels: e.target.value }))}
                placeholder="WhatsApp, Instagram"
                className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)] outline-none focus:border-violet-500"
              />
            </label>
            <button
              onClick={generateBlueprint}
              disabled={busy === "blueprint" || !brief.prospectName.trim() || !brief.industry.trim()}
              className="min-h-12 inline-flex items-center justify-center gap-2 rounded-lg bg-[#0b8560] px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-black/5 hover:bg-[#0b7454] disabled:opacity-50 sm:col-span-2"
            >
              <Sparkles className="h-4 w-4" />
              {busy === "blueprint" ? "Generating..." : "Generate blueprint"}
            </button>
          </div>

          <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            {blueprint ? (
              <div className="space-y-4">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div>
                    <h3 className="text-sm font-bold text-[var(--nx-text)]">
                      {blueprint.blueprint.campaignName ?? "Demo blueprint"}
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">
                      {blueprint.rationale ?? "Review the generated plan, edit JSON if needed, then create the sandbox."}
                    </p>
                  </div>
                  <button
                    onClick={createBlueprintDemo}
                    disabled={busy === "create-blueprint" || !blueprintJson.trim()}
                    className="min-h-12 inline-flex w-fit items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    {busy === "create-blueprint" ? "Creating..." : "Create from blueprint"}
                  </button>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <BlueprintMetric
                    label="Contacts"
                    value={blueprint.blueprint.contacts?.length ?? 0}
                  />
                  <BlueprintMetric
                    label="Templates"
                    value={blueprint.blueprint.templates?.length ?? 0}
                  />
                  <BlueprintMetric
                    label="Lead value"
                    value={blueprint.blueprint.leadValue ?? 0}
                  />
                </div>
                <div className="grid gap-3 lg:grid-cols-2">
                  <div className="space-y-2">
                    {(blueprint.blueprint.templates ?? []).slice(0, 3).map((template) => (
                      <div key={template.name} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3">
                        <div className="text-xs font-bold text-[var(--nx-text)]">{template.name}</div>
                        <p className="mt-1 line-clamp-2 text-xs leading-5 text-[var(--nx-muted)]">{template.bodyText}</p>
                      </div>
                    ))}
                  </div>
                  <textarea
                    value={blueprintJson}
                    onChange={(e) => setBlueprintJson(e.target.value)}
                    spellCheck={false}
                    rows={9}
                    className="min-h-56 w-full resize-y rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 font-mono text-xs leading-5 text-[var(--nx-text)] outline-none focus:border-violet-500"
                  />
                </div>
              </div>
            ) : (
              <div className="flex h-full min-h-80 items-center justify-center rounded-lg border border-dashed border-[var(--nx-border)] p-6 text-center">
                <div>
                  <Sparkles className="mx-auto h-8 w-8 text-indigo-700" />
                  <h3 className="mt-3 text-sm font-bold text-[var(--nx-text)]">Blueprint preview appears here</h3>
                  <p className="mt-1 max-w-md text-xs leading-5 text-[var(--nx-muted)]">
                    Generate a prospect-specific demo before provisioning, or use the quick create box above for the default seed.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {err && (
        <div className="mb-5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700">
          {err}
        </div>
      )}

      {created && (
        <div className="mb-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-sm text-emerald-800">
          <div className="mb-2 font-semibold">Demo created. Save these one-time credentials.</div>
          <div className="grid gap-2 md:grid-cols-3">
            <Copyable label="Sign-in URL" value={created.demoUrl} />
            <Copyable label="Email" value={created.credentials.email} />
            <Copyable label="Password" value={created.credentials.password} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <DemoSignInLink demoUrl={created.demoUrl} />
            <p className="text-xs">Use a private window to sign in with the demo credentials.</p>
          </div>
        </div>
      )}

      <div className="grid gap-5">
        {demos.map((demo) => {
          const rec = recommendations[demo.id];
          const daysLeft = Math.ceil((new Date(demo.expiresAt).getTime() - renderedAt) / 86_400_000);
          return (
            <div key={demo.id} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-xl shadow-black/5">
              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-lg font-bold text-[var(--nx-text)]">{demo.tenant.name}</h2>
                    <span className={daysLeft < 0 ? "rounded-full bg-rose-500/10 px-2 py-0.5 text-xs font-semibold text-rose-700" : "rounded-full bg-[var(--nx-surface-raised)] px-2 py-0.5 text-xs font-semibold text-[var(--nx-text)]"}>
                      {daysLeft < 0 ? "Expired" : `${daysLeft} days left`}
                    </span>
                    <span className="rounded-full bg-[var(--nx-surface-raised)] px-2 py-0.5 text-xs font-semibold text-[var(--nx-text)]">
                      {demo.tenant.status}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-4 text-xs text-[var(--nx-muted)]">
                    <span>{demo.tenant._count.users} user(s)</span>
                    <span>{demo.tenant._count.contacts} contact(s)</span>
                    <span>Renewed {demo.renewalCount}/2</span>
                    <span>Created {new Date(demo.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => recommend(demo.id)}
                    disabled={busy === demo.id}
                    className="min-h-12 inline-flex items-center gap-2 rounded-lg bg-[#0b8560] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0b7454] disabled:opacity-50"
                  >
                    <Sparkles className="h-4 w-4" />
                    Score
                  </button>
                  <button
                    onClick={() => renew(demo.id)}
                    disabled={busy === `renew:${demo.id}` || demo.renewalCount >= 2}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--nx-border)] px-3 py-2 text-xs font-semibold text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] disabled:opacity-50"
                  >
                    <RefreshCcw className="h-4 w-4" />
                    Renew
                  </button>
                  <button
                    onClick={() => remove(demo.id)}
                    disabled={busy === `delete:${demo.id}`}
                    className="inline-flex items-center gap-2 rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-500/10 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </button>
                </div>
              </div>

              {demo.demoUrl && demo.tenant.status === "ACTIVE" && new Date(demo.expiresAt).getTime() > renderedAt && (
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <DemoSignInLink demoUrl={demo.demoUrl} />
                  <Copyable label="Sign-in URL" value={demo.demoUrl} compact />
                </div>
              )}

              {rec && (
                <div className="mt-5 grid gap-4 border-t border-[var(--nx-border)] pt-5 lg:grid-cols-[220px_1fr]">
                  <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                    <div className="text-xs font-semibold uppercase tracking-wider text-[var(--nx-muted)]">Conversion score</div>
                    <div className="mt-2 text-4xl font-black text-[var(--nx-text)]">{rec.score}</div>
                    <div className="mt-1 text-sm font-semibold text-indigo-700">{rec.stage.replace("_", " ")}</div>
                    <div className="mt-4 h-2 rounded-full bg-[var(--nx-surface-raised)]">
                      <div className="h-full rounded-full bg-indigo-500" style={{ width: `${rec.score}%` }} />
                    </div>
                    <div className="mt-3 text-xs text-[var(--nx-muted)]">
                      {rec.signals.messages} messages, {rec.signals.campaigns} campaigns, {rec.signals.inboundMessages} inbound.
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                        {rec.recommendedAction.replaceAll("_", " ")}
                      </span>
                      {rec.aiUsed ? (
                        <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-800">AI polished</span>
                      ) : (
                        <span className="rounded-full bg-[var(--nx-surface-raised)] px-2 py-0.5 text-xs font-semibold text-[var(--nx-text)]">rules-based</span>
                      )}
                    </div>
                    <h3 className="mt-3 text-base font-bold text-[var(--nx-text)]">{rec.subject}</h3>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--nx-text)]">{rec.message}</p>
                    <p className="mt-3 text-xs leading-5 text-[var(--nx-muted)]">{rec.reasoning}</p>
                    {rec.aiFallbackReason && (
                      <p className="mt-2 text-xs text-amber-800">AI fallback: {rec.aiFallbackReason}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {demos.length === 0 && (
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-10 text-center text-sm text-[var(--nx-muted)]">
            No demo accounts yet. Create one for a prospect above.
          </div>
        )}
      </div>
    </PartnerShell>
  );
}

function DemoSignInLink({ demoUrl }: { demoUrl: string }) {
  return (
    <a href={demoUrl} target="_blank" rel="noopener noreferrer" className="nx-workspace-button min-h-11 px-3">
      Open demo sign-in <ArrowUpRight aria-hidden="true" className="size-4" />
    </a>
  );
}

function Copyable({ label, value, compact = false }: { label: string; value: string; compact?: boolean }) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");
  async function copyValue() {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("error");
    }
  }
  if (compact) {
    return (
      <>
        <button type="button" onClick={() => void copyValue()} className="nx-workspace-button min-h-11 px-3">
          <Copy aria-hidden="true" className="size-4" /> Copy sign-in link
        </button>
        {copyStatus !== "idle" && <span role="status" className="text-xs text-[var(--nx-muted)]">
          {copyStatus === "copied" ? "Link copied" : "Copy failed. Open the link to copy its address."}
        </span>}
      </>
    );
  }
  return (
    <button
      type="button"
      aria-label={`Copy ${label}`}
      onClick={() => void copyValue()}
      className="flex min-h-12 items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-left"
    >
      <span className="min-w-0">
        <span className="block text-[10px] uppercase tracking-wider text-emerald-800">{label}</span>
        <span className="block truncate font-mono text-xs text-emerald-800">{value}</span>
        <span role="status" className="mt-1 block text-xs text-emerald-800">{copyStatus === "copied" ? "Copied" : copyStatus === "error" ? "Copy failed. Select the value to copy it." : "Click to copy"}</span>
      </span>
      <Copy className="h-4 w-4 shrink-0 text-emerald-800" />
    </button>
  );
}

function BlueprintMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--nx-muted)]">
        {label}
      </div>
      <div className="mt-1 text-xl font-black text-[var(--nx-text)]">
        {value.toLocaleString()}
      </div>
    </div>
  );
}
