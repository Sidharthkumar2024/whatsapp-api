"use client";

// AI Receptionist (Phase B differentiator). One switch that turns the
// WhatsApp number into an "AI employee": answers inbound, books
// appointments, collects payment, and asks for a review after the
// visit. Each capability already exists — this page orchestrates them.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { NxPageHeader, NxCard, NxField, NxInput, NxTextarea } from "../../src/components/ui/Nexa";
import { Bot, CalendarCheck, CreditCard, Star, MessageSquare } from "lucide-react";

interface ReceptionistConfig {
  enabled: boolean;
  autoReply: boolean;
  booking: boolean;
  payments: boolean;
  reviewRequest: boolean;
  reviewDelayHours: number;
  reviewLink: string | null;
  greeting: string | null;
  hasDefaultAgent: boolean;
}

const CAPABILITIES = [
  {
    key: "autoReply" as const,
    icon: MessageSquare,
    title: "Answer inbound messages",
    desc: "The default AI agent replies to WhatsApp DMs 24/7.",
  },
  {
    key: "booking" as const,
    icon: CalendarCheck,
    title: "Book appointments",
    desc: "Detect booking intent and schedule into your calendar.",
  },
  {
    key: "payments" as const,
    icon: CreditCard,
    title: "Collect payment",
    desc: "Send a payment link from your own gateway when an order is confirmed.",
  },
  {
    key: "reviewRequest" as const,
    icon: Star,
    title: "Ask for a review",
    desc: "After the visit, request feedback using your preferred review destination.",
  },
];

export default function AiReceptionistPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [config, setConfig] = useState<ReceptionistConfig | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    api
      .get<ReceptionistConfig>("/api/v1/receptionist")
      .then(setConfig)
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load."));
  }, [user]);

  async function save(patch: Partial<ReceptionistConfig>) {
    if (!config) return;
    setSaving(true);
    setErr(null);
    setNotice(null);
    try {
      const next = await api.put<ReceptionistConfig>("/api/v1/receptionist", patch);
      setConfig((prev) => ({ ...(prev as ReceptionistConfig), ...next }));
      setNotice("Saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell user={user} signOut={signOut}>
      <NxPageHeader
        kicker="Automation"
        title="AI Receptionist"
        subtitle="Your always-on AI employee — answers, books, collects payment, and asks for reviews on WhatsApp."
      />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>
      )}

      {config && (
        <div className="grid gap-6 lg:grid-cols-[1fr,340px]">
          <div className="space-y-6">
            {/* Master switch */}
            <NxCard className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-sm">
                  <Bot className="h-6 w-6" />
                </span>
                <div>
                  <p className="text-sm font-bold text-slate-950">
                    Receptionist is {config.enabled ? "ON" : "OFF"}
                  </p>
                  <p className="text-xs text-slate-500">
                    {config.enabled
                      ? "Answering and acting on inbound WhatsApp messages."
                      : "Turn on to let AI handle inbound conversations."}
                  </p>
                </div>
              </div>
              <button
                onClick={() => void save({ enabled: !config.enabled })}
                disabled={saving || !config.hasDefaultAgent}
                className={`relative h-7 w-12 rounded-full transition disabled:opacity-40 ${
                  config.enabled ? "bg-[#0b8560]" : "bg-slate-400"
                }`}
                role="switch"
                aria-checked={config.enabled}
                aria-label="Toggle receptionist"
              >
                <span
                  className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition ${
                    config.enabled ? "left-[22px]" : "left-0.5"
                  }`}
                />
              </button>
            </NxCard>

            {!config.hasDefaultAgent && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                Set a <strong>default AI agent</strong> in{" "}
                <a href="/ai-agents" className="font-semibold underline">AI Agents</a>{" "}
                first — the receptionist uses it to answer messages.
              </div>
            )}

            {/* Capability toggles */}
            <NxCard>
              <h2 className="text-sm font-bold text-slate-950">What the receptionist does</h2>
              <div className="mt-4 space-y-3">
                {CAPABILITIES.map((cap) => {
                  const Icon = cap.icon;
                  const on = config[cap.key];
                  return (
                    <div key={cap.key} className="flex items-center justify-between rounded-xl border border-slate-100 p-3">
                      <div className="flex items-center gap-3">
                        <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${on ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-400"}`}>
                          <Icon className="h-4.5 w-4.5" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-slate-900">{cap.title}</p>
                          <p className="text-xs text-slate-500">{cap.desc}</p>
                        </div>
                      </div>
                      <button
                        onClick={() => void save({ [cap.key]: !on } as Partial<ReceptionistConfig>)}
                        disabled={saving}
                        className={`relative h-6 w-11 rounded-full transition disabled:opacity-50 ${on ? "bg-[#0b8560]" : "bg-slate-400"}`}
                        role="switch"
                        aria-checked={on}
                        aria-label={`Toggle ${cap.title}`}
                      >
                        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${on ? "left-[22px]" : "left-0.5"}`} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </NxCard>

            {/* Review request config */}
            {config.reviewRequest && (
              <NxCard>
                <h2 className="text-sm font-bold text-slate-950">Review request</h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <NxField label="Wait after visit (hours)">
                    <NxInput
                      type="number"
                      min={0}
                      max={168}
                      defaultValue={config.reviewDelayHours}
                      onBlur={(e) => void save({ reviewDelayHours: Number(e.target.value) })}
                    />
                  </NxField>
                  <NxField label="Review destination URL" hint="The public page where customers should leave feedback.">
                    <NxInput
                      type="url"
                      placeholder="https://example.com/review"
                      defaultValue={config.reviewLink ?? ""}
                      onBlur={(e) => void save({ reviewLink: e.target.value || null })}
                    />
                  </NxField>
                </div>
              </NxCard>
            )}

            <NxCard>
              <NxField label="Greeting (optional)" hint="How the receptionist opens a new conversation.">
                <NxTextarea
                  rows={2}
                  placeholder="Hi! Thanks for messaging Glow Salon. How can I help today?"
                  defaultValue={config.greeting ?? ""}
                  onBlur={(e) => void save({ greeting: e.target.value || null })}
                />
              </NxField>
            </NxCard>
          </div>

          {/* How-it-works aside */}
          <NxCard className="h-fit">
            <h3 className="text-sm font-bold text-slate-950">How it works</h3>
            <ol className="mt-3 space-y-3 text-sm text-slate-600">
              <li className="flex gap-2"><span className="font-bold text-emerald-700">1.</span> A customer messages your WhatsApp number.</li>
              <li className="flex gap-2"><span className="font-bold text-emerald-700">2.</span> The AI agent answers, using your knowledge base.</li>
              <li className="flex gap-2"><span className="font-bold text-emerald-700">3.</span> If they want to book, it schedules an appointment.</li>
              <li className="flex gap-2"><span className="font-bold text-emerald-700">4.</span> It sends a payment link to confirm.</li>
              <li className="flex gap-2"><span className="font-bold text-emerald-700">5.</span> After the visit, it asks for a review.</li>
            </ol>
            <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-700">
              Every step runs on capabilities you already have — one switch turns them into an AI employee.
            </p>
          </NxCard>
        </div>
      )}
    </DashboardShell>
  );
}
