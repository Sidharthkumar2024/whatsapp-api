"use client";

import Link from "next/link";
import { ArrowUpRight, Clock3, MessageCircle, Moon, Save } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface Settings {
  welcomeEnabled: boolean;
  welcomeText: string;
  welcomeFlowId: string | null;
  awayEnabled: boolean;
  awayText: string;
  awayEveryHours: number;
}
interface FlowOption {
  id: string;
  name: string;
}
interface Hours {
  enabled: boolean;
  openNow: boolean;
}
type MessageType = "welcome" | "away";
type SaveState = { saving?: boolean; message?: string; error?: string };

const MAX = 1024;
const endpoint = "/api/v1/inbox-auto-reply";
const field = "nx-workspace-field mt-1.5 block w-full";
const link = "inline-flex items-center gap-1 font-semibold text-[var(--ag-green-strong)] underline-offset-2 hover:underline";

function messageFields(settings: Settings, type: MessageType): Partial<Settings> {
  return type === "welcome"
    ? { welcomeEnabled: settings.welcomeEnabled, welcomeText: settings.welcomeText, welcomeFlowId: settings.welcomeFlowId }
    : { awayEnabled: settings.awayEnabled, awayText: settings.awayText, awayEveryHours: settings.awayEveryHours };
}

function MessageCard({ type, enabled, onToggle, description, feedback, onSubmit, children }: {
  type: MessageType;
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  description: string;
  feedback: SaveState;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  children: ReactNode;
}) {
  const title = type === "welcome" ? "Welcome message" : "Away message";
  const Icon = type === "welcome" ? MessageCircle : Moon;
  const heading = `${type}-message-heading`;
  return (
    <form aria-labelledby={heading} onSubmit={onSubmit} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
      <fieldset disabled={feedback.saving} className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start gap-3 border-b border-[var(--nx-border)] p-4 sm:p-5">
          <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${type === "welcome" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300"}`}>
            <Icon aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id={heading} className="text-base font-semibold leading-6 text-[var(--nx-text)]">{title}</h2>
            <p className="mt-0.5 text-sm leading-5 text-[var(--nx-muted)]">{description}</p>
          </div>
          <label className="relative flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg text-xs font-semibold text-[var(--nx-muted)] has-[:disabled]:cursor-wait">
            <input type="checkbox" role="switch" aria-label={title} checked={enabled} onChange={(event) => onToggle(event.target.checked)} className="peer absolute inset-0 z-10 size-full cursor-pointer opacity-0" />
            <span aria-hidden="true" className="relative h-5 w-9 rounded-full bg-slate-500 transition-colors after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-emerald-700 peer-checked:after:translate-x-4 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ag-green-strong)]" />
            <span aria-hidden="true" className="w-5">{enabled ? "On" : "Off"}</span>
          </label>
        </div>
        <div className="flex-1 space-y-4 p-4 sm:p-5">{children}</div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nx-border)] px-4 py-3 sm:px-5">
          <div className="min-w-0 text-xs">
            {feedback.error && <p role="alert" className="text-red-700 dark:text-red-300">{feedback.error}</p>}
            {feedback.message && <p role="status" className="text-[var(--ag-green-strong)]">{feedback.message}</p>}
          </div>
          <button type="submit" className="ml-auto inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl bg-emerald-700 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-60">
            <Save aria-hidden="true" className="size-4" />{feedback.saving ? "Saving…" : `Save ${type} message`}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

function MessageText({ value, enabled, onChange, placeholder }: { value: string; enabled: boolean; onChange: (value: string) => void; placeholder: string }) {
  return (
    <label className="block text-sm font-medium text-[var(--nx-text)]">Message
      <textarea rows={4} required={enabled} maxLength={MAX} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className={`${field} resize-y py-2`} />
      <span aria-hidden="true" className="mt-1 block text-right text-xs font-normal tabular-nums text-[var(--nx-muted)]">{value.length}/{MAX}</span>
    </label>
  );
}

export default function AutoRepliesPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [flows, setFlows] = useState<FlowOption[]>([]);
  const [hours, setHours] = useState<Hours | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<MessageType, SaveState>>({ welcome: {}, away: {} });
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoadError(null);
    void api.get<Settings>(endpoint).then((data) => {
      if (active) setSettings(data);
    }).catch((error: unknown) => {
      if (active) setLoadError(error instanceof ApiClientError ? error.message : "Unable to load welcome and away messages.");
    });
    void api.get<FlowOption[]>("/api/v1/flows").then((data) => {
      if (active) setFlows(data);
    }).catch(() => {});
    void api.get<Hours>("/api/v1/business-hours").then((data) => {
      if (active) setHours(data);
    }).catch(() => {});
    return () => { active = false; };
  }, [userId]);

  function patch(type: MessageType, change: Partial<Settings>) {
    setFeedback((current) => ({ ...current, [type]: {} }));
    setSettings((current) => (current ? { ...current, ...change } : current));
  }

  async function save(type: MessageType, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || feedback[type].saving) return;
    setFeedback((current) => ({ ...current, [type]: { saving: true } }));
    try {
      const saved = await api.put<Settings>(endpoint, messageFields(settings, type));
      setSettings((current) => current ? { ...current, ...messageFields(saved, type) } : current);
      setFeedback((current) => ({ ...current, [type]: { message: "Saved" } }));
    } catch (error) {
      setFeedback((current) => ({ ...current, [type]: { error: error instanceof ApiClientError ? error.message : "Unable to save." } }));
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5">
        <h1 className="text-xl font-semibold text-[var(--nx-text)] sm:text-2xl">Welcome &amp; away messages</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">
          Reply automatically when a chatbot or AI agent hasn&apos;t answered. Use <code className="rounded bg-[var(--nx-surface-raised)] px-1 py-0.5">{"{{name}}"}</code> to include the customer&apos;s name.
        </p>
      </header>

      {loadError && <div role="alert" className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-[var(--nx-text)]">{loadError}</div>}
      {!settings ? !loadError && <p className="text-sm text-[var(--nx-muted)]">Loading…</p> : (
        <div className="grid max-w-6xl gap-4 xl:grid-cols-2">
          <MessageCard type="welcome" enabled={settings.welcomeEnabled} onToggle={(welcomeEnabled) => patch("welcome", { welcomeEnabled })}
            description="Greet a customer the first time they message you." feedback={feedback.welcome} onSubmit={(event) => void save("welcome", event)}>
            <MessageText enabled={settings.welcomeEnabled} value={settings.welcomeText} onChange={(welcomeText) => patch("welcome", { welcomeText })}
              placeholder="Hi {{name}}, thanks for messaging us! How can we help?" />
            <label className="block text-sm font-medium text-[var(--nx-text)]">Continue in a chatbot <span className="font-normal text-[var(--nx-muted)]">(optional)</span>
              <select value={settings.welcomeFlowId ?? ""} onChange={(event) => patch("welcome", { welcomeFlowId: event.target.value || null })} className={`${field} nx-workspace-select min-h-10`}>
                <option value="">Send the welcome message only</option>
                {settings.welcomeFlowId && !flows.some((flow) => flow.id === settings.welcomeFlowId) &&
                  <option value={settings.welcomeFlowId}>Previously selected chatbot</option>}
                {flows.map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}
              </select>
            </label>
          </MessageCard>

          <MessageCard type="away" enabled={settings.awayEnabled} onToggle={(awayEnabled) => patch("away", { awayEnabled })}
            description="Let customers know when they reach you outside business hours." feedback={feedback.away} onSubmit={(event) => void save("away", event)}>
            <MessageText enabled={settings.awayEnabled} value={settings.awayText} onChange={(awayText) => patch("away", { awayText })}
              placeholder="Hi {{name}}, we're closed right now and will reply when we open." />
            <label className="block text-sm font-medium text-[var(--nx-text)]">Send at most once every
              <span className="mt-1.5 flex items-center gap-2">
                <input type="number" required min={1} max={168} aria-label="Hours between away messages" value={settings.awayEveryHours}
                  onChange={(event) => patch("away", { awayEveryHours: event.target.valueAsNumber || 0 })}
                  className="nx-workspace-field w-20" />
                <span className="font-normal text-[var(--nx-muted)]">hours per chat</span>
              </span>
            </label>
            {hours && (
              <div className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs leading-5 ${hours.enabled ? "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]" : "border-amber-500/30 bg-amber-500/10 text-[var(--nx-text)]"}`}>
                <Clock3 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <p>{hours.enabled ? <>Workspace is currently <strong>{hours.openNow ? "open" : "closed"}</strong>. </> : "Away messages start sending once business hours are enabled. "}
                  <Link href="/settings/business-hours" className={link}>{hours.enabled ? "Edit business hours" : "Set business hours"}<ArrowUpRight aria-hidden="true" className="size-3" /></Link>
                </p>
              </div>
            )}
          </MessageCard>
        </div>
      )}
    </DashboardShell>
  );
}
