"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

// Native React rebuild of the Nexadly Partner Portal design comp — original
// palette/typography from the source, wired to the live partner APIs (real
// tenant data, not the comp's mock values). New route, non-destructive.
//
// Every tab lazy-loads its own endpoint the first time it's opened. Tabs the
// partner role has no backend for (payment gateways and email
// templates) show an honest "managed centrally" panel rather than faking data.

const C = {
  bg: "#16141f",
  panel: "#1d1a29",
  panel2: "#211d30",
  border: "#2c2839",
  text: "#edecf4",
  muted: "#9894a8",
  faint: "#6b6880",
  green: "#7dd8a0",
  greenDim: "#21382c",
  amber: "#e0b978",
  amberDim: "#3a2f1c",
  red: "#e58a8a",
  redDim: "#3a2226",
  navActive: "#262234",
};

const FONT = "Geist, system-ui, -apple-system, sans-serif";
const SERIF = "Newsreader, Georgia, serif";
const MONO = "'Geist Mono', ui-monospace, monospace";

// ---- data shapes (mirror the standalone partner/* pages) --------------------
interface Dashboard {
  partnerName: string;
  customers: number;
  activeCustomers: number;
  contacts: number;
  messagesMonth: number;
  walletBalanceCredits: number;
  creditLimitCredits: number;
  demosExpiringSoon: number;
  billingCurrency: string;
  activeSubscriptionCount: number;
  baseMrrInPaisa: number;
  agencyProfitInPaisa: number;
  partnerMarginEnabled: boolean;
  partnerMarginBps: number;
  planDistribution: { planId: string; name: string; count: number; percentage: number; mrrInPaisa: number }[];
}
interface Customer {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  _count: { users: number; contacts: number; campaigns: number };
  subscriptions?: { status: string; plan: { displayName: string; priceInPaisa: number; billingCycle: string } }[];
}
interface Plan {
  id: string;
  displayName: string;
  priceInPaisa: number;
  billingCycle: string;
  messageQuota: number;
  contactLimit: number;
  agentLimit: number;
  aiCreditsPerMonth: number;
}
interface CommissionRow {
  id: string; customerName: string; amount: number; currency: string;
  commissionPercent: number; commissionAmount: number; status: string; createdAt: string;
}
interface CommissionsResponse {
  summary: { accruedAmount: number; paidAmount: number; accruedCount: number; paidCount: number; currency: string | null };
  items: CommissionRow[];
}
interface Tx {
  id: string; type: string; amountCredits: number; balanceAfterCredits: number; reason: string; createdAt: string;
}
interface TxResponse { transactions: Tx[] }
interface Invoice {
  id: string; invoiceNumber: string; amountInCents: number; currency: string; status: string; dueAt: string; paidAt: string | null;
}
interface Branding {
  logoUrl: string | null; primaryColor: string; secondaryColor: string; accentColor: string;
  fontFamily: string; fontUrl: string | null; customCss: string | null;
}
interface EmailSender {
  emailFromAddress: string | null; emailFromName: string | null;
  emailDomainVerifiedAt: string | null; emailDomainLastError: string | null;
}
interface TeamMember {
  id: string; email: string; name: string; partnerRole: string | null; status: string; lastLoginAt: string | null;
}
interface AuditLog { id: string; action: string; resource: string; resourceId: string; userId: string; createdAt: string }
interface AuditResponse { logs: AuditLog[] }
interface Account {
  user: { email: string; name: string; createdAt: string };
  account: { name: string; type: string; createdAt: string };
}

const NAV: { group: string; items: string[] }[] = [
  { group: "Overview", items: ["Dashboard", "Customers", "Branding"] },
  { group: "Revenue", items: ["Plans & pricing", "Commissions", "Transactions", "Invoices"] },
  { group: "Config", items: ["Payment gateways", "SMTP & email", "Team & access"] },
  { group: "Records", items: ["Email templates", "Reports", "Audit logs", "Security"] },
];

// tabs with no partner-scoped backend — managed by the platform admin
const CENTRAL_TABS: Record<string, { blurb: string; where: string }> = {
  "Payment gateways": {
    blurb: "Razorpay / Stripe keys are held at the platform level. Your wallet recharges route through the platform gateway; live card charging is being enabled.",
    where: "SuperAdmin › Payments",
  },
  "Email templates": {
    blurb: "Transactional email templates are shared platform-wide. Your sending identity is set under SMTP & email; branding is under Branding.",
    where: "SuperAdmin › Email / SMTP",
  },
};

function money(paisaOrCents: number, currency: string): string {
  const sym = currency === "INR" ? "₹" : currency === "USD" ? "$" : currency + " ";
  return sym + (paisaOrCents / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function plain(n: number, currency: string | null): string {
  const sym = currency === "INR" ? "₹" : currency === "USD" ? "$" : (currency ? currency + " " : "");
  return sym + n.toLocaleString("en-IN");
}
function date(s: string | null): string {
  if (!s) return "—";
  return new Date(s).toLocaleDateString("en-IN", { year: "numeric", month: "short", day: "numeric" });
}
function toneFor(status: string): { fg: string; bg: string } {
  const s = status.toLowerCase();
  if (["active", "paid", "verified", "accrued"].includes(s)) return { fg: C.green, bg: C.greenDim };
  if (["failed", "suspended", "inactive", "overdue", "rejected"].includes(s)) return { fg: C.red, bg: C.redDim };
  return { fg: C.amber, bg: C.amberDim };
}

function useDesignFonts() {
  useEffect(() => {
    const id = "nexaflow-design-fonts";
    if (document.getElementById(id)) return;
    const pre = document.createElement("link");
    pre.rel = "preconnect";
    pre.href = "https://fonts.googleapis.com";
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href =
      "https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600&family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap";
    document.head.appendChild(pre);
    document.head.appendChild(link);
  }, []);
}

// ---- presentational primitives ---------------------------------------------
function Panel({ title, children, sub }: { title?: string; children: ReactNode; sub?: string }) {
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 20, marginBottom: 16 }}>
      {title && <div style={{ fontSize: 14, fontWeight: 600, marginBottom: sub ? 4 : 14 }}>{title}</div>}
      {sub && <div style={{ color: C.muted, fontSize: 12.5, marginBottom: 14 }}>{sub}</div>}
      {children}
    </div>
  );
}
function Badge({ text }: { text: string }) {
  const t = toneFor(text);
  return (
    <span style={{ color: t.fg, background: t.bg, fontSize: 11.5, fontWeight: 500, padding: "3px 9px", borderRadius: 999, textTransform: "capitalize" }}>
      {text.toLowerCase()}
    </span>
  );
}
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  if (rows.length === 0) return <div style={{ color: C.muted, fontSize: 13, padding: "6px 0" }}>Nothing here yet.</div>;
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} style={{ textAlign: "left", color: C.faint, fontSize: 10.5, letterSpacing: "0.06em", textTransform: "uppercase", fontWeight: 600, padding: "0 14px 10px 0", whiteSpace: "nowrap" }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} style={{ borderTop: `1px solid ${C.border}` }}>
              {r.map((cell, j) => (
                <td key={j} style={{ padding: "11px 14px 11px 0", color: C.text, verticalAlign: "top", whiteSpace: "nowrap" }}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function StatGrid({ items }: { items: { label: string; value: string; sub?: string }[] }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(items.length, 4)}, 1fr)`, gap: 16, marginBottom: 16 }}>
      {items.map((s) => (
        <div key={s.label} style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 18 }}>
          <div style={{ color: C.faint, fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase" }}>{s.label}</div>
          <div style={{ fontSize: 26, fontWeight: 600, marginTop: 8 }}>{s.value}</div>
          {s.sub && <div style={{ color: C.muted, fontSize: 12, marginTop: 4 }}>{s.sub}</div>}
        </div>
      ))}
    </div>
  );
}
function Muted({ children }: { children: ReactNode }) {
  return <span style={{ color: C.muted }}>{children}</span>;
}

const ENDPOINTS: Record<string, string> = {
  Customers: "/api/v1/partner/customers",
  Branding: "/api/v1/partner/whitelabel",
  "Plans & pricing": "/api/v1/partner/plans",
  Commissions: "/api/v1/partner-commissions",
  Invoices: "/api/v1/partner/invoices",
  "SMTP & email": "/api/v1/partner/whitelabel/email-sender",
  "Team & access": "/api/v1/partner/team",
  "Audit logs": "/api/v1/partner/audit",
  Security: "/api/v1/partner/account",
};

type TabState = { loading: boolean; error?: string; data?: unknown };

export default function PartnerPortalNative() {
  const { user, loading } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  useDesignFonts();
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [dashError, setDashError] = useState<string | null>(null);
  const [active, setActive] = useState("Dashboard");
  const [cache, setCache] = useState<Record<string, TabState>>({});
  const loaded = useRef<Set<string>>(new Set());
  const tenantId = user?.tenantId ?? null;

  // Dashboard loads up-front (it also powers the Reports tab).
  useEffect(() => {
    if (!user) return;
    api
      .get<Dashboard>("/api/v1/partner/dashboard")
      .then(setDash)
      .catch((e) => setDashError(e instanceof ApiClientError ? e.message : "Could not load dashboard."));
  }, [user]);

  // Lazy-load the active tab's endpoint the first time it's opened.
  useEffect(() => {
    if (!user) return;
    if (active === "Dashboard" || active === "Reports") return;
    if (CENTRAL_TABS[active]) return;
    const url = active === "Transactions" ? (tenantId ? `/api/v1/wallets/${tenantId}/transactions?limit=25` : null) : ENDPOINTS[active];
    if (!url || loaded.current.has(active)) return;
    loaded.current.add(active);
    setCache((c) => ({ ...c, [active]: { loading: true } }));
    api
      .get<unknown>(url)
      .then((d) => setCache((c) => ({ ...c, [active]: { loading: false, data: d } })))
      .catch((e) => setCache((c) => ({ ...c, [active]: { loading: false, error: e instanceof ApiClientError ? e.message : "Could not load." } })));
  }, [active, user, tenantId]);

  if (loading || !user) {
    return <div style={{ background: C.bg, color: C.muted, minHeight: "100vh", padding: 32, fontFamily: FONT }}>Loading…</div>;
  }

  return (
    <div style={{ display: "flex", height: "100vh", background: C.bg, fontFamily: FONT, color: C.text, overflow: "hidden" }}>
      {/* Sidebar */}
      <aside style={{ width: 236, flexShrink: 0, background: C.panel, borderRight: `1px solid ${C.border}`, display: "flex", flexDirection: "column", overflowY: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "20px 20px 16px" }}>
          <div style={{ width: 30, height: 30, borderRadius: 9, background: C.green, color: C.bg, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: SERIF, fontSize: 17, fontWeight: 600 }}>a</div>
          <div>
            <div style={{ fontFamily: SERIF, fontSize: 18, fontWeight: 500, lineHeight: 1 }}>Nexadly</div>
            <div style={{ fontSize: 10, letterSpacing: "0.08em", color: C.faint, textTransform: "uppercase", marginTop: 3 }}>Partner Portal</div>
          </div>
        </div>

        <nav style={{ padding: "4px 12px 20px", flex: 1 }}>
          {NAV.map(({ group, items }) => (
            <div key={group} style={{ marginTop: 14 }}>
              <div style={{ color: C.faint, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", padding: "0 10px 6px" }}>{group}</div>
              {items.map((item) => {
                const on = item === active;
                return (
                  <button
                    key={item}
                    onClick={() => setActive(item)}
                    style={{
                      display: "block", width: "100%", textAlign: "left", padding: "8px 10px", marginBottom: 2,
                      borderRadius: 8, border: "none", cursor: "pointer",
                      background: on ? C.navActive : "transparent", color: on ? C.text : C.muted,
                      fontFamily: FONT, fontSize: 13.5, fontWeight: on ? 600 : 400,
                    }}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div style={{ borderTop: `1px solid ${C.border}`, padding: "14px 18px", fontSize: 12, color: C.muted }}>
          <div style={{ fontWeight: 500, color: C.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{user.name}</div>
          <div style={{ color: C.faint, fontSize: 11, marginTop: 2 }}>{user.email}</div>
        </div>
      </aside>

      {/* Main */}
      <main style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        <header style={{ height: 56, flexShrink: 0, borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", padding: "0 28px", gap: 16 }}>
          <div style={{ fontSize: 15, fontWeight: 500 }}>{active}</div>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: C.green, background: C.greenDim, borderRadius: 999, padding: "5px 12px" }}>
            <span style={{ width: 6, height: 6, borderRadius: 999, background: C.green }} />
            {dash?.partnerName ?? "Agency"}
          </div>
        </header>

        <div style={{ flex: 1, overflowY: "auto", padding: 28 }}>
          {active === "Dashboard"
            ? renderDashboard(dash, dashError)
            : active === "Reports"
            ? renderReports(dash)
            : CENTRAL_TABS[active]
            ? renderCentral(active)
            : renderDataTab(active, cache[active])}
        </div>
      </main>
    </div>
  );
}

// ---- tab renderers ----------------------------------------------------------
function ErrBox({ msg }: { msg: string }) {
  return <div style={{ border: `1px solid #4a2a2a`, background: "#2a1a1f", color: "#f0a0a0", padding: "12px 16px", borderRadius: 10, marginBottom: 20, fontSize: 13 }}>{msg}</div>;
}
function Loading() {
  return <div style={{ color: C.muted, fontSize: 14, padding: "8px 0" }}>Loading…</div>;
}

function renderDashboard(data: Dashboard | null, error: string | null) {
  if (error) return <ErrBox msg={error} />;
  if (!data) return <Loading />;
  const stats = [
    { label: "Active customers", value: `${data.activeCustomers}`, sub: `${data.customers} total` },
    { label: "Active subscriptions", value: `${data.activeSubscriptionCount}`, sub: "billed monthly" },
    { label: "Contacts", value: data.contacts.toLocaleString("en-IN"), sub: `${data.messagesMonth} msgs this month` },
    { label: "Wallet balance", value: data.walletBalanceCredits.toLocaleString("en-IN"), sub: `of ${data.creditLimitCredits.toLocaleString("en-IN")} credits` },
  ];
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr", gap: 16, marginBottom: 16 }}>
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 22 }}>
          <div style={{ color: C.faint, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase" }}>Base MRR · {data.billingCurrency}</div>
          <div style={{ fontFamily: SERIF, fontSize: 40, fontWeight: 500, color: C.green, marginTop: 8, lineHeight: 1 }}>{money(data.baseMrrInPaisa, data.billingCurrency)}</div>
          <div style={{ color: C.muted, fontSize: 13, marginTop: 8 }}>
            Agency profit {money(data.agencyProfitInPaisa, data.billingCurrency)} · margin {data.partnerMarginEnabled ? `${(data.partnerMarginBps ?? 0) / 100}%` : "off"}
          </div>
        </div>
        <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 14, padding: 22 }}>
          <div style={{ color: C.faint, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase" }}>Demos expiring soon</div>
          <div style={{ fontFamily: SERIF, fontSize: 40, fontWeight: 500, marginTop: 8, lineHeight: 1 }}>{data.demosExpiringSoon}</div>
          <div style={{ color: C.muted, fontSize: 13, marginTop: 8 }}>within the next 7 days</div>
        </div>
      </div>
      <StatGrid items={stats} />
      <Panel title="Plan distribution">
        {data.planDistribution.length === 0 ? (
          <Muted>No active plans yet.</Muted>
        ) : (
          data.planDistribution.map((p) => (
            <div key={p.planId} style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
                <span>{p.name} <span style={{ color: C.faint, fontFamily: MONO, fontSize: 12 }}>· {p.count}</span></span>
                <Muted>{money(p.mrrInPaisa, data.billingCurrency)} · {p.percentage}%</Muted>
              </div>
              <div style={{ height: 6, borderRadius: 999, background: C.border, overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${p.percentage}%`, background: C.green }} />
              </div>
            </div>
          ))
        )}
      </Panel>
    </>
  );
}

function renderReports(data: Dashboard | null) {
  if (!data) return <Loading />;
  return (
    <>
      <Panel sub="A snapshot of your book of business, drawn from live billing data.">
        <StatGrid items={[
          { label: `Base MRR · ${data.billingCurrency}`, value: money(data.baseMrrInPaisa, data.billingCurrency) },
          { label: "Agency profit", value: money(data.agencyProfitInPaisa, data.billingCurrency) },
          { label: "Active subscriptions", value: `${data.activeSubscriptionCount}` },
          { label: "Active customers", value: `${data.activeCustomers} / ${data.customers}` },
        ]} />
      </Panel>
      <Panel title="Revenue by plan">
        <Table
          head={["Plan", "Customers", "MRR", "Share"]}
          rows={data.planDistribution.map((p) => [p.name, p.count, money(p.mrrInPaisa, data.billingCurrency), `${p.percentage}%`])}
        />
      </Panel>
    </>
  );
}

function renderCentral(tab: string) {
  const info = CENTRAL_TABS[tab];
  return (
    <Panel>
      <div style={{ fontFamily: SERIF, fontSize: 22, color: C.text, marginBottom: 10 }}>{tab}</div>
      <div style={{ color: C.muted, fontSize: 14, lineHeight: 1.6, maxWidth: 620 }}>{info.blurb}</div>
      <div style={{ marginTop: 16, display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, color: C.faint, fontFamily: MONO, background: C.panel2, border: `1px solid ${C.border}`, borderRadius: 8, padding: "7px 12px" }}>
        Managed in: {info.where}
      </div>
    </Panel>
  );
}

function renderDataTab(tab: string, state: TabState | undefined) {
  if (!state || state.loading) return <Loading />;
  if (state.error) return <ErrBox msg={state.error} />;
  const d = state.data;

  switch (tab) {
    case "Customers": {
      const rows = (d as Customer[]).map((c) => {
        const sub = c.subscriptions?.[0];
        return [
          <span key="business" style={{ fontWeight: 500 }}>{c.name}</span>,
          <Badge key="status" text={c.status} />,
          sub ? `${sub.plan.displayName}` : <Muted key="plan">—</Muted>,
          <Muted key="usage">{c._count.users}u · {c._count.contacts}c · {c._count.campaigns}camp</Muted>,
          <Muted key="joined">{date(c.createdAt)}</Muted>,
        ];
      });
      return <Panel title={`Customers (${(d as Customer[]).length})`}><Table head={["Business", "Status", "Plan", "Usage", "Joined"]} rows={rows} /></Panel>;
    }
    case "Plans & pricing": {
      const rows = (d as Plan[]).map((p) => [
        <span key="plan" style={{ fontWeight: 500 }}>{p.displayName}</span>,
        money(p.priceInPaisa, "INR"),
        <Muted key="cycle">{p.billingCycle}</Muted>,
        p.messageQuota.toLocaleString("en-IN"),
        p.contactLimit.toLocaleString("en-IN"),
        p.agentLimit,
        p.aiCreditsPerMonth.toLocaleString("en-IN"),
      ]);
      return <Panel title="Plans you resell"><Table head={["Plan", "Price", "Cycle", "Msg quota", "Contacts", "Agents", "AI credits"]} rows={rows} /></Panel>;
    }
    case "Commissions": {
      const r = d as CommissionsResponse;
      const rows = (r.items ?? []).map((x) => [
        <span key="customer" style={{ fontWeight: 500 }}>{x.customerName}</span>,
        plain(x.amount, x.currency),
        <Muted key="rate">{x.commissionPercent}%</Muted>,
        <span key="commission" style={{ color: C.green }}>{plain(x.commissionAmount, x.currency)}</span>,
        <Badge key="status" text={x.status} />,
        <Muted key="date">{date(x.createdAt)}</Muted>,
      ]);
      return (
        <>
          <StatGrid items={[
            { label: "Accrued", value: plain(r.summary.accruedAmount, r.summary.currency), sub: `${r.summary.accruedCount} entries` },
            { label: "Paid out", value: plain(r.summary.paidAmount, r.summary.currency), sub: `${r.summary.paidCount} payouts` },
          ]} />
          <Panel title="Commission ledger"><Table head={["Customer", "Base", "Rate", "Commission", "Status", "Date"]} rows={rows} /></Panel>
        </>
      );
    }
    case "Transactions": {
      const rows = (d as TxResponse).transactions.map((t) => [
        <Muted key="date">{date(t.createdAt)}</Muted>,
        <span key="type" style={{ textTransform: "capitalize" }}>{t.type.toLowerCase().replace(/_/g, " ")}</span>,
        <span key="credits" style={{ color: t.amountCredits >= 0 ? C.green : C.red, fontFamily: MONO }}>{t.amountCredits >= 0 ? "+" : ""}{t.amountCredits.toLocaleString("en-IN")}</span>,
        <Muted key="balance">{t.balanceAfterCredits.toLocaleString("en-IN")}</Muted>,
        <Muted key="reason">{t.reason}</Muted>,
      ]);
      return <Panel title="Wallet ledger" sub="Latest 25 credit movements on your partner wallet."><Table head={["Date", "Type", "Credits", "Balance after", "Reason"]} rows={rows} /></Panel>;
    }
    case "Invoices": {
      const rows = (d as Invoice[]).map((i) => [
        <span key="invoice" style={{ fontFamily: MONO, fontSize: 12.5 }}>{i.invoiceNumber}</span>,
        money(i.amountInCents, i.currency),
        <Badge key="status" text={i.status} />,
        <Muted key="due">{date(i.dueAt)}</Muted>,
        <Muted key="paid">{date(i.paidAt)}</Muted>,
      ]);
      return <Panel title="Invoices"><Table head={["Invoice", "Amount", "Status", "Due", "Paid"]} rows={rows} /></Panel>;
    }
    case "Branding": {
      const b = d as Branding;
      const swatch = (label: string, hex: string) => (
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ width: 26, height: 26, borderRadius: 7, background: hex, border: `1px solid ${C.border}`, flex: "none" }} />
          <div><div style={{ fontSize: 12.5 }}>{label}</div><div style={{ fontFamily: MONO, fontSize: 11.5, color: C.muted }}>{hex}</div></div>
        </div>
      );
      return (
        <>
          <Panel title="Brand identity" sub="Read-only summary — edit these under Branding & theme in your account settings.">
            <div style={{ display: "flex", gap: 28, flexWrap: "wrap" }}>
              {swatch("Primary", b.primaryColor)}
              {swatch("Secondary", b.secondaryColor)}
              {swatch("Accent", b.accentColor)}
            </div>
            <div style={{ marginTop: 18, display: "grid", gridTemplateColumns: "repeat(2, minmax(0,1fr))", gap: 14, fontSize: 13 }}>
              <div><div style={{ color: C.faint, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>Font</div><div style={{ marginTop: 4 }}>{b.fontFamily || <Muted>default</Muted>}</div></div>
              <div><div style={{ color: C.faint, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>Custom CSS</div><div style={{ marginTop: 4 }}>{b.customCss ? "Set" : <Muted>none</Muted>}</div></div>
            </div>
          </Panel>
          {b.logoUrl && (
            <Panel title="Logo">
              <img src={b.logoUrl} alt="Partner logo" style={{ maxHeight: 48, maxWidth: 220, objectFit: "contain" }} />
            </Panel>
          )}
        </>
      );
    }
    case "SMTP & email": {
      const e = d as EmailSender;
      const verified = !!e.emailDomainVerifiedAt;
      return (
        <Panel title="Sending identity" sub="How outbound email is addressed for your account.">
          <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", rowGap: 12, fontSize: 13.5 }}>
            <Muted>From address</Muted><div>{e.emailFromAddress || <Muted>not set</Muted>}</div>
            <Muted>From name</Muted><div>{e.emailFromName || <Muted>not set</Muted>}</div>
            <Muted>Domain</Muted><div><Badge text={verified ? "verified" : "unverified"} /></div>
            {e.emailDomainLastError && (<><Muted>Last error</Muted><div style={{ color: C.red }}>{e.emailDomainLastError}</div></>)}
          </div>
        </Panel>
      );
    }
    case "Team & access": {
      const rows = (d as TeamMember[]).map((m) => [
        <span key="name" style={{ fontWeight: 500 }}>{m.name}</span>,
        <Muted key="email">{m.email}</Muted>,
        m.partnerRole ? <span key="role" style={{ textTransform: "capitalize" }}>{m.partnerRole.toLowerCase()}</span> : <Muted key="role">—</Muted>,
        <Badge key="status" text={m.status} />,
        <Muted key="login">{date(m.lastLoginAt)}</Muted>,
      ]);
      return <Panel title={`Team (${(d as TeamMember[]).length})`}><Table head={["Name", "Email", "Role", "Status", "Last login"]} rows={rows} /></Panel>;
    }
    case "Audit logs": {
      const rows = (d as AuditResponse).logs.map((l) => [
        <Muted key="date">{date(l.createdAt)}</Muted>,
        <Badge key="action" text={l.action} />,
        <span key="resource">{l.resource}</span>,
        <span key="reference" style={{ fontFamily: MONO, fontSize: 11.5, color: C.muted }}>{l.resourceId?.slice(0, 12) || "—"}</span>,
      ]);
      return <Panel title="Activity log" sub="Recent changes across your partner account."><Table head={["When", "Action", "Resource", "Ref"]} rows={rows} /></Panel>;
    }
    case "Security": {
      const a = d as Account;
      return (
        <Panel title="Account & security" sub="Manage your login and business profile.">
          <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", rowGap: 12, fontSize: 13.5 }}>
            <Muted>Signed in as</Muted><div>{a.user.name}</div>
            <Muted>Email</Muted><div>{a.user.email}</div>
            <Muted>Account</Muted><div>{a.account.name} <span style={{ color: C.faint }}>· {a.account.type}</span></div>
            <Muted>Member since</Muted><div>{date(a.user.createdAt)}</div>
          </div>
          <div style={{ marginTop: 16, fontSize: 12.5, color: C.faint }}>Change your password in Account settings.</div>
        </Panel>
      );
    }
    default:
      return <Loading />;
  }
}
