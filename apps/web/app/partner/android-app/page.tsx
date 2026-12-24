"use client";

import Link from "next/link";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { ArrowUpRight, CheckCircle, Download, Smartphone } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import {
  api,
  ApiClientError,
  browserSessionIsCurrent,
  captureBrowserSession,
  tokenStore,
} from "../../../src/lib/api";
import { isImpersonating } from "../../../src/lib/jwtDecode";
import { hostedHttpsUrl } from "../../../src/lib/hostedHttpsUrl";

const endpoint = "/api/v1/partner/android-app";
const currencyFormat = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });

type AndroidApp = {
  pricePaise: number;
  currency: "INR";
  canPurchase: boolean;
  purchaseBlockReason: string | null;
  entitlement: { orderId: string; activatedAt: string } | null;
  order: {
    id: string;
    status: "CREATED" | "PENDING" | "REVIEW" | "PAID" | "EXPIRED";
    amountPaise: number;
    checkoutUrl: string | null;
    createdAt: string;
    expiresAt: string | null;
  } | null;
  build: {
    id: string;
    status: "QUEUED" | "BUILDING" | "PUBLISHED" | "FAILED";
    createdAt: string;
    updatedAt: string;
    publishedAt?: string | null;
    versionCode?: number | null;
    attempts?: number;
    downloadUrl: string | null;
    failureMessage: string | null;
  } | null;
};

type Action = "checkout" | "verify" | "retry";

function shortDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? null : dateFormat.format(date);
}

function purchaseMessage(app: AndroidApp) {
  if (app.order?.status === "CREATED") return "Checkout was created. Continue to open your payment link.";
  if (app.order?.status === "PENDING" || app.order?.status === "REVIEW") return "Waiting for SwiftUPI to confirm your payment.";
  if (app.order?.status === "EXPIRED") return "The previous payment link expired. You can start a new checkout.";
  return null;
}

function releaseMessage(build: AndroidApp["build"], canDownload: boolean) {
  if (build?.status === "QUEUED") return "Your build is queued. It will start automatically when a runner is available.";
  if (build?.status === "BUILDING") return "Preparing, signing and checking your APK. This page updates automatically.";
  if (build?.status === "PUBLISHED") return canDownload
    ? "Your branded release is ready for your customers."
    : "The APK was published. Check that its branded domain is active to restore the customer download.";
  if (build?.status === "FAILED") return build.failureMessage ?? "The release process stopped. Your payment remains recorded.";
  return "Your payment is confirmed. Build status will appear here as soon as processing starts.";
}

function stageFor(app: AndroidApp) {
  if (!app.entitlement) return 0;
  if (!app.build || app.build.status === "QUEUED") return 1;
  return app.build.status === "PUBLISHED" ? 3 : 2;
}

function ReleaseProgress({ app }: { app: AndroidApp }) {
  const stage = stageFor(app);
  const steps = [
    { title: "Payment", help: "SwiftUPI confirms the APK purchase." },
    { title: "Build queued", help: "The runner uses your saved branding and domain." },
    { title: "Build and checks", help: "The system signs and checks the APK." },
    { title: "Customer download", help: "The verified release appears on your branded website." },
  ];
  return (
    <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Release progress">
      {steps.map((step, index) => {
        const complete = index < stage || (index === 3 && app.build?.status === "PUBLISHED");
        const current = index === stage && !complete;
        return (
          <li key={step.title} aria-current={current ? "step" : undefined}
            className={`min-w-0 rounded-xl border p-3.5 ${current ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)]" : "border-[var(--nx-border)] bg-[var(--nx-surface-raised)]"}`}>
            <p className="flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
              {complete
                ? <CheckCircle aria-label="Complete" className="h-4 w-4 shrink-0 text-[var(--ag-green-strong)]" />
                : <span aria-hidden="true" className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] text-xs">{index + 1}</span>}
              {step.title}
            </p>
            <p className="mt-1.5 text-xs leading-5 text-[var(--nx-muted)]">{step.help}</p>
          </li>
        );
      })}
    </ol>
  );
}

function AndroidAppWorkspace() {
  const [app, setApp] = useState<AndroidApp | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const actionInFlight = useRef(false);
  const checkedReturn = useRef<string | null>(null);
  const purchaseKey = useRef<{ previousOrderId: string | null; key: string } | null>(null);
  const responseVersion = useRef(0);
  const orderId = app?.order?.id;
  const pendingPayment = app?.order?.status === "PENDING" || app?.order?.status === "REVIEW";
  const pendingOrder = pendingPayment || app?.order?.status === "CREATED";
  const pendingBuild = Boolean(app?.entitlement && (!app.build || app.build.status === "QUEUED" || app.build.status === "BUILDING"));
  const shouldPoll = pendingOrder || pendingBuild;

  useEffect(() => {
    const controller = new AbortController();
    const session = captureBrowserSession();
    const version = responseVersion.current;
    api.get<AndroidApp>(endpoint, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted && version === responseVersion.current && browserSessionIsCurrent(session)) {
          setApp(data);
          setLoadError(null);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && version === responseVersion.current && browserSessionIsCurrent(session)) {
          setLoadError(error instanceof ApiClientError && error.status === 403
            ? "This APK workspace is available to the owner of an eligible White-label workspace."
            : "Could not load the Android app workspace. Try refreshing the status.");
        }
      });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    if (!shouldPoll || action) return;
    const timeout = window.setTimeout(() => setReload((value) => value + 1), 6000);
    return () => window.clearTimeout(timeout);
  }, [action, reload, shouldPoll]);

  const performAction = useCallback(async (kind: Action, request: () => Promise<AndroidApp>) => {
    if (actionInFlight.current) return;
    const session = captureBrowserSession();
    if (isImpersonating(session.access)) return;
    actionInFlight.current = true;
    responseVersion.current += 1;
    setAction(kind);
    setActionError(null);
    try {
      const next = await request();
      if (!browserSessionIsCurrent(session)) return;
      setApp(next);
      setLoadError(null);
      if (kind === "checkout" && next.order?.status === "PENDING") {
        const checkoutUrl = hostedHttpsUrl(next.order.checkoutUrl);
        if (checkoutUrl) window.location.assign(checkoutUrl.href);
        else setActionError("Your checkout link is unavailable. Refresh the order status.");
      }
    } catch (error) {
      if (browserSessionIsCurrent(session)) {
        setActionError(error instanceof ApiClientError && error.status === 409
          ? "Your order changed. Confirm the latest status before continuing."
          : kind === "checkout" ? "Could not open checkout. Try again to resume the same order."
          : kind === "retry" ? "Could not queue this build. Check Domain health and try again."
          : "Payment confirmation is unavailable. SwiftUPI may take a moment to update.");
        setReload((value) => value + 1);
      }
    } finally {
      actionInFlight.current = false;
      setAction(null);
    }
  }, []);

  const verifyOrder = useCallback((id: string) => performAction(
    "verify",
    () => api.post<AndroidApp>(`${endpoint}/orders/${encodeURIComponent(id)}/verify`, {}),
  ), [performAction]);

  useEffect(() => {
    if (!pendingOrder || !orderId || new URLSearchParams(window.location.search).get("order") !== orderId ||
        checkedReturn.current === orderId) return;
    checkedReturn.current = orderId;
    const url = new URL(window.location.href);
    url.searchParams.delete("order");
    window.history.replaceState(window.history.state, "", url);
    void verifyOrder(orderId);
  }, [orderId, pendingOrder, verifyOrder]);

  function openCheckout() {
    if (!app?.canPurchase || app.entitlement || actionInFlight.current) return;
    const previousOrderId = app.order?.id ?? null;
    const key = purchaseKey.current?.previousOrderId === previousOrderId
      ? purchaseKey.current.key : window.crypto.randomUUID();
    purchaseKey.current = { previousOrderId, key };
    void performAction("checkout", () => api.post<AndroidApp>(`${endpoint}/checkout`, {
      expectedAmountPaise: app.pricePaise,
      idempotencyKey: key,
    }));
  }

  if (!app) {
    return loadError ? (
      <section className="nx-surface space-y-3 p-5">
        <p role="alert" className="text-sm text-[var(--nx-muted)]">{loadError}</p>
        <button type="button" className="nx-workspace-button min-h-10 px-4" onClick={() => { setLoadError(null); setReload((value) => value + 1); }}>Refresh status</button>
      </section>
    ) : <p role="status" className="text-sm text-[var(--nx-muted)]">Loading your Android app workspace…</p>;
  }

  const checkoutUrl = app.order?.status === "PENDING" ? hostedHttpsUrl(app.order.checkoutUrl) : null;
  const downloadUrl = app.entitlement && app.build?.status === "PUBLISHED" ? hostedHttpsUrl(app.build.downloadUrl) : null;
  const customerUrl = downloadUrl?.pathname === "/app/android.apk" && !downloadUrl.search && !downloadUrl.hash ? downloadUrl : null;
  const paymentNote = purchaseMessage(app);
  const publishedAt = app.build?.publishedAt ? shortDate(app.build.publishedAt) : null;
  return (
    <div className="space-y-5">
      {(actionError || loadError) && (
        <p role="alert" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-warning-soft)] p-4 text-sm font-medium text-[var(--nx-text)]">
          {actionError ?? loadError}
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="nx-surface p-5 sm:p-6" aria-labelledby="android-app-order">
          <h2 id="android-app-order" className="text-lg font-bold text-[var(--nx-text)]">
            {app.entitlement ? "APK access active" : "Buy your branded APK"}
          </h2>
          {app.entitlement ? (
            <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">
              Payment confirmed{shortDate(app.entitlement.activatedAt) ? ` on ${shortDate(app.entitlement.activatedAt)}` : ""}.
              {" "}Your release is tracked below.
            </p>
          ) : (
            <>
              <p className="mt-2 text-3xl font-bold tracking-tight text-[var(--nx-text)]">{currencyFormat.format(app.pricePaise / 100)}</p>
              <p className="mt-2 max-w-lg text-sm leading-6 text-[var(--nx-muted)]">Separate APK purchase. Your White-label plan and customer account credits are billed separately.</p>
              {paymentNote && <p role="status" className="mt-3 text-sm font-medium text-[var(--nx-text)]">{paymentNote}</p>}
              {!app.canPurchase && !checkoutUrl && app.purchaseBlockReason && <p className="mt-3 rounded-xl bg-[var(--nx-warning-soft)] p-3 text-sm text-[var(--nx-text)]">{app.purchaseBlockReason}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {app.canPurchase && (
                  <button type="button" disabled={Boolean(action)} onClick={openCheckout}
                    className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 disabled:opacity-60">
                    {action === "checkout" ? "Opening checkout…" : app.order?.status === "CREATED" ? "Resume SwiftUPI checkout" : "Pay with SwiftUPI"}
                  </button>
                )}
                {checkoutUrl && (
                  <a href={checkoutUrl.href} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">
                    Continue payment <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                  </a>
                )}
                {pendingOrder && orderId && (
                  <button type="button" disabled={Boolean(action)} onClick={() => void verifyOrder(orderId)}
                    className="nx-workspace-button min-h-10 px-4 disabled:opacity-60">
                    {action === "verify" ? "Checking payment…" : "Check payment status"}
                  </button>
                )}
              </div>
            </>
          )}
        </section>
        <section className="nx-surface p-5 sm:p-6" aria-labelledby="android-app-brand">
          <h2 id="android-app-brand" className="text-lg font-bold text-[var(--nx-text)]">App identity and website</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Manage the name, square logo, colors and branded domain in White-label Setup. The build uses the settings saved for this workspace.</p>
          <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Branded app sign-in emails use your verified and enabled SMTP server.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/partner/whitelabel" className="nx-workspace-button min-h-10 px-4">White-label setup</Link>
            <Link href="/partner/domains" className="nx-workspace-button min-h-10 px-4">Domain health</Link>
            <Link href="/partner/whitelabel#partner-smtp" className="nx-workspace-button min-h-10 px-4">SMTP status</Link>
          </div>
        </section>
      </div>
      <section className="nx-surface space-y-4 p-5 sm:p-6" aria-labelledby="android-app-release">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="android-app-release" className="text-lg font-bold text-[var(--nx-text)]">Build and publishing</h2>
            <p role="status" className="mt-1.5 text-sm leading-6 text-[var(--nx-muted)]">{app.entitlement
              ? releaseMessage(app.build, Boolean(customerUrl))
              : "After SwiftUPI confirms payment, the system builds, signs, checks and publishes the APK automatically."}</p>
            {publishedAt && <p className="mt-1 text-xs text-[var(--nx-muted)]">Published {publishedAt}{app.build?.versionCode ? ` · Version ${app.build.versionCode}` : ""}</p>}
          </div>
          {customerUrl && (
            <a href={customerUrl.href} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">
              <Download aria-hidden="true" className="h-4 w-4" /> Customer APK download
            </a>
          )}
          {app.entitlement && app.build?.status === "FAILED" && (
            <button type="button" disabled={Boolean(action)}
              onClick={() => void performAction("retry", () => api.post<AndroidApp>(`${endpoint}/build/retry`, {}))}
              className="nx-workspace-button min-h-10 px-4 disabled:opacity-60">
              {action === "retry" ? "Queuing build…" : "Retry build"}
            </button>
          )}
        </div>
        <ReleaseProgress app={app} />
      </section>
    </div>
  );
}

export default function PartnerAndroidAppPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  if (loading || !user) return <PortalLoading label="Loading partner workspace…" />;

  const isOwner = (user.partnerRole ?? "OWNER") === "OWNER";
  const canManage = isOwner && !isImpersonating(tokenStore.getAccess());
  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="nx-surface flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--nx-brand)]">
              <Smartphone aria-hidden="true" className="h-6 w-6" />
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--nx-text)]">Branded Android app</h1>
              <p className="mt-1.5 max-w-xl text-sm leading-6 text-[var(--nx-muted)]">Purchase a branded APK and follow its release from payment confirmation to customer download.</p>
            </div>
          </div>
          <Link href="/partner/plan" className="nx-workspace-button min-h-10 px-4">Partner plan</Link>
        </header>
        {canManage
          ? <AndroidAppWorkspace key={`${user.tenantId}:${user.id}`} />
          : <p className="nx-surface p-5 text-sm text-[var(--nx-muted)]">The workspace owner can manage the APK purchase from their own session.</p>}
      </div>
    </PartnerShell>
  );
}
