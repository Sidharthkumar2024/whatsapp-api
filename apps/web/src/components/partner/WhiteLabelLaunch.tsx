"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, ApiClientError } from "../../lib/api";

interface SetupBranding {
  logoUrl?: string;
  logoSquareUrl?: string;
  faviconUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  fontFamily?: string;
}

interface DnsRecord {
  type: "CNAME" | "TXT";
  host: string;
  value: string;
}

interface PortalDomain {
  id: string;
  domain: string;
  status: string;
  lastError: string | null;
  records: DnsRecord[];
}

interface LaunchStatus {
  domain: PortalDomain;
  paused: boolean;
  checkFailed: boolean;
  loginUrl: string | null;
}

interface LaunchResult extends LaunchStatus {
  branding?: { brandName?: string | null };
  dns: { status: "configured"; recordsCreated: number } | { status: "skipped" | "conflict"; reason: string } | null;
}

interface PartnerPlan {
  tier: { name: string; whiteLabel: boolean; isActive: boolean } | null;
  tierFee?: { overdue: boolean; feePaise: number; paidUntil: string | null; dueBy: string | null; firstPaymentRequired?: boolean };
  domainSleep?: { asleep: boolean };
  renewalsDueIn30Days?: number;
}

const field = "rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]";
const button = "nx-header-action rounded-lg border border-[var(--nx-border-strong)] px-3 py-2 text-sm font-semibold disabled:opacity-50";
const dateLabel = (date: string) => new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" });

export function WhiteLabelLaunch({ tenantId, initialBrandName, branding, disabled, onSave }: {
  tenantId: string;
  initialBrandName: string;
  branding: SetupBranding;
  disabled: boolean;
  onSave: (brandName: string | null | undefined) => void;
}) {
  const [host, setHost] = useState("");
  const [brandNameDraft, setBrandNameDraft] = useState<string>();
  const [applyDns, setApplyDns] = useState(false);
  const [result, setResult] = useState<LaunchResult | null>(null);
  const [savedDomain, setSavedDomain] = useState<PortalDomain | null>(null);
  const [domainLoadError, setDomainLoadError] = useState(false);
  const [plan, setPlan] = useState<PartnerPlan | null>(null);
  const [planLoadError, setPlanLoadError] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setPlan(null);
    setPlanLoadError(false);
    setSavedDomain(null);
    setResult(null);
    setDomainLoadError(false);
    void api.get<PartnerPlan>("/api/v1/partner/program", { signal: controller.signal }).then(async (data) => {
      if (controller.signal.aborted) return;
      setPlan(data);
      if (!data.tier?.whiteLabel || data.tier.isActive === false || data.tierFee?.firstPaymentRequired) return;
      const query = new URLSearchParams({ tenantId, portalType: "CUSTOMER" });
      try {
        const [first] = await api.get<PortalDomain[]>(`/api/v1/domains?${query}`, { signal: controller.signal });
        if (!controller.signal.aborted && first) {
          setSavedDomain(first);
          setHost(value => value || first.domain);
        }
      } catch {
        if (!controller.signal.aborted) setDomainLoadError(true);
      }
    }).catch(() => {
      if (!controller.signal.aborted) setPlanLoadError(true);
    });
    return () => controller.abort();
  }, [tenantId, reload]);

  const blocked = !plan?.tier?.whiteLabel || plan.tier.isActive === false || plan.tierFee?.overdue === true || plan.tierFee?.firstPaymentRequired === true;
  const domain = result?.domain ?? savedDomain;
  const activeDomain = host.trim().toLowerCase() === domain?.domain ? domain : null;
  const paused = result?.paused ?? plan?.domainSleep?.asleep;
  const activeId = activeDomain?.id;
  const shouldPoll = Boolean(activeId && !blocked && !paused && activeDomain?.status !== "SUSPENDED");
  const hasResult = Boolean(result);
  const fee = plan?.tierFee;

  useEffect(() => {
    if (!activeId || !shouldPoll || busy) return;
    let current = true;
    const refresh = () => {
      void api.get<LaunchStatus>(`/api/v1/partner/whitelabel/setup/${encodeURIComponent(activeId)}`).then((data) => {
        if (current) setResult((previous) => ({ ...data, dns: previous?.dns ?? null }));
      }).catch(() => {});
    };
    if (!hasResult) refresh();
    const interval = window.setInterval(refresh, result?.loginUrl ? 60_000 : 15_000);
    return () => {
      current = false;
      window.clearInterval(interval);
    };
  }, [activeId, shouldPoll, busy, hasResult, result?.loginUrl]);

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || blocked) return;
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const data = await api.post<LaunchResult>("/api/v1/partner/whitelabel/setup", {
        domain: host.trim(),
        ...(event ? { branding: { ...branding, brandName: (brandNameDraft ?? initialBrandName).trim() || undefined }, applyDns } : {}),
      });
      setResult((previous) => ({ ...data, dns: event ? data.dns : previous?.dns ?? null }));
      setDomainLoadError(false);
      setHost(data.domain.domain);
      if (event) {
        onSave(data.branding?.brandName);
        setBrandNameDraft(undefined);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Setup could not finish. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function copyRecords(records: DnsRecord[]) {
    try {
      await navigator.clipboard.writeText(records.map(({ type, host, value }) => `${type}\t${host}\t${value}`).join("\n"));
      setCopied(true);
    } catch {
      setError("Clipboard access is unavailable. Select the records below to copy them.");
    }
  }

  return (
    <section aria-labelledby="white-label-launch-title" className="nx-surface mb-6 p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="white-label-launch-title" className="font-semibold text-[var(--nx-text)]">Set up your branded customer portal</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Save the branding above and connect your customer login domain.</p>
        </div>
        <Link href="/partner/plan" className={button}>{plan?.tier?.name ?? "Partner plan"} ↗</Link>
      </div>
      {!plan && <p role="status" className="mb-3 text-sm text-[var(--nx-muted)]">{planLoadError ? "Your plan could not load. Setup is paused until the plan is checked." : "Checking your plan…"}</p>}
      {planLoadError && <button type="button" className={`${button} mb-3`} onClick={() => setReload(value => value + 1)}>Retry plan check</button>}
      {plan && blocked && <p className="mb-3 text-sm text-[var(--nx-text)]">{plan.tierFee?.firstPaymentRequired ? "Buy your first term from Partner plan to unlock setup." : plan.tierFee?.overdue ? "Pay the overdue fee from Partner plan to continue." : "Your current plan does not include white-label setup."}</p>}
      {domainLoadError && <p role="status" className="mb-3 text-sm text-[var(--nx-muted)]">Saved domains could not load. Enter your domain to check it.</p>}
      {fee && fee.feePaise > 0 && !fee.overdue && (
        <p className="mb-3 text-sm text-[var(--nx-muted)]">
          {fee.paidUntil ? `Partner tier paid until ${dateLabel(fee.paidUntil)}.` : fee.dueBy ? `Partner tier fee due ${dateLabel(fee.dueBy)}.` : null}
          {plan?.renewalsDueIn30Days ? ` ${plan.renewalsDueIn30Days} customer renewals due in the next 30 days.` : null}
        </p>
      )}
      <form onSubmit={submit} className="space-y-3">
        <label className="block text-sm font-medium text-[var(--nx-text)]">
          Brand name
          <input value={brandNameDraft ?? initialBrandName} placeholder="Your business name" disabled={busy} maxLength={60} onChange={(event) => setBrandNameDraft(event.target.value)} className={`${field} mt-1 block w-full max-w-md`} />
        </label>
        <label className="block text-sm font-medium text-[var(--nx-text)]">
          Customer portal domain
          <input required value={host} disabled={busy} maxLength={253} onChange={(event) => {
            setHost(event.target.value);
            setError("");
            setCopied(false);
          }} placeholder="app.yourbrand.com" autoCapitalize="none" spellCheck={false} className={`${field} mt-1 block w-full max-w-md`} />
        </label>
        <label className="flex items-center gap-2 text-sm text-[var(--nx-text)]">
          <input type="checkbox" checked={applyDns} onChange={(event) => setApplyDns(event.target.checked)} disabled={busy} />
          Add DNS records through my connected Cloudflare zone
        </label>
        {applyDns && <Link href="/partner/domains" className="inline-block text-sm font-medium text-[var(--ag-green-strong)] underline underline-offset-2">Manage Cloudflare connection</Link>}
        <button disabled={disabled || busy || blocked} type="submit" className="rounded-lg bg-[#0b7555] px-4 py-2 text-sm font-semibold text-white hover:bg-[#075c42] disabled:opacity-50">
          {busy ? "Checking setup…" : "Set up white label"}
        </button>
      </form>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-[var(--nx-text)]">{error}</p>}
      {activeDomain && (
        <div className="mt-4 space-y-3 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="font-semibold text-[var(--nx-text)]">
              {result?.checkFailed ? "Verification needs a retry" : paused ? "Portal paused" : activeDomain.status === "LIVE" ? "Domain verified" : activeDomain.status === "SSL_PENDING" ? "Waiting for SSL" : activeDomain.status === "SUSPENDED" ? "Domain suspended" : "Waiting for DNS"}
            </p>
            <div className="flex flex-wrap gap-2">
              {result?.loginUrl && <a className={button} href={result.loginUrl} target="_blank" rel="noopener noreferrer">Open branded login</a>}
              <button type="button" className={button} disabled={busy || blocked || activeDomain.status === "SUSPENDED"} onClick={() => void submit()}>Check DNS and SSL</button>
            </div>
          </div>
          {paused && <p className="text-sm text-[var(--nx-muted)]">See Partner plan for the requirement to reopen customer access.</p>}
          {activeDomain.lastError && <p className="text-sm text-[var(--nx-muted)]">{activeDomain.lastError}</p>}
          {result && !result.checkFailed && !paused && activeDomain.status === "LIVE" && !result.loginUrl && (
            <p className="text-sm text-[var(--nx-muted)]">DNS and SSL are verified. The branded web route is still unreachable. Recheck after the Cloudflare origin is connected.</p>
          )}
          {result?.dns && <p className="text-sm text-[var(--nx-muted)]">{result.dns.status === "configured" ? "The connected zone has the required portal records." : result.dns.reason}</p>}
          <dl aria-label="Portal DNS records" className="space-y-2">
            {activeDomain.records.map((record) => (
              <div key={record.type} className="rounded-md border border-[var(--nx-border)] p-2">
                <dt className="text-xs font-semibold text-[var(--nx-muted)]">{record.type}</dt>
                <dd className="break-all font-mono text-xs text-[var(--nx-text)]">{record.host}</dd>
                <dd className="break-all font-mono text-xs text-[var(--nx-text)]">{record.value}</dd>
              </div>
            ))}
          </dl>
          <button type="button" className={button} onClick={() => void copyRecords(activeDomain.records)}>{copied ? "DNS records copied" : "Copy DNS records"}</button>
        </div>
      )}
    </section>
  );
}
