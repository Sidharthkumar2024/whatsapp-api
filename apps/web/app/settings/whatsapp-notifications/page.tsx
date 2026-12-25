"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import {
  Bell, BellRing, CalendarCheck, CalendarClock, FileText, LogIn, MessageSquare,
  ShoppingBag, Truck, UserPlus, type LucideIcon,
} from "lucide-react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { plainWords } from "../../../src/lib/utils";

const initialPreference = {
  phoneNumber: "",
  loginAlerts: false,
  inboundReplies: false,
  reportReady: false,
  newCustomer: false,
  appointmentBooked: false,
  appointmentReminder: false,
  shopifyOrder: false,
  wooCommerceOrder: false,
  shiprocketShipment: false,
};

type Preference = typeof initialPreference;
type Alert = {
  field: Exclude<keyof Preference, "phoneNumber">;
  event: string;
  label: string;
  description: string;
  icon: LucideIcon;
  anchor?: string;
};

const personalAlerts: Alert[] = [
  { field: "loginAlerts", event: "LOGIN_ALERT", label: "Successful login", description: "Get the time and source IP after your account signs in.", icon: LogIn, anchor: "sign-in-alerts" },
  { field: "inboundReplies", event: "INBOUND_REPLY", label: "Customer replied", description: "Get a message preview and a link to the Inbox.", icon: MessageSquare },
  { field: "reportReady", event: "REPORT_READY", label: "PDF report ready", description: "Get a link when a scheduled PDF report is ready.", icon: FileText },
];

const businessAlerts: Alert[] = [
  { field: "newCustomer", event: "NEW_CUSTOMER", label: "New customer", description: "Get an alert when a new customer contact is saved.", icon: UserPlus },
  { field: "appointmentBooked", event: "APPOINTMENT_BOOKED", label: "Appointment booked", description: "Get an alert when a customer appointment is booked.", icon: CalendarCheck },
  { field: "appointmentReminder", event: "APPOINTMENT_REMINDER", label: "Appointment reminder", description: "Get an alert when an appointment reminder is due.", icon: CalendarClock },
  { field: "shopifyOrder", event: "SHOPIFY_ORDER", label: "New Shopify order", description: "Get an alert when your connected Shopify store receives an order.", icon: ShoppingBag },
  { field: "wooCommerceOrder", event: "WOOCOMMERCE_ORDER", label: "New WooCommerce order", description: "Get an alert when your connected WooCommerce store receives an order.", icon: ShoppingBag },
  { field: "shiprocketShipment", event: "SHIPROCKET_SHIPMENT", label: "Shiprocket shipment update", description: "Get an alert when a tracked Shiprocket shipment reports a delivery status change.", icon: Truck },
];

const alertLabels = new Map([...personalAlerts, ...businessAlerts].map(({ event, label }) => [event, label]));
const settingsPath = "/api/v1/whatsapp-notifications";

interface AlertTemplate {
  kind: "LOGIN" | "REPLY" | "REPORT" | "UPDATE";
  name: string;
  bodyText: string;
  samples: string[];
  language: string;
  id: string | null;
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED" | "FLAGGED" | null;
  reason: string | null;
}

function templateKind(event: string): AlertTemplate["kind"] {
  if (event === "LOGIN_ALERT") return "LOGIN";
  if (event === "INBOUND_REPLY") return "REPLY";
  if (event === "REPORT_READY") return "REPORT";
  return "UPDATE";
}

interface SettingsResponse {
  ownNumber: { connected: boolean; templates: AlertTemplate[] };
  preference: Partial<Preference>;
  costCredits: number;
  platformAvailable: boolean;
  templateAvailability: Record<string, boolean>;
  deliveries: Array<{
    id: string;
    eventType: string;
    status: string;
    failureReason: string | null;
    sentAt: string | null;
    createdAt: string;
  }>;
}

const feedback = {
  error: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
  warning: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
  success: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
};

export default function WhatsAppNotificationsPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true });
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [form, setForm] = useState(initialPreference);
  const [busy, setBusy] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    setLoadingSettings(true);
    try {
      const settings = await api.get<SettingsResponse>(settingsPath, { signal });
      if (signal?.aborted) return;
      setData(settings);
      setForm({ ...initialPreference, ...settings.preference });
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof ApiClientError ? cause.message : "Could not load notification settings.");
    } finally {
      if (!signal?.aborted) setLoadingSettings(false);
    }
  }, []);

  const userId = user?.id;
  const tenantId = user?.tenantId;
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    setData(null);
    setNotice(null);
    void load(controller.signal);
    return () => controller.abort();
  }, [load, userId, tenantId]);

  const canManageBusinessAlerts = user?.role === "BUSINESS_ADMIN";
  const canSetUp = canManageBusinessAlerts || user?.role === "TEAM_LEAD";
  const alerts = canManageBusinessAlerts ? [...personalAlerts, ...businessAlerts] : personalAlerts;

  /** null means this alert can be sent now. */
  function blockedBy(event: string): string | null {
    if (!data) return null;
    if (data.platformAvailable && data.templateAvailability[event]) return null;
    if (!data.ownNumber.connected) return "Connect your WhatsApp number";
    const status = data.ownNumber.templates.find(({ kind }) => kind === templateKind(event))?.status;
    if (status === "APPROVED") return null;
    if (status === "SUBMITTED") return "Waiting for Meta approval";
    if (status === "REJECTED" || status === "FLAGGED") return "Meta did not approve this message";
    return "Alert message not set up yet";
  }

  const blocked = alerts.filter(({ field, event }) => form[field] && blockedBy(event));
  const toSetUp = data?.ownNumber.connected
    ? data.ownNumber.templates.filter(({ kind, status }) => (!status || status === "DRAFT") &&
      blocked.some(({ event }) => templateKind(event) === kind))
    : [];

  async function setUpMessages() {
    if (busy || !toSetUp.length) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      for (const template of toSetUp) {
        const id = template.id ?? (await api.post<{ id: string }>("/api/v1/templates", {
          name: template.name,
          category: "UTILITY",
          language: template.language,
          bodyText: template.bodyText,
          samples: { body: template.samples },
        })).id;
        await api.post(`/api/v1/templates/${id}/submit`);
      }
      setNotice("Sent to Meta for approval. Alerts start as soon as Meta approves the message.");
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Could not set up the alert messages.");
    } finally {
      const latest = await api.get<SettingsResponse>(settingsPath).catch(() => null);
      if (latest) setData(latest);
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !data) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const body: Partial<Preference> = { phoneNumber: form.phoneNumber };
    for (const { field } of alerts) body[field] = form[field];
    try {
      const saved = await api.put<Partial<Preference>>(settingsPath, body);
      setForm((current) => ({ ...current, ...saved }));
      setNotice("WhatsApp notification preferences saved.");
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Could not save notification settings.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="space-y-5">
        <header className="nx-surface flex items-start gap-3 border-[var(--nx-border)] p-4 sm:gap-4 sm:px-6 sm:py-5">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)] sm:size-11">
            <Bell className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-[var(--nx-text)]">WhatsApp notifications</h1>
            <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">
              Get account and business alerts on the WhatsApp number you choose here.
            </p>
          </div>
        </header>

        {error && <p role="alert" className={`rounded-xl border px-4 py-3 text-sm ${feedback.error}`}>{error}</p>}
        {notice && <p role="status" className={`rounded-xl border px-4 py-3 text-sm ${feedback.success}`}>{notice}</p>}

        {loadingSettings ? (
          <p role="status" className="nx-surface border-[var(--nx-border)] p-5 text-sm text-[var(--nx-muted)]">Loading notification settings…</p>
        ) : !data ? (
          <button type="button" className="nx-workspace-button" onClick={() => void load()}>Retry loading settings</button>
        ) : (
          <>
            {blocked.length > 0 && (
              <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${feedback.warning}`}>
                <p className="min-w-0 flex-1 basis-64">
                  <strong className="font-semibold">These alerts are on but cannot be sent yet: </strong>
                  {blocked.map(({ label, event }) => `${label} (${blockedBy(event)})`).join(", ")}.
                </p>
                {!data.ownNumber.connected ? (
                  <Link href="/whatsapp-settings" className="nx-workspace-button min-h-10">Connect WhatsApp</Link>
                ) : toSetUp.length > 0 && canSetUp ? (
                  <button type="button" disabled={busy} onClick={() => void setUpMessages()} className="nx-workspace-button nx-workspace-button-primary min-h-10">
                    {busy ? "Working…" : "Set up alert messages"}
                  </button>
                ) : null}
              </div>
            )}
            <form onSubmit={save} className="nx-surface border-[var(--nx-border)] p-5 sm:p-6">
              <fieldset disabled={busy} className="min-w-0 space-y-6">
                <legend className="sr-only">Notification preferences</legend>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <label className="block w-full max-w-md text-sm font-medium text-[var(--nx-text)]">
                    Delivery WhatsApp number
                    <input
                      value={form.phoneNumber}
                      onChange={(event) => setForm({ ...form, phoneNumber: event.target.value })}
                      required={alerts.some(({ field }) => form[field])}
                      placeholder="+919876543210"
                      type="tel"
                      autoComplete="tel"
                      maxLength={30}
                      className="nx-workspace-field mt-2 min-h-10 w-full"
                      aria-describedby="delivery-number-help"
                    />
                    <span id="delivery-number-help" className="mt-2 block text-sm font-normal text-[var(--nx-muted)]">
                      Include the country code.
                    </span>
                  </label>
                  <p className="rounded-full bg-[var(--nx-control-selected)] px-3 py-2 text-xs font-semibold text-[var(--ag-green-strong)]">
                    {data.platformAvailable
                      ? `${data.costCredits} ${data.costCredits === 1 ? "credit" : "credits"} per accepted alert`
                      : "Sent from your own WhatsApp number"}
                  </p>
                </div>
                {[
                  { heading: "Account and Inbox", entries: personalAlerts },
                  ...(canManageBusinessAlerts ? [{ heading: "Business events", entries: businessAlerts }] : []),
                ].map(({ heading, entries }) => (
                  <fieldset key={heading} className="min-w-0 border-t border-[var(--nx-border)] pt-3">
                    <legend className="pr-3 font-semibold text-[var(--nx-text)]">{heading}</legend>
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {entries.map((alert) => (
                        <PreferenceCard
                          key={alert.field}
                          alert={alert}
                          enabled={form[alert.field]}
                          blocked={blockedBy(alert.event)}
                          onChange={(value) => setForm((current) => ({ ...current, [alert.field]: value }))}
                        />
                      ))}
                    </div>
                  </fieldset>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="max-w-2xl text-sm text-[var(--nx-muted)]">
                    {data.platformAvailable
                      ? "Accepted alerts use wallet credits. Rejected alerts and confirmed delivery failures are refunded."
                      : "Meta charges your WhatsApp account its Utility message rate for each alert."}
                  </p>
                  <button type="submit" className="nx-workspace-button nx-workspace-button-primary min-h-10">
                    {busy ? "Saving…" : "Save preferences"}
                  </button>
                </div>
              </fieldset>
            </form>

            <section className="nx-surface overflow-hidden border-[var(--nx-border)]" aria-labelledby="delivery-heading">
              <div className="border-b border-[var(--nx-border)] p-5">
                <div className="flex items-center gap-2">
                  <BellRing aria-hidden="true" className="size-4 text-[var(--ag-green-strong)]" />
                  <h2 id="delivery-heading" className="font-semibold text-[var(--nx-text)]">Delivery history</h2>
                </div>
                <p className="mt-1 text-sm text-[var(--nx-muted)]">Your latest 30 notification attempts.</p>
              </div>
              {data.deliveries.length ? (
                <ul className="divide-y divide-[var(--nx-border)]">
                  {data.deliveries.map((item) => {
                    const timestamp = item.sentAt ?? item.createdAt;
                    const tone = item.status === "SENT" ? feedback.success : item.status === "FAILED" ? feedback.error : "border-[var(--nx-border)] text-[var(--nx-muted)]";
                    return (
                      <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-4">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--nx-text)]">{alertLabels.get(item.eventType) ?? item.eventType.replace(/_/g, " ")}</p>
                          <p className="break-words text-sm text-[var(--nx-muted)]">
                            <time dateTime={timestamp}>{new Date(timestamp).toLocaleString()}</time>
                            {item.failureReason ? ` · ${item.failureReason}` : ""}
                          </p>
                        </div>
                        <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}>{plainWords(item.status)}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="p-6 text-sm text-[var(--nx-muted)]">No WhatsApp notifications have been attempted yet.</p>
              )}
            </section>
          </>
        )}
      </div>
    </DashboardShell>
  );
}

function PreferenceCard({ alert, enabled, blocked, onChange }: {
  alert: Alert;
  enabled: boolean;
  blocked: string | null;
  onChange: (value: boolean) => void;
}) {
  const Icon = alert.icon;
  return (
    <label id={alert.anchor} className={`flex min-w-0 cursor-pointer items-start gap-3 rounded-xl border p-4 scroll-mt-24 has-[:disabled]:cursor-wait ${enabled ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)]" : "border-[var(--nx-border)] bg-[var(--nx-surface-raised)]"}`}>
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[var(--ag-green-strong)]" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-[var(--nx-text)]">{alert.label}</span>
        <span id={`${alert.field}-description`} className="mt-1 block text-sm leading-5 text-[var(--nx-muted)]">{alert.description}</span>
        {blocked && <span className="mt-2 block text-xs text-amber-800 dark:text-amber-300">{blocked}</span>}
      </span>
      <span className="mt-0.5 shrink-0">
        <input
          type="checkbox"
          role="switch"
          aria-label={alert.label}
          aria-describedby={`${alert.field}-description`}
          checked={enabled}
          onChange={(event) => onChange(event.target.checked)}
          className="peer sr-only"
        />
        <span aria-hidden="true" className="relative block h-6 w-11 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] after:absolute after:start-0.5 after:top-0.5 after:size-[18px] after:rounded-full after:bg-[var(--nx-muted)] peer-checked:bg-emerald-700 peer-checked:after:start-5 peer-checked:after:bg-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:opacity-60" />
      </span>
    </label>
  );
}
