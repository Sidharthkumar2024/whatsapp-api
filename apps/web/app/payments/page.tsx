"use client";

// SuperAdmin payment settings + operations console.
// Credentials stay in Secret Vault/env; this page configures the operational
// enablement/copy layer and still exposes the existing payment logs below.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, ExternalLink, Info, RefreshCw } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { SettingsStatusPill } from "../../src/components/SettingsStatusPill";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { showPlatformLink } from "../../src/lib/platformNavigation";
import { SwiftUpiGatewayCard, type SwiftUpiSettings } from "./SwiftUpiGatewayCard";
import { CheckoutTaxRateCard } from "./CheckoutTaxRateCard";

type Tab = "orders" | "webhooks";
type Gateway = "RAZORPAY" | "STRIPE" | "SWIFTUPI";
type OrderStatus =
  | "CREATED"
  | "PENDING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED"
  | "EXPIRED";
type SignatureStatus = "VALID" | "INVALID" | "MISSING";

interface PaymentGatewaySetting {
  gateway: string;
  label: string;
  description: string;
  enabled: boolean;
  mode: string;
  credentialHint: string | null;
  instructions: string | null;
  updatedAt?: string;
}

interface PaymentNotificationTemplate {
  event: string;
  label: string;
  description: string;
  enabled: boolean;
  subject: string;
  message: string;
  updatedAt?: string;
}

interface PaymentSettingsResponse {
  gateways: PaymentGatewaySetting[];
  notifications: PaymentNotificationTemplate[];
}

interface PaymentOrderRow {
  id: string;
  tenantId: string;
  gateway: Gateway;
  amount: number;
  currency: string;
  status: OrderStatus;
  gatewayOrderId: string | null;
  ledgerTransactionId: string | null;
  failureReason: string | null;
  createdAt: string;
  paidAt: string | null;
  tenant: { name: string } | null;
  _count: { webhookLogs: number };
}

interface WebhookRow {
  id: string;
  gateway: Gateway;
  eventId: string;
  eventType: string;
  signatureStatus: SignatureStatus;
  paymentOrderId: string | null;
  duplicate: boolean;
  processingError: string | null;
  processedAt: string;
}

const ORDER_STATUS_TONE: Record<OrderStatus, string> = {
  CREATED: "bg-slate-100 text-slate-700",
  PENDING: "bg-amber-50 text-amber-800",
  SUCCEEDED: "bg-emerald-50 text-emerald-700",
  FAILED: "bg-rose-50 text-rose-700",
  CANCELLED: "bg-slate-100 text-slate-500",
  EXPIRED: "bg-slate-100 text-slate-500",
};

const SIG_TONE: Record<SignatureStatus, string> = {
  VALID: "bg-emerald-50 text-emerald-700",
  INVALID: "bg-rose-50 text-rose-700",
  MISSING: "bg-amber-50 text-amber-800",
};

function money(smallestUnit: number, currency: string): string {
  const major = smallestUnit / 100;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

function eventHintText() {
  return "Use :name, :email, :plan, :amount, :currency, :gateway, :transaction_id, :subscription_id, :status, :message, :app_name inside subjects and messages.";
}

export default function PaymentsPage() {
  const { user, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });

  const [settings, setSettings] = useState<PaymentSettingsResponse | null>(null);
  const [swiftUpi, setSwiftUpi] = useState<SwiftUpiSettings | null>(null);
  const [expandedGateway, setExpandedGateway] = useState("");
  const [expandedNotification, setExpandedNotification] = useState("");
  const [tab, setTab] = useState<Tab>("orders");
  const [orders, setOrders] = useState<PaymentOrderRow[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [busyLogs, setBusyLogs] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canManage = user?.platformRole == null || user.platformRole === "OWNER" || user.platformRole === "FINANCE";

  const enabledGatewayCount = useMemo(
    () => (settings?.gateways.filter((item) => item.gateway !== "SWIFTUPI" && item.enabled).length ?? 0) + Number(Boolean(swiftUpi?.enabled && swiftUpi.configured)),
    [settings, swiftUpi],
  );
  const notificationsEnabled = useMemo(
    () => settings?.notifications.some((item) => item.enabled) ?? false,
    [settings],
  );

  async function loadSettings() {
    setErr(null);
    try {
      setSettings(await api.get<PaymentSettingsResponse>("/api/v1/admin/payments/settings"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to load payment settings");
    }
  }

  async function loadLogs(nextTab = tab) {
    setBusyLogs(true);
    setLogsError(null);
    try {
      if (nextTab === "orders") {
        setOrders(
          await api.get<PaymentOrderRow[]>("/api/v1/admin/payments/orders?limit=12"),
        );
      } else {
        setWebhooks(
          await api.get<WebhookRow[]>("/api/v1/admin/payments/webhooks?limit=12"),
        );
      }
    } catch (error) {
      setLogsError(error instanceof ApiClientError ? error.message : "Could not load payment activity.");
    } finally {
      setBusyLogs(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    void loadSettings();
    void loadLogs("orders");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function patchGateway(
    gateway: string,
    patch: Partial<PaymentGatewaySetting>,
  ) {
    if (!canManage || busyKey) return;
    setBusyKey(`gateway:${gateway}`);
    setErr(null);
    setNotice(null);
    try {
      const saved = await api.patch<PaymentGatewaySetting>(
        `/api/v1/admin/payments/settings/gateways/${gateway}`,
        patch,
      );
      setSettings((current) =>
        current
          ? {
              ...current,
              gateways: current.gateways.map((item) =>
                item.gateway === saved.gateway ? saved : item,
              ),
            }
          : current,
      );
      setNotice(`${saved.label} settings saved.`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Gateway update failed");
    } finally {
      setBusyKey(null);
    }
  }

  async function patchNotification(
    event: string,
    patch: Partial<PaymentNotificationTemplate>,
  ) {
    if (!canManage || busyKey) return;
    setBusyKey(`notification:${event}`);
    setErr(null);
    setNotice(null);
    try {
      const saved = await api.patch<PaymentNotificationTemplate>(
        `/api/v1/admin/payments/settings/notifications/${event}`,
        patch,
      );
      setSettings((current) =>
        current
          ? {
              ...current,
              notifications: current.notifications.map((item) =>
                item.event === saved.event ? saved : item,
              ),
            }
          : current,
      );
      setNotice(`${saved.label} template saved.`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Notification update failed");
    } finally {
      setBusyKey(null);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      <div className="mx-auto w-full min-w-0 max-w-7xl space-y-6">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Payment gateways</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Configure checkout providers, edit payment emails and review recent orders and webhooks.
          </p>
        </header>
        {err && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <p role="alert">{err}</p>
            {!settings && <button type="button" onClick={() => void loadSettings()}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-red-200 bg-white px-3 font-semibold">
              <RefreshCw aria-hidden="true" className="size-4" /> Retry settings
            </button>}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
            {notice}
          </div>
        )}

        <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
            <div>
              <h2 className="text-base font-semibold text-slate-950">
                Checkout providers
              </h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Review provider status, modes and credentials.
              </p>
            </div>
            {settings && swiftUpi && <SettingsStatusPill
              enabled={enabledGatewayCount > 0}
              label={`${enabledGatewayCount} enabled`}
            />}
          </div>

          <div className="grid gap-3 p-4 sm:p-5">
            <SwiftUpiGatewayCard
              settings={swiftUpi}
              onSettings={setSwiftUpi}
              open={expandedGateway === "SWIFTUPI"}
              onToggle={() => setExpandedGateway(expandedGateway === "SWIFTUPI" ? "" : "SWIFTUPI")}
            />
            {(settings?.gateways ?? []).filter((item) => item.gateway !== "SWIFTUPI").map((item) => {
              const open = expandedGateway === item.gateway;
              const saving = busyKey === `gateway:${item.gateway}`;
              return (
                <GatewayCard
                  key={item.gateway}
                  item={item}
                  open={open}
                  saving={saving}
                  canManage={canManage}
                  canOpenVault={showPlatformLink(user.platformRole, "/secret-vault")}
                  onToggle={() => setExpandedGateway(open ? "" : item.gateway)}
                  onSave={(patch) => void patchGateway(item.gateway, patch)}
                />
              );
            })}
          </div>
        </section>

        {(canManage || user.platformRole === "AUDITOR") && <CheckoutTaxRateCard />}

        <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
            <div>
              <h2 className="text-base font-semibold text-slate-950">
                Payment notifications
              </h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Edit the emails customers receive for payment events.
              </p>
            </div>
            {settings && <SettingsStatusPill enabled={notificationsEnabled} />}
          </div>

          <div className="grid gap-3 p-4 sm:p-5">
            <details className="rounded-lg bg-slate-50 px-4">
              <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-slate-800">
                <Info aria-hidden="true" className="mr-2 inline size-4" /> Template placeholders
              </summary>
              <p className="pb-4 text-sm leading-6 text-slate-600">{eventHintText()}</p>
            </details>

            {(settings?.notifications ?? []).map((item) => {
              const open = expandedNotification === item.event;
              const saving = busyKey === `notification:${item.event}`;
              return (
                <NotificationCard
                  key={item.event}
                  item={item}
                  open={open}
                  saving={saving}
                  canManage={canManage}
                  onToggle={() =>
                    setExpandedNotification(open ? "" : item.event)
                  }
                  onSave={(patch) => void patchNotification(item.event, patch)}
                />
              );
            })}
          </div>
        </section>

        <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 sm:p-5">
            <div>
              <h2 className="text-base font-semibold text-slate-950">
                Payment activity
              </h2>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                Recent recharge orders and webhook deliveries.
              </p>
            </div>
            <div className="flex overflow-hidden rounded-lg border border-slate-200 text-sm">
              {(["orders", "webhooks"] as Tab[]).map((next) => (
                <button
                  key={next}
                  type="button"
                  aria-pressed={tab === next}
                  disabled={busyLogs || tab === next}
                  onClick={() => {
                    setTab(next);
                    void loadLogs(next);
                  }}
                  className={`min-h-11 px-3 py-2 font-semibold ${
                    tab === next
                      ? "bg-slate-950 text-white"
                      : "bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {next === "orders" ? "Orders" : "Webhooks"}
                </button>
              ))}
            </div>
          </div>

          {logsError && (
            <div className="m-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              <p role="alert">{logsError}</p>
              <button type="button" disabled={busyLogs} onClick={() => void loadLogs()}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 font-semibold">
                <RefreshCw aria-hidden="true" className="size-4" /> Retry
              </button>
            </div>
          )}
          {!logsError && (
            <div role="region" aria-label={tab === "orders" ? "Payment orders" : "Gateway webhooks"} aria-busy={busyLogs} tabIndex={0} className="overflow-x-auto">
              {tab === "orders" ? (
                <OrdersTable busy={busyLogs} rows={orders} />
              ) : (
                <WebhooksTable busy={busyLogs} rows={webhooks} />
              )}
            </div>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}

function NotificationCard({
  item,
  open,
  saving,
  canManage,
  onToggle,
  onSave,
}: {
  item: PaymentNotificationTemplate;
  open: boolean;
  saving: boolean;
  canManage: boolean;
  onToggle: () => void;
  onSave: (patch: Partial<PaymentNotificationTemplate>) => void;
}) {
  const [enabled, setEnabled] = useState(item.enabled);
  const [subject, setSubject] = useState(item.subject);
  const [message, setMessage] = useState(item.message);

  useEffect(() => {
    setEnabled(item.enabled);
    setSubject(item.subject);
    setMessage(item.message);
  }, [item]);

  return (
    <article className="rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-slate-50"
      >
        <span className="min-w-0 flex-1 basis-48">
          <span className="block text-sm font-semibold text-slate-950">
            {item.label}
          </span>
          <span className="mt-1 block text-sm leading-6 text-slate-500">
            {item.description}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <SettingsStatusPill enabled={item.enabled} />
          {open ? (
            <ChevronUp className="h-5 w-5 text-slate-400" />
          ) : (
            <ChevronDown className="h-5 w-5 text-slate-400" />
          )}
        </span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-slate-100 p-4">
          <fieldset disabled={!canManage || saving}>
            <legend className="text-sm font-semibold text-slate-700">
              Email status
            </legend>
            <div className="mt-3 flex gap-6 text-sm">
              <label className="inline-flex items-center gap-2">
                <input
                  type="radio"
                  checked={enabled}
                  onChange={() => setEnabled(true)}
                  className="h-4 w-4 accent-emerald-600"
                />
                Enable
              </label>
              <label className="inline-flex items-center gap-2">
                <input
                  type="radio"
                  checked={!enabled}
                  onChange={() => setEnabled(false)}
                  className="h-4 w-4 accent-emerald-600"
                />
                Disable
              </label>
            </div>
          </fieldset>

          <label className="block text-sm">
            <span className="mb-1 block font-semibold text-slate-700">
              Email subject
            </span>
            <input
              readOnly={!canManage}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-500"
            />
          </label>

          <label className="block text-sm">
            <span className="mb-1 block font-semibold text-slate-700">
              Email message
            </span>
            <textarea
              readOnly={!canManage}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={5}
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm leading-6 outline-none focus:border-emerald-500"
            />
          </label>

          {canManage && <button
            type="button"
            disabled={saving}
            onClick={() => onSave({ enabled, subject, message })}
            className="min-h-11 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save template"}
          </button>}
        </div>
      )}
    </article>
  );
}

function GatewayCard({
  item,
  open,
  saving,
  canManage,
  canOpenVault,
  onToggle,
  onSave,
}: {
  item: PaymentGatewaySetting;
  open: boolean;
  saving: boolean;
  canManage: boolean;
  canOpenVault: boolean;
  onToggle: () => void;
  onSave: (patch: Partial<PaymentGatewaySetting>) => void;
}) {
  const [enabled, setEnabled] = useState(item.enabled);
  const [mode, setMode] = useState(item.mode);
  const [instructions, setInstructions] = useState(item.instructions ?? "");

  useEffect(() => {
    setEnabled(item.enabled);
    setMode(item.mode);
    setInstructions(item.instructions ?? "");
  }, [item]);

  return (
    <article className="min-w-0 rounded-lg border border-slate-200 bg-white">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-slate-50"
      >
        <span className="min-w-0 flex-1 basis-48">
          <span className="block text-sm font-semibold text-slate-950">
            {item.label}
          </span>
          <span className="mt-1 block text-sm leading-6 text-slate-500">
            {item.description}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <SettingsStatusPill enabled={item.enabled} />
          {open ? (
            <ChevronUp className="h-5 w-5 text-slate-400" />
          ) : (
            <ChevronDown className="h-5 w-5 text-slate-400" />
          )}
        </span>
      </button>

      {open && (
        <div className="grid gap-4 border-t border-slate-100 p-4 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-4">
            <fieldset disabled={!canManage || saving}>
              <legend className="text-sm font-semibold text-slate-700">
                Gateway status
              </legend>
              <div className="mt-3 flex gap-6 text-sm">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="radio"
                    checked={enabled}
                    onChange={() => setEnabled(true)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  Enable
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="radio"
                    checked={!enabled}
                    onChange={() => setEnabled(false)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  Disable
                </label>
              </div>
            </fieldset>

            <label className="mt-4 block text-sm">
              <span className="mb-1 block font-semibold text-slate-700">
                Mode
              </span>
              <select
                disabled={!canManage}
                value={mode}
                onChange={(event) => setMode(event.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 outline-none focus:border-emerald-500"
              >
                <option value="test">Test</option>
                <option value="live">Live</option>
                <option value="manual">Manual</option>
              </select>
            </label>

            {canManage && <button
              type="button"
              disabled={saving}
              onClick={() => onSave({ enabled, mode, instructions })}
              className="mt-4 min-h-11 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save gateway"}
            </button>}
          </div>

          <div className="rounded-lg border border-slate-200 p-4">
            <div className="text-sm font-semibold text-slate-700">
              Credential routing
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              {item.credentialHint}
            </p>
            <label className="mt-4 block text-sm">
              <span className="mb-1 block font-semibold text-slate-700">
                Operator instructions
              </span>
              <textarea
                readOnly={!canManage}
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                rows={5}
                className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm leading-6 outline-none focus:border-emerald-500"
              />
            </label>
            {canOpenVault && <Link
              href="/secret-vault"
              className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-emerald-700 hover:text-emerald-800"
            >
              Open Secret Vault
              <ExternalLink aria-hidden="true" className="h-4 w-4" />
            </Link>}
          </div>
        </div>
      )}
    </article>
  );
}

function OrdersTable({ rows, busy }: { rows: PaymentOrderRow[]; busy: boolean }) {
  return (
    <table className="w-full min-w-[36rem] text-sm">
      <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
        <tr>
          <th className="px-4 py-3">When</th>
          <th className="px-4 py-3">Tenant</th>
          <th className="px-4 py-3">Gateway</th>
          <th className="px-4 py-3">Amount</th>
          <th className="px-4 py-3">Status</th>
          <th className="px-4 py-3">Hooks</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="px-4 py-3 text-xs text-slate-500">
              {new Date(row.createdAt).toLocaleString()}
            </td>
            <td className="px-4 py-3">
              <div className="font-medium text-slate-900">
                {row.tenant?.name ?? "—"}
              </div>
              <div className="font-mono text-[10px] text-slate-400">
                {row.tenantId}
              </div>
            </td>
            <td className="px-4 py-3 text-slate-700">{row.gateway}</td>
            <td className="px-4 py-3 font-semibold text-slate-900">
              {money(row.amount, row.currency)}
            </td>
            <td className="px-4 py-3">
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${ORDER_STATUS_TONE[row.status]}`}
              >
                {row.status}
              </span>
            </td>
            <td className="px-4 py-3 text-slate-700">{row._count.webhookLogs}</td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
              {busy ? "Loading..." : "No payment orders yet."}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function WebhooksTable({ rows, busy }: { rows: WebhookRow[]; busy: boolean }) {
  return (
    <table className="w-full min-w-[36rem] text-sm">
      <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
        <tr>
          <th className="px-4 py-3">When</th>
          <th className="px-4 py-3">Gateway</th>
          <th className="px-4 py-3">Event</th>
          <th className="px-4 py-3">Signature</th>
          <th className="px-4 py-3">Order</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((row) => (
          <tr key={row.id}>
            <td className="px-4 py-3 text-xs text-slate-500">
              {new Date(row.processedAt).toLocaleString()}
            </td>
            <td className="px-4 py-3 text-slate-700">{row.gateway}</td>
            <td className="px-4 py-3">
              <div className="text-slate-900">{row.eventType}</div>
              <div className="font-mono text-[10px] text-slate-400">
                {row.eventId}
              </div>
            </td>
            <td className="px-4 py-3">
              <span
                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${SIG_TONE[row.signatureStatus]}`}
              >
                {row.signatureStatus}
              </span>
            </td>
            <td className="px-4 py-3 font-mono text-[10px] text-slate-500">
              {row.paymentOrderId ?? "—"}
            </td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
              {busy ? "Loading..." : "No webhook logs yet."}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}
