"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, type BrowserSessionSnapshot } from "../../lib/api";
import { isImpersonating } from "../../lib/jwtDecode";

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
  setupEmail?: "QUEUED" | "SENT" | "FAILED" | null;
}

interface TierPaymentReceipt {
  paidUntil: string;
  chargedPaise: number;
  walletTransactionId: string;
}

interface LaunchResult extends LaunchStatus {
  branding?: { brandName?: string | null };
  dns: { status: "configured"; recordsCreated: number } | { status: "skipped" | "conflict"; reason: string } | null;
  payment?: TierPaymentReceipt | null;
}

export interface WhiteLabelPartnerPlan {
  tier: { id: string; name: string; whiteLabel: boolean; isActive: boolean; termMonths: number } | null;
  paidWhiteLabelSetupAvailable?: boolean;
  tierFee?: { overdue: boolean; canPay: boolean; feePaise: number; paidUntil: string | null; dueBy: string | null; firstPaymentRequired?: boolean };
  wallet?: { balanceCredits: number; billingMode: string; creditLimit: number } | null;
  domainSleep?: { asleep: boolean };
  renewalsDueIn30Days?: number;
}

const field = "rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]";
const button = "nx-header-action rounded-lg border border-[var(--nx-border-strong)] px-3 py-2 text-sm font-semibold disabled:opacity-50";
const dateLabel = (date: string) => new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" });
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const rupees = (paise: number) => inr.format(paise / 100);

function walletSetupOffer(plan: WhiteLabelPartnerPlan) {
  const tier = plan?.tier;
  const fee = plan?.tierFee;
  if (!tier?.whiteLabel || !tier.isActive || !tier.id || !Number.isSafeInteger(tier.termMonths) || tier.termMonths < 1 ||
    !fee?.canPay || !Number.isSafeInteger(fee.feePaise) || fee.feePaise <= 0) return null;
  const wallet = plan?.wallet;
  const availablePaise = (wallet?.balanceCredits ?? 0) + (wallet?.billingMode === "POSTPAID" ? wallet.creditLimit : 0);
  return { payment: { tierId: tier.id, amountPaise: fee.feePaise, termMonths: tier.termMonths }, availablePaise };
}

export function WhiteLabelLaunch({ tenantId, initialPlan, initialBrandName, branding, disabled, onSave }: {
  tenantId: string;
  initialPlan: WhiteLabelPartnerPlan;
  initialBrandName: string;
  branding: SetupBranding;
  disabled: boolean;
  onSave: (brandName: string | null | undefined, paidUntil?: string) => void;
}) {
  const [host, setHost] = useState("");
  const [brandNameDraft, setBrandNameDraft] = useState<string>();
  const [applyDns, setApplyDns] = useState(false);
  const [result, setResult] = useState<LaunchResult | null>(null);
  const [savedDomain, setSavedDomain] = useState<PortalDomain | null>(null);
  const [domainLoadError, setDomainLoadError] = useState(false);
  const [refreshedPlan, setRefreshedPlan] = useState<WhiteLabelPartnerPlan | null>(null);
  const [isOwnAccount, setIsOwnAccount] = useState(false);
  const [payWithWallet, setPayWithWallet] = useState(false);
  const [receipt, setReceipt] = useState<TierPaymentReceipt | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const mountedSession = useRef<BrowserSessionSnapshot | null>(null);
  const plan = refreshedPlan ?? initialPlan;
  const firstPaymentRequired = plan.tierFee?.firstPaymentRequired === true;

  useEffect(() => {
    let current = true;
    const session = captureBrowserSession();
    mountedSession.current = session;
    setIsOwnAccount(!isImpersonating(session.access));
    if (firstPaymentRequired) return () => { mountedSession.current = null; };
    const query = new URLSearchParams({ tenantId, portalType: "CUSTOMER" });
    void api.get<PortalDomain[]>(`/api/v1/domains?${query}`).then(([first]) => {
      if (current && browserSessionIsCurrent(session) && first) {
        setSavedDomain(first);
        setHost((value) => value || first.domain);
      }
    }).catch(() => {
      if (current && browserSessionIsCurrent(session)) setDomainLoadError(true);
    });
    return () => { current = false; mountedSession.current = null; };
  }, [tenantId, firstPaymentRequired]);

  const tierBlocked = plan?.tier?.whiteLabel === false || plan?.tier?.isActive === false;
  const fee = plan?.tierFee;
  const offer = isOwnAccount ? walletSetupOffer(plan) : null;
  const canFund = offer !== null && offer.availablePaise >= offer.payment.amountPaise;
  const walletSetupAvailable = plan?.paidWhiteLabelSetupAvailable === true;
  const payment = payWithWallet && walletSetupAvailable && canFund ? offer.payment : null;
  const blocked = tierBlocked || fee?.overdue === true;
  const domain = result?.domain ?? savedDomain;
  const activeDomain = host.trim().toLowerCase() === domain?.domain ? domain : null;
  const paused = result?.paused ?? plan?.domainSleep?.asleep;
  const activeId = activeDomain?.id;
  const shouldPoll = Boolean(activeId && !blocked && !paused && activeDomain?.status !== "SUSPENDED");
  const hasResult = Boolean(result);

  useEffect(() => {
    const session = mountedSession.current;
    if (!activeId || !shouldPoll || busy || emailBusy || !session || !browserSessionIsCurrent(session)) return;
    let current = true;
    const refresh = () => {
      if (!browserSessionIsCurrent(session)) return;
      void api.get<LaunchStatus>(`/api/v1/partner/whitelabel/setup/${encodeURIComponent(activeId)}?email=1`).then((data) => {
        if (current && browserSessionIsCurrent(session)) setResult((previous) => ({
          ...data,
          dns: previous?.domain.id === data.domain.id ? previous.dns : null,
          setupEmail: data.setupEmail === undefined && previous?.domain.id === data.domain.id ? previous.setupEmail : data.setupEmail,
        }));
      }).catch(() => {});
    };
    if (!hasResult) refresh();
    const interval = window.setInterval(refresh, result?.loginUrl ? 60_000 : 15_000);
    return () => {
      current = false;
      window.clearInterval(interval);
    };
  }, [activeId, shouldPoll, busy, emailBusy, hasResult, result?.loginUrl]);

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const selectedPayment = event ? payment : null;
    if ((event && disabled) || busy || emailBusy || tierBlocked || (blocked && !selectedPayment)) return;
    const session = mountedSession.current;
    if (!session || !browserSessionIsCurrent(session)) {
      setError("Your browser account changed. Reload this page to continue.");
      return;
    }
    if (selectedPayment && isImpersonating(session.access)) {
      setError("Open your own partner account to pay the tier fee.");
      return;
    }
    if (selectedPayment && !window.confirm(
      `Pay ${rupees(selectedPayment.amountPaise)} from the partner wallet for ${selectedPayment.termMonths} months and set up ${host.trim()}?`,
    )) return;
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const data = await api.post<LaunchResult>("/api/v1/partner/whitelabel/setup", {
        domain: host.trim(),
        ...(event ? { branding: { ...branding, brandName: (brandNameDraft ?? initialBrandName).trim() || undefined }, applyDns } : {}),
        ...(selectedPayment ? { payment: selectedPayment } : {}),
      });
      if (!browserSessionIsCurrent(session)) return;
      setResult((previous) => ({
        ...data,
        dns: event ? data.dns : previous?.dns ?? null,
        setupEmail: data.setupEmail === undefined && previous?.domain.id === data.domain.id ? previous.setupEmail : data.setupEmail,
      }));
      if (data.payment) {
        const confirmed = data.payment;
        setReceipt(confirmed);
        if (plan.tierFee) {
          setRefreshedPlan({
            ...plan,
            tierFee: { ...plan.tierFee, overdue: false, canPay: false, firstPaymentRequired: false, paidUntil: confirmed.paidUntil },
          });
        }
      }
      setDomainLoadError(false);
      setHost(data.domain.domain);
      if (event) {
        onSave(data.branding?.brandName, data.payment?.paidUntil);
        setBrandNameDraft(undefined);
      }
    } catch (err) {
      if (browserSessionIsCurrent(session)) setError(err instanceof ApiClientError ? err.message : "Setup could not finish. Try again.");
    } finally {
      if (selectedPayment && browserSessionIsCurrent(session)) {
        setPayWithWallet(false);
        try {
          const updatedPlan = await api.get<WhiteLabelPartnerPlan>("/api/v1/partner/program");
          if (browserSessionIsCurrent(session)) setRefreshedPlan(updatedPlan);
        } catch { /* The setup response preserves any confirmed payment receipt. */ }
      }
      setBusy(false);
    }
  }

  async function retrySetupEmail() {
    const session = mountedSession.current;
    if (!activeId || result?.setupEmail !== "FAILED" || busy || emailBusy || !session) return;
    if (!browserSessionIsCurrent(session) || isImpersonating(session.access)) {
      setError("Open your own partner account to retry the setup email.");
      return;
    }
    setEmailBusy(true);
    setError("");
    try {
      const data = await api.post<Pick<LaunchStatus, "setupEmail">>(`/api/v1/partner/whitelabel/setup/${encodeURIComponent(activeId)}/email`, {});
      if (browserSessionIsCurrent(session)) {
        setResult((previous) => previous?.domain.id === activeId ? { ...previous, setupEmail: data.setupEmail } : previous);
      }
    } catch (err) {
      if (browserSessionIsCurrent(session)) setError(err instanceof ApiClientError ? err.message : "The setup email could not be queued.");
    } finally {
      setEmailBusy(false);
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
    <section id="white-label-launch" aria-labelledby="white-label-launch-title" className="nx-surface mb-6 scroll-mt-4 p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="white-label-launch-title" className="font-semibold text-[var(--nx-text)]">Set up your branded customer portal</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            {firstPaymentRequired ? "Pay for your first term and connect your customer login domain in one step." : "Save your branding and connect your customer login domain."}
          </p>
        </div>
        <Link href="/partner/plan" className={button}>{plan?.tier?.name ?? "Partner plan"} ↗</Link>
      </div>
      {tierBlocked && <p className="mb-3 text-sm text-[var(--nx-text)]">White-label setup requires an active white-label tier.</p>}
      {!tierBlocked && fee?.overdue && !offer && (
        <p className="mb-3 text-sm text-[var(--nx-text)]">
          {firstPaymentRequired ? "Pay your first term from Partner plan to continue." : "Pay the overdue fee from Partner plan to continue."}
        </p>
      )}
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
        {applyDns && !firstPaymentRequired && <Link href="/partner/domains" className="inline-block text-sm font-medium text-[var(--ag-green-strong)] underline underline-offset-2">Manage Cloudflare connection</Link>}
        {offer && (
          <fieldset disabled={disabled || busy || emailBusy} className="max-w-lg rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
            <legend className="px-1 text-sm font-semibold text-[var(--nx-text)]">Partner tier fee</legend>
            <p className="text-sm text-[var(--nx-muted)]">{rupees(offer.payment.amountPaise)} for {offer.payment.termMonths} months from your partner wallet.</p>
            {!walletSetupAvailable ? (
              <p className="mt-2 text-sm text-[var(--nx-text)]">
                Pay your fee from <Link href="/partner/plan" className="font-medium underline underline-offset-2">Partner plan</Link> while domain hosting is being set up.
              </p>
            ) : canFund ? (
              <label className="mt-2 flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--nx-text)]">
                <input type="checkbox" checked={payWithWallet} onChange={(event) => setPayWithWallet(event.target.checked)} />
                Pay the tier fee and set up this portal
              </label>
            ) : (
              <p className="mt-2 text-sm text-[var(--nx-text)]">
                Available wallet funds {rupees(Math.max(0, offer.availablePaise))}.{" "}
                <Link href="/partner/wallet" className="font-medium text-[var(--ag-green-strong)] underline underline-offset-2">Open partner wallet</Link>
              </p>
            )}
          </fieldset>
        )}
        <button disabled={disabled || busy || emailBusy || tierBlocked || (blocked && !payment)} type="submit" className="min-h-11 rounded-lg bg-[#0b7555] px-4 py-2 text-sm font-semibold text-white hover:bg-[#075c42] disabled:opacity-50">
          {busy ? "Checking setup…" : payment ? `Pay ${rupees(payment.amountPaise)} and set up` : "Set up white label"}
        </button>
      </form>
      {receipt && <p role="status" className="mt-3 text-sm font-medium text-[var(--nx-text)]">{rupees(receipt.chargedPaise)} paid from your partner wallet. Tier paid until {dateLabel(receipt.paidUntil)}.</p>}
      {error && <p role="alert" className="mt-3 text-sm font-medium text-[var(--nx-text)]">{error}</p>}
      {activeDomain && (
        <div className="mt-4 space-y-3 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="font-semibold text-[var(--nx-text)]">
              {result?.checkFailed ? "Verification needs a retry" : paused ? "Portal paused" : activeDomain.status === "LIVE" ? "Domain verified" : activeDomain.status === "SSL_PENDING" ? "Waiting for SSL" : activeDomain.status === "SUSPENDED" ? "Domain suspended" : "Waiting for DNS"}
            </p>
            <div className="flex flex-wrap gap-2">
              {result?.loginUrl && <a className={button} href={result.loginUrl} target="_blank" rel="noopener noreferrer">Open branded login</a>}
              <button type="button" className={button} disabled={busy || emailBusy || blocked || activeDomain.status === "SUSPENDED"} onClick={() => void submit()}>Check DNS and SSL</button>
            </div>
          </div>
          {paused && <p className="text-sm text-[var(--nx-muted)]">See Partner plan for the requirement to reopen customer access.</p>}
          {activeDomain.lastError && <p className="text-sm text-[var(--nx-muted)]">{activeDomain.lastError}</p>}
          {result && !result.checkFailed && !paused && activeDomain.status === "LIVE" && !result.loginUrl && (
            <p className="text-sm text-[var(--nx-muted)]">DNS and SSL are verified. The branded web route is still unreachable. Recheck after the Cloudflare origin is connected.</p>
          )}
          {result?.dns && <p className="text-sm text-[var(--nx-muted)]">{result.dns.status === "configured" ? "The connected zone has the required portal records." : result.dns.reason}</p>}
          {result?.setupEmail && (
            <div className="flex flex-wrap items-center gap-2">
              <p role="status" className="text-sm text-[var(--nx-muted)]">
                {result.setupEmail === "QUEUED" ? "DNS setup email queued." : result.setupEmail === "SENT" ? "DNS setup email sent." : "DNS setup email needs to be sent."}
              </p>
              {result.setupEmail === "FAILED" && isOwnAccount && (
                <button type="button" className={button} disabled={busy || emailBusy} onClick={() => void retrySetupEmail()}>
                  {emailBusy ? "Queueing…" : "Retry setup email"}
                </button>
              )}
            </div>
          )}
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
