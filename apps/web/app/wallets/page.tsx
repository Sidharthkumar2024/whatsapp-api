"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CreditCard,
  Globe2,
  Landmark,
  ShieldCheck,
  Smartphone,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, API_BASE, ApiClientError, tokenStore } from "../../src/lib/api";
import {
  buildInvoicePdfDownloadUrl,
  invoicePdfFileName,
} from "../../src/lib/invoiceDownload";
import {
  buildRechargeBreakdown,
  gatewayForRechargeMethod,
  rechargePresetsForGateway,
  RECHARGE_METHODS,
  type RechargeGateway,
  type RechargePaymentMethod,
} from "../../src/lib/rechargeCheckout";

interface TenantSummary {
  id: string;
  name: string;
  type: string;
  status: string;
  parentTenantId?: string | null;
}

type WalletType = "WHATSAPP_USAGE" | "AI_CREDIT" | "PARTNER_CREDIT";

interface Wallet {
  id: string;
  tenantId: string;
  type: WalletType;
  status: "ACTIVE" | "SUSPENDED";
  billingMode: "PREPAID" | "POSTPAID";
  balanceCredits: number;
  reservedCredits: number;
  creditLimit: number;
  lowBalanceThreshold: number;
  autoRechargeEnabled: boolean;
  autoRechargeAmountCredits?: number;
  autoRechargePaymentProvider?: "razorpay" | "stripe" | null;
  autoRechargePaymentMethodToken?: string | null;
  autoRechargeCustomerId?: string | null;
  autoRechargeBillingEmail?: string | null;
  autoRechargeBillingContact?: string | null;
  updatedAt: string;
}

type AutoRechargeProvider = "razorpay" | "stripe" | "";

interface WalletRow {
  tenant: TenantSummary;
  wallet: Wallet;
  wallets?: Wallet[];
}

interface WalletListResponse {
  items: WalletRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface CustomerWalletsResponse {
  wallets: Wallet[];
  primaryWallet: Wallet;
  aiWallet: Wallet | null;
}

interface CustomerCouponQuote {
  couponId: string;
  partnerTenantId: string;
  customerTenantId: string;
  code: string;
  usageType: "SINGLE_USE" | "MULTI_USE";
  currency: string;
  originalAmount: number;
  discountAmount: number;
  finalAmount: number;
}

interface WalletTransaction {
  id: string;
  type: string;
  direction: "CREDIT" | "DEBIT";
  amountCredits: number;
  balanceAfterCredits: number;
  reason: string;
  createdAt: string;
  actorUser?: { name: string; email: string } | null;
  counterpartyWallet?: {
    tenant: { id: string; name: string; type: string };
  } | null;
  wallet?: { id: string; type: WalletType } | null;
}

interface TransactionResponse {
  items: WalletTransaction[];
}

interface Invoice {
  id: string;
  invoiceNumber: string;
  amountInPaisa: number;
  subtotalInPaisa: number;
  taxInPaisa: number;
  currency: string;
  status: string;
  pdfUrl: string | null;
  paymentOrderId: string | null;
  rechargeRequestId: string | null;
  paidAt: string | null;
  createdAt: string;
}

type WalletUsageCategory = "messaging" | "ai" | "workflow" | "other";
type UsageWindowDays = 7 | 30 | 90;

interface WalletUsageDay {
  day: string;
  messaging: number;
  ai: number;
  workflow: number;
  other: number;
  total: number;
}

interface WalletUsageSummary {
  windowDays: number;
  windowStartIso: string;
  totalDebited: number;
  byCategory: Record<WalletUsageCategory, number>;
  days: WalletUsageDay[];
}

function formatCredits(value: number) {
  return new Intl.NumberFormat("en-IN").format(value);
}

function formatDayLabel(day: string) {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

const RAZORPAY_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";
const STRIPE_JS_SRC = "https://js.stripe.com/v3/";

// Single-flight loaders so concurrent recharge clicks don't append
// duplicate <script> tags.
let razorpayCheckoutPromise: Promise<void> | null = null;
function loadRazorpayCheckout(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if ((window as unknown as { Razorpay?: unknown }).Razorpay) {
    return Promise.resolve();
  }
  if (razorpayCheckoutPromise) return razorpayCheckoutPromise;
  razorpayCheckoutPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = RAZORPAY_CHECKOUT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      razorpayCheckoutPromise = null;
      reject(new Error("Failed to load Razorpay Checkout"));
    };
    document.head.appendChild(script);
  });
  return razorpayCheckoutPromise;
}

let stripeJsPromise: Promise<void> | null = null;
function loadStripeJs(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if ((window as unknown as { Stripe?: unknown }).Stripe) {
    return Promise.resolve();
  }
  if (stripeJsPromise) return stripeJsPromise;
  stripeJsPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = STRIPE_JS_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      stripeJsPromise = null;
      reject(new Error("Failed to load Stripe.js"));
    };
    document.head.appendChild(script);
  });
  return stripeJsPromise;
}

const USAGE_WINDOWS: UsageWindowDays[] = [7, 30, 90];
const PAYMENT_METHOD_ICONS: Record<RechargePaymentMethod, LucideIcon> = {
  UPI: Smartphone,
  NETBANKING: Landmark,
  CARD: CreditCard,
  WALLET: WalletCards,
  INTERNATIONAL_CARD: Globe2,
};
const CUSTOMER_WALLET_TYPES: Array<{
  key: Extract<WalletType, "WHATSAPP_USAGE" | "AI_CREDIT">;
  label: string;
  shortLabel: string;
  description: string;
  accent: string;
}> = [
  {
    key: "WHATSAPP_USAGE",
    label: "WhatsApp Usage Wallet",
    shortLabel: "WhatsApp",
    description: "NexaFlow-billed WhatsApp services. Manage direct Meta charges in WhatsApp Manager.",
    accent: "from-emerald-500 to-teal-500",
  },
  {
    key: "AI_CREDIT",
    label: "AI Credit Wallet",
    shortLabel: "AI Credit",
    description:
      "AI agents, reply suggestions, scoring, and creative generation.",
    accent: "from-violet-500 to-indigo-500",
  },
];
const USAGE_CATEGORIES: Array<{
  key: WalletUsageCategory;
  label: string;
  barClass: string;
  badgeClass: string;
}> = [
  {
    key: "messaging",
    label: "Messaging",
    barClass: "bg-emerald-500",
    badgeClass: "bg-emerald-50 text-emerald-700",
  },
  {
    key: "ai",
    label: "AI",
    barClass: "bg-violet-500",
    badgeClass: "bg-violet-50 text-violet-700",
  },
  {
    key: "workflow",
    label: "Workflow",
    barClass: "bg-sky-500",
    badgeClass: "bg-sky-50 text-sky-700",
  },
  {
    key: "other",
    label: "Other",
    barClass: "bg-slate-400",
    badgeClass: "bg-slate-100 text-slate-700",
  },
];

function statusClass(status: string) {
  return status === "ACTIVE"
    ? "bg-emerald-50 text-emerald-700"
    : "bg-red-50 text-red-700";
}

function walletLabel(type: WalletType) {
  return (
    CUSTOMER_WALLET_TYPES.find((wallet) => wallet.key === type)?.label ??
    type.replace(/_/g, " ")
  );
}

function shortWalletLabel(type: WalletType) {
  return (
    CUSTOMER_WALLET_TYPES.find((wallet) => wallet.key === type)?.shortLabel ??
    type.replace(/_/g, " ")
  );
}

function walletFor(row: WalletRow | undefined, type: WalletType) {
  if (!row) return null;
  return (
    row.wallets?.find((wallet) => wallet.type === type) ??
    (row.wallet.type === type ? row.wallet : null)
  );
}

export default function WalletsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN", "WHITE_LABEL_ADMIN", "BUSINESS_ADMIN"],
  });
  const [rows, setRows] = useState<WalletRow[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState("");
  const [selectedWalletType, setSelectedWalletType] =
    useState<WalletType>("WHATSAPP_USAGE");
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [direction, setDirection] = useState<"CREDIT" | "DEBIT">("CREDIT");
  const [amountCredits, setAmountCredits] = useState("1000");
  const [reason, setReason] = useState("Manual wallet adjustment");

  const [billingMode, setBillingMode] = useState<"PREPAID" | "POSTPAID">(
    "PREPAID",
  );
  const [status, setStatus] = useState<"ACTIVE" | "SUSPENDED">("ACTIVE");
  const [creditLimit, setCreditLimit] = useState("0");
  const [lowBalanceThreshold, setLowBalanceThreshold] = useState("100");

  // Auto-recharge config (T-021). The back-end already runs the
  // scheduled scanAutoRecharge worker on these fields; this UI gives
  // the tenant a way to turn it on without filing a SuperAdmin ticket.
  const [autoRechargeEnabled, setAutoRechargeEnabled] = useState(false);
  const [autoRechargeAmount, setAutoRechargeAmount] = useState("0");
  const [autoRechargeProvider, setAutoRechargeProvider] =
    useState<AutoRechargeProvider>("");
  const [autoRechargeToken, setAutoRechargeToken] = useState("");
  const [savingAutoRecharge, setSavingAutoRecharge] = useState(false);

  // Saved payment method (T-021 follow-up). The card/UPI handle is
  // minted by the gateway (Stripe SetupIntent / Razorpay recurring
  // auth) and confirmed server-side — the token input above is only
  // an admin escape hatch.
  const [billingEmail, setBillingEmail] = useState("");
  const [billingContact, setBillingContact] = useState("");
  const [savingPaymentMethod, setSavingPaymentMethod] = useState(false);
  // Non-null while a Stripe Payment Element is mounted awaiting card
  // entry; holds the SetupIntent id the confirm endpoint verifies.
  const [stripeSetupIntentId, setStripeSetupIntentId] = useState<string | null>(
    null,
  );
  const stripeCtxRef = useRef<{
    stripe: {
      confirmSetup: (opts: {
        elements: unknown;
        redirect: "if_required";
      }) => Promise<{ error?: { message?: string } }>;
    };
    elements: unknown;
  } | null>(null);

  const [toTenantId, setToTenantId] = useState("");
  const [transferAmount, setTransferAmount] = useState("500");
  const [transferReason, setTransferReason] = useState("Credit transfer");

  // Customer self-recharge (Claude FINAL §4). Amount is held in INR
  // (display units) and converted to paise before POSTing.
  const [rechargeAmount, setRechargeAmount] = useState("500");
  const [recharging, setRecharging] = useState(false);
  const [gateway, setGateway] = useState<RechargeGateway>("RAZORPAY");
  const [paymentMethod, setPaymentMethod] =
    useState<RechargePaymentMethod>("UPI");
  const [couponCode, setCouponCode] = useState("");
  const [couponQuote, setCouponQuote] = useState<CustomerCouponQuote | null>(
    null,
  );
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  // Manual bank transfer request (Claude FINAL §4 slice 6).
  const [manualAmount, setManualAmount] = useState("");
  const [manualProofUrl, setManualProofUrl] = useState("");
  const [manualReference, setManualReference] = useState("");
  const [manualNote, setManualNote] = useState("");
  const [filingManual, setFilingManual] = useState(false);

  // Customer invoices (Claude FINAL §4 slice 9). Auto-issued on
  // every successful recharge; the PDF endpoint can generate files
  // on demand, so the UI does not depend on pdfUrl being prefilled.
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<
    string | null
  >(null);
  const [usageWindow, setUsageWindow] = useState<UsageWindowDays>(30);
  const [usage, setUsage] = useState<WalletUsageSummary | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);

  const canManage =
    user?.role === "SUPER_ADMIN" || user?.role === "WHITE_LABEL_ADMIN";
  const canSelfRecharge = user?.role === "BUSINESS_ADMIN";
  const selected = useMemo(
    () => rows.find((row) => row.tenant.id === selectedTenantId) ?? rows[0],
    [rows, selectedTenantId],
  );
  const selectedWallet = useMemo(
    () => walletFor(selected, selectedWalletType) ?? selected?.wallet ?? null,
    [selected, selectedWalletType],
  );
  const rechargePresets = rechargePresetsForGateway(gateway);
  const rechargeValue = Number(rechargeAmount);
  const rechargeBreakdown = buildRechargeBreakdown(
    rechargeValue,
    (couponQuote?.discountAmount ?? 0) / 100,
  );
  const rechargeCurrency = gateway === "STRIPE" ? "USD" : "INR";
  const rechargeSymbol = gateway === "STRIPE" ? "$" : "₹";

  useEffect(() => {
    setCouponQuote(null);
  }, [gateway, rechargeAmount]);

  const syncSettings = useCallback(
    (wallet: Wallet) => {
      setBillingMode(wallet.billingMode);
      setStatus(wallet.status);
      setCreditLimit(String(wallet.creditLimit));
      setLowBalanceThreshold(String(wallet.lowBalanceThreshold));
      setAutoRechargeEnabled(wallet.autoRechargeEnabled);
      setAutoRechargeAmount(String(wallet.autoRechargeAmountCredits ?? 0));
      setAutoRechargeProvider(
        (wallet.autoRechargePaymentProvider ?? "") as AutoRechargeProvider,
      );
      setAutoRechargeToken(wallet.autoRechargePaymentMethodToken ?? "");
      setBillingEmail(wallet.autoRechargeBillingEmail ?? user?.email ?? "");
      setBillingContact(wallet.autoRechargeBillingContact ?? "");
    },
    [user?.email],
  );

  const loadWallets = useCallback(async () => {
    setErr(null);
    try {
      const data = await api.get<WalletListResponse>(
        "/api/v1/wallets?limit=100",
      );
      let items = data.items;
      if (canSelfRecharge && items[0]) {
        const customerWallets = await api.get<CustomerWalletsResponse>(
          "/api/v1/customer/wallets",
        );
        items = items.map((item, index) =>
          index === 0
            ? {
                ...item,
                wallet:
                  customerWallets.primaryWallet ??
                  customerWallets.wallets[0] ??
                  item.wallet,
                wallets: customerWallets.wallets,
              }
            : item,
        );
      }
      setRows(items);
      const first = items[0];
      setSelectedTenantId((current) => current || first?.tenant.id || "");
      if (first && !selectedTenantId) {
        syncSettings(walletFor(first, "WHATSAPP_USAGE") ?? first.wallet);
      }
    } catch (error) {
      setErr(
        error instanceof ApiClientError
          ? error.message
          : "Failed to load wallets",
      );
    }
  }, [canSelfRecharge, selectedTenantId, syncSettings]);

  const loadTransactions = useCallback(
    async (tenantId: string, walletType: WalletType = selectedWalletType) => {
      if (!tenantId) return;
      try {
        const endpoint = canSelfRecharge
          ? `/api/v1/customer/wallets/ledger?limit=25&walletType=${walletType}`
          : `/api/v1/wallets/${tenantId}/transactions?limit=25&walletType=${walletType}`;
        const data = await api.get<TransactionResponse>(endpoint);
        setTransactions(data.items);
      } catch (error) {
        setErr(
          error instanceof ApiClientError
            ? error.message
            : "Failed to load transactions",
        );
      }
    },
    [canSelfRecharge, selectedWalletType],
  );

  /**
   * Loads the customer's auto-issued invoices. Uses the customer
   * endpoint (server enforces tenant scope) so this works even for
   * BUSINESS_ADMIN users who can't hit the SuperAdmin /api/v1/wallets
   * paths. Silently swallows errors — the rest of the page is more
   * important than this list, and the UI degrades to an empty
   * "No invoices yet" gracefully.
   */
  const loadInvoices = useCallback(async () => {
    try {
      const data = await api.get<Invoice[]>(
        `/api/v1/customer/wallets/invoices`,
      );
      setInvoices(data);
    } catch {
      setInvoices([]);
    }
  }, []);

  /**
   * Loads the current tenant's debit-only usage graph. This intentionally
   * uses the customer endpoint, so only BUSINESS_ADMIN users call it.
   * Platform admins still have the full ledger through the selected
   * tenant management routes.
   */
  const loadUsage = useCallback(
    async (days: UsageWindowDays = usageWindow) => {
      if (!canSelfRecharge) return;
      setUsageLoading(true);
      try {
        const data = await api.get<WalletUsageSummary>(
          `/api/v1/customer/wallets/usage?sinceDays=${days}&walletType=${selectedWalletType}`,
        );
        setUsage(data);
      } catch {
        setUsage(null);
      } finally {
        setUsageLoading(false);
      }
    },
    [canSelfRecharge, selectedWalletType, usageWindow],
  );

  async function downloadInvoicePdf(invoice: Invoice) {
    setErr(null);
    setNotice(null);
    setDownloadingInvoiceId(invoice.id);
    try {
      const headers = new Headers();
      const token = tokenStore.getAccess();
      if (token) headers.set("Authorization", `Bearer ${token}`);

      const response = await fetch(
        buildInvoicePdfDownloadUrl(API_BASE, invoice.id),
        { headers },
      );
      if (!response.ok) {
        let message = `Invoice download failed (${response.status}).`;
        try {
          const parsed = (await response.clone().json()) as {
            error?: { message?: string };
          };
          if (parsed.error?.message) message = parsed.error.message;
        } catch {
          // Non-JSON error responses keep the generic status message.
        }
        throw new Error(message);
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        throw new Error("Invoice PDF was empty.");
      }

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = invoicePdfFileName(invoice.invoiceNumber);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      setNotice(`Invoice ${invoice.invoiceNumber} downloaded.`);
    } catch (error) {
      setErr(
        error instanceof Error ? error.message : "Invoice download failed.",
      );
    } finally {
      setDownloadingInvoiceId(null);
    }
  }

  useEffect(() => {
    if (!user?.id) return;
    void loadWallets();
  }, [user?.id, loadWallets]);

  useEffect(() => {
    if (!selected) return;
    setSelectedTenantId(selected.tenant.id);
    syncSettings(selectedWallet ?? selected.wallet);
    void loadTransactions(selected.tenant.id, selectedWalletType);
    if (canSelfRecharge) void loadInvoices();
  }, [
    selected,
    selectedWallet,
    selectedWalletType,
    canSelfRecharge,
    loadInvoices,
    loadTransactions,
    syncSettings,
  ]);

  useEffect(() => {
    if (!user?.id || !canSelfRecharge) {
      setUsage(null);
      return;
    }
    void loadUsage(usageWindow);
  }, [user?.id, canSelfRecharge, usageWindow, selectedWalletType, loadUsage]);

  async function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !canManage) return;
    setErr(null);
    setNotice(null);
    try {
      await api.post(`/api/v1/wallets/${selected.tenant.id}/adjust`, {
        walletType: selectedWalletType,
        direction,
        amountCredits: Number(amountCredits),
        reason,
      });
      setNotice("Wallet adjusted and transaction recorded.");
      await loadWallets();
      await loadTransactions(selected.tenant.id, selectedWalletType);
    } catch (error) {
      setErr(
        error instanceof ApiClientError ? error.message : "Adjustment failed",
      );
    }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !canManage) return;
    setErr(null);
    setNotice(null);
    try {
      await api.patch(`/api/v1/wallets/${selected.tenant.id}/settings`, {
        walletType: selectedWalletType,
        status,
        billingMode,
        creditLimit: Number(creditLimit),
        lowBalanceThreshold: Number(lowBalanceThreshold),
      });
      setNotice("Wallet settings saved.");
      await loadWallets();
    } catch (error) {
      setErr(
        error instanceof ApiClientError
          ? error.message
          : "Settings update failed",
      );
    }
  }

  async function saveAutoRecharge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !canManage) return;
    setErr(null);
    setNotice(null);

    // When the operator turns auto-recharge on, validate they've
    // filled the dependent fields. The back-end accepts partial
    // saves (each field is optional on the PATCH), but enabling
    // without an amount/provider would silently no-op every scan
    // — easy to miss, so we surface it here instead.
    if (autoRechargeEnabled) {
      const amount = Number(autoRechargeAmount);
      if (!Number.isFinite(amount) || amount <= 0) {
        setErr(
          "Recharge amount must be greater than 0 when auto-recharge is on.",
        );
        return;
      }
      if (!autoRechargeProvider) {
        setErr("Pick a payment provider before turning auto-recharge on.");
        return;
      }
      if (!autoRechargeToken.trim()) {
        setErr(
          "Add a saved payment method token before turning auto-recharge on.",
        );
        return;
      }
    }

    setSavingAutoRecharge(true);
    try {
      await api.patch(`/api/v1/wallets/${selected.tenant.id}/settings`, {
        walletType: selectedWalletType,
        autoRechargeEnabled,
        autoRechargeAmountCredits: Number(autoRechargeAmount),
        autoRechargePaymentProvider: autoRechargeProvider || null,
        autoRechargePaymentMethodToken: autoRechargeToken.trim() || null,
      });
      setNotice("Auto-recharge config saved.");
      await loadWallets();
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Save failed");
    } finally {
      setSavingAutoRecharge(false);
    }
  }

  /**
   * Customer (BUSINESS_ADMIN) self-serve settings save. Hits the
   * tenant-scoped customer endpoint — which whitelists low-balance +
   * auto-recharge and rejects admin-only fields server-side — instead
   * of the SuperAdmin /wallets/:tenantId/settings PATCH.
   */
  async function saveCustomerSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSelfRecharge) return;
    setErr(null);
    setNotice(null);

    if (autoRechargeEnabled) {
      const amount = Number(autoRechargeAmount);
      if (!Number.isFinite(amount) || amount <= 0) {
        setErr(
          "Recharge amount must be greater than 0 when auto-recharge is on.",
        );
        return;
      }
      if (!autoRechargeProvider) {
        setErr("Pick a payment provider before turning auto-recharge on.");
        return;
      }
      if (!autoRechargeToken.trim()) {
        setErr(
          "Add a saved payment method token before turning auto-recharge on.",
        );
        return;
      }
    }

    setSavingAutoRecharge(true);
    try {
      await api.put(`/api/v1/customer/wallets/settings`, {
        lowBalanceThreshold: Number(lowBalanceThreshold),
        autoRechargeEnabled,
        autoRechargeAmountCredits: Number(autoRechargeAmount),
        autoRechargePaymentProvider: autoRechargeProvider || null,
        autoRechargePaymentMethodToken: autoRechargeToken.trim() || null,
        autoRechargeBillingEmail: billingEmail.trim() || null,
        autoRechargeBillingContact: billingContact.trim() || null,
      });
      setNotice("Wallet settings saved.");
      await loadWallets();
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Save failed");
    } finally {
      setSavingAutoRecharge(false);
    }
  }

  /**
   * Starts the gateway-hosted payment-method save flow (T-021
   * follow-up). Stripe mounts a Payment Element inline; Razorpay opens
   * Checkout with `recurring: "1"` so the ₹1 auth mints a reusable
   * token. Either way the confirm endpoint verifies with the gateway
   * server-side before anything is persisted.
   */
  async function startSavePaymentMethod() {
    setErr(null);
    setNotice(null);
    if (!autoRechargeProvider) {
      setErr("Pick a payment provider first.");
      return;
    }
    if (!billingEmail.trim()) {
      setErr("Enter a billing email first.");
      return;
    }
    if (autoRechargeProvider === "razorpay" && !billingContact.trim()) {
      setErr("Enter a billing contact number for Razorpay.");
      return;
    }
    setSavingPaymentMethod(true);
    try {
      if (autoRechargeProvider === "stripe") {
        const setup = await api.post<{
          setupIntentId: string;
          clientSecret: string | null;
          publishableKey: string | null;
        }>("/api/v1/customer/wallets/payment-method/setup", {
          provider: "stripe",
          email: billingEmail.trim(),
        });
        if (!setup.clientSecret || !setup.publishableKey) {
          setErr("Stripe keys not returned by server.");
          return;
        }
        await loadStripeJs();
        const win = window as unknown as {
          Stripe?: (key: string) => {
            elements: (opts: { clientSecret: string }) => {
              create: (type: string) => { mount: (sel: string) => void };
            };
            confirmSetup: (opts: {
              elements: unknown;
              redirect: "if_required";
            }) => Promise<{ error?: { message?: string } }>;
          };
        };
        if (!win.Stripe) {
          setErr("Could not load Stripe.js. Refresh and try again.");
          return;
        }
        const stripe = win.Stripe(setup.publishableKey);
        const elements = stripe.elements({ clientSecret: setup.clientSecret });
        elements.create("payment").mount("#autorecharge-stripe-element");
        stripeCtxRef.current = { stripe, elements };
        setStripeSetupIntentId(setup.setupIntentId);
        setNotice("Enter your card details below, then press Confirm card.");
        return;
      }

      // ---- Razorpay path ----
      const setup = await api.post<{
        customerId: string;
        orderId: string;
        amount: number;
        currency: string;
        keyId: string | null;
      }>("/api/v1/customer/wallets/payment-method/setup", {
        provider: "razorpay",
        email: billingEmail.trim(),
        contact: billingContact.trim(),
      });
      if (!setup.keyId) {
        setErr("Razorpay key not returned by server.");
        return;
      }
      await loadRazorpayCheckout();
      const win = window as unknown as {
        Razorpay?: new (opts: Record<string, unknown>) => { open(): void };
      };
      if (!win.Razorpay) {
        setErr("Could not load Razorpay Checkout. Refresh and try again.");
        return;
      }
      const checkout = new win.Razorpay({
        key: setup.keyId,
        order_id: setup.orderId,
        customer_id: setup.customerId,
        recurring: "1",
        amount: setup.amount,
        currency: setup.currency,
        name: "Save payment method",
        description: "₹1 authorization to save your card for auto-recharge",
        prefill: { email: billingEmail.trim(), contact: billingContact.trim() },
        handler: (response: { razorpay_payment_id?: string }) => {
          void confirmRazorpayPaymentMethod(response.razorpay_payment_id);
        },
        modal: {
          ondismiss: () => {
            setNotice("Setup dismissed. No payment method was saved.");
          },
        },
      });
      checkout.open();
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? e.message
          : "Payment-method setup could not be started.",
      );
    } finally {
      setSavingPaymentMethod(false);
    }
  }

  async function confirmRazorpayPaymentMethod(paymentId?: string) {
    if (!paymentId) {
      setErr("Razorpay did not return a payment id.");
      return;
    }
    try {
      const result = await api.post<{ paymentMethodToken: string }>(
        "/api/v1/customer/wallets/payment-method/confirm",
        {
          provider: "razorpay",
          paymentId,
          billingEmail: billingEmail.trim(),
          billingContact: billingContact.trim(),
        },
      );
      setAutoRechargeToken(result.paymentMethodToken);
      setNotice("Payment method saved. You can now enable auto-recharge.");
      await loadWallets();
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? e.message
          : "Could not confirm the saved payment method.",
      );
    }
  }

  async function confirmStripePaymentMethod() {
    const ctx = stripeCtxRef.current;
    if (!ctx || !stripeSetupIntentId) return;
    setSavingPaymentMethod(true);
    setErr(null);
    try {
      const { error } = await ctx.stripe.confirmSetup({
        elements: ctx.elements,
        redirect: "if_required",
      });
      if (error) {
        setErr(error.message ?? "Card confirmation failed.");
        return;
      }
      const result = await api.post<{ paymentMethodToken: string }>(
        "/api/v1/customer/wallets/payment-method/confirm",
        { provider: "stripe", setupIntentId: stripeSetupIntentId },
      );
      setAutoRechargeToken(result.paymentMethodToken);
      setStripeSetupIntentId(null);
      stripeCtxRef.current = null;
      setNotice("Card saved. You can now enable auto-recharge.");
      await loadWallets();
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? e.message
          : "Could not confirm the saved card.",
      );
    } finally {
      setSavingPaymentMethod(false);
    }
  }

  async function transfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !canManage) return;
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/wallets/transfer", {
        fromTenantId: selected.tenant.id,
        toTenantId,
        walletType: selectedWalletType,
        amountCredits: Number(transferAmount),
        reason: transferReason,
      });
      setNotice("Credits transferred and both ledgers updated.");
      await loadWallets();
      await loadTransactions(selected.tenant.id, selectedWalletType);
    } catch (error) {
      setErr(
        error instanceof ApiClientError ? error.message : "Transfer failed",
      );
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  /**
   * Customer self-recharge. Always targets the *current user's*
   * tenant — the server pins tenantId via JWT, so the selected row
   * in the sidebar is irrelevant for the request itself.
   *
   * Razorpay Checkout.js is loaded on demand the first time a user
   * clicks Recharge so we don't bloat every page load with their
   * script tag.
   */
  async function recharge(rupees: number) {
    setErr(null);
    setNotice(null);
    if (!Number.isFinite(rupees) || rupees < 1) {
      setErr("Pick a valid amount.");
      return;
    }
    setRecharging(true);
    try {
      // Smallest currency unit. INR/USD both use 1/100 — paise + cents.
      const amountSmallest = Math.round(rupees * 100);
      const idempotencyKey = `web_${window.crypto.randomUUID()}`;
      // Stripe operates in USD on the customer-portal side by default;
      // Razorpay is INR-first. Either backend service ignores currency
      // if it's the wrong shape — server-side validation handles that.
      const currency = gateway === "STRIPE" ? "USD" : "INR";
      const result = await api.post<{
        orderId: string;
        status: string;
        replayed: boolean;
        init: {
          gatewayOrderId: string;
          amount: number;
          currency: string;
          stubMode: boolean;
          // Razorpay shape
          keyId?: string | null;
          // Stripe shape
          publishableKey?: string | null;
          clientSecret?: string | null;
        };
      }>("/api/v1/customer/wallets/recharge", {
        amount: amountSmallest,
        currency,
        idempotencyKey,
        gateway,
        walletType: selectedWalletType,
        couponCode: couponQuote?.code,
      });

      if (result.init.stubMode) {
        setNotice(
          `Stub-mode recharge created (order ${result.init.gatewayOrderId}). Configure ${
            gateway === "STRIPE"
              ? "STRIPE_SECRET_KEY + STRIPE_PUBLISHABLE_KEY + STRIPE_WEBHOOK_SECRET"
              : "RAZORPAY_KEY_ID + RAZORPAY_WEBHOOK_SECRET"
          } to enable real payments.`,
        );
        return;
      }

      if (gateway === "STRIPE") {
        await handleStripeCheckout({ rupees, currency, result });
        return;
      }

      // ---- Razorpay path (default) ----
      if (!result.init.keyId) {
        setErr("Razorpay key not returned by server.");
        return;
      }

      // Load Razorpay Checkout.js on demand. Resolves immediately if
      // already loaded.
      await loadRazorpayCheckout();
      const win = window as unknown as {
        Razorpay?: new (opts: Record<string, unknown>) => {
          open(): void;
        };
      };
      if (!win.Razorpay) {
        setErr("Could not load Razorpay Checkout. Refresh and try again.");
        return;
      }
      const checkout = new win.Razorpay({
        key: result.init.keyId,
        order_id: result.init.gatewayOrderId,
        amount: result.init.amount,
        currency: result.init.currency,
        name: "Wallet recharge",
        description: `${rupees} ${result.init.currency} credit via ${RECHARGE_METHODS.find((method) => method.key === paymentMethod)?.label ?? "Razorpay"}`,
        method: {
          upi: paymentMethod === "UPI",
          netbanking: paymentMethod === "NETBANKING",
          card: paymentMethod === "CARD",
          wallet: paymentMethod === "WALLET",
        },
        handler: () => {
          setNotice(
            "Payment captured. Wallet will update once the webhook is processed (usually a few seconds).",
          );
          // The webhook is the source of truth; we just refetch a
          // few seconds later so the balance reflects the credit
          // without forcing a page reload.
          window.setTimeout(() => {
            void loadWallets();
            if (selected)
              void loadTransactions(selected.tenant.id, selectedWalletType);
            void loadInvoices();
            void loadUsage(usageWindow);
          }, 4000);
        },
        modal: {
          ondismiss: () => {
            setNotice("Checkout dismissed. No payment was captured.");
          },
        },
      });
      checkout.open();
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? e.message
          : "Recharge could not be initiated.",
      );
    } finally {
      setRecharging(false);
    }
  }

  async function applyCoupon() {
    setErr(null);
    setNotice(null);
    const code = couponCode.trim();
    if (!code) {
      setErr("Enter a coupon code.");
      return;
    }
    if (!Number.isFinite(rechargeValue) || rechargeValue < 1) {
      setErr("Choose a valid recharge amount before applying a coupon.");
      return;
    }
    setApplyingCoupon(true);
    try {
      const quote = await api.post<CustomerCouponQuote>(
        "/api/v1/customer/wallets/coupon-quote",
        {
          code,
          amount: Math.round(rechargeValue * 100),
          currency: rechargeCurrency,
        },
      );
      setCouponCode(quote.code);
      setCouponQuote(quote);
      setNotice(
        `${quote.code} applied — ${rechargeSymbol}${(
          quote.discountAmount / 100
        ).toLocaleString("en-IN")} saved.`,
      );
    } catch (error) {
      setCouponQuote(null);
      setErr(
        error instanceof ApiClientError
          ? error.message
          : "Coupon could not be applied.",
      );
    } finally {
      setApplyingCoupon(false);
    }
  }

  /**
   * Stripe.js confirmPayment branch. Loads Stripe.js on demand,
   * mounts a minimal redirect-based flow via stripe.confirmPayment.
   * The webhook is the source of truth — we just kick off the
   * client-side confirmation and refresh after.
   */
  async function handleStripeCheckout(args: {
    rupees: number;
    currency: string;
    result: {
      init: {
        gatewayOrderId: string;
        publishableKey?: string | null;
        clientSecret?: string | null;
      };
    };
  }) {
    const { publishableKey, clientSecret } = args.result.init;
    if (!publishableKey || !clientSecret) {
      setErr("Stripe keys not returned by server.");
      return;
    }
    await loadStripeJs();
    const win = window as unknown as {
      Stripe?: (key: string) => {
        confirmPayment: (opts: {
          clientSecret: string;
          confirmParams: { return_url: string };
        }) => Promise<{ error?: { message?: string } }>;
      };
    };
    if (!win.Stripe) {
      setErr("Could not load Stripe.js. Refresh and try again.");
      return;
    }
    const stripe = win.Stripe(publishableKey);
    const ret = await stripe.confirmPayment({
      clientSecret,
      confirmParams: { return_url: window.location.href },
    });
    if (ret.error) {
      setErr(ret.error.message ?? "Stripe checkout failed.");
      return;
    }
    setNotice(
      "Payment submitted. Wallet will update once the webhook is processed (usually a few seconds).",
    );
    window.setTimeout(() => {
      void loadWallets();
      if (selected)
        void loadTransactions(selected.tenant.id, selectedWalletType);
      void loadInvoices();
      void loadUsage(usageWindow);
    }, 4000);
  }

  /**
   * File a manual bank-transfer recharge request. Customer pastes
   * the proof URL + UTR; SuperAdmin reviews + approves to credit the
   * wallet. The request is rate-limited by good sense — there's no
   * server-side rate cap because each request requires admin action
   * anyway.
   */
  async function fileManualRecharge() {
    setErr(null);
    setNotice(null);
    const rupees = Number(manualAmount);
    if (!Number.isFinite(rupees) || rupees < 1) {
      setErr("Pick a valid amount (minimum ₹1).");
      return;
    }
    setFilingManual(true);
    try {
      const body: Record<string, unknown> = {
        amount: Math.round(rupees * 100),
        currency: "INR",
        walletType: selectedWalletType,
      };
      const proof = manualProofUrl.trim();
      if (proof) body.proofUrl = proof;
      const ref = manualReference.trim();
      if (ref) body.reference = ref;
      const note = manualNote.trim();
      if (note) body.customerNote = note;
      await api.post("/api/v1/customer/wallets/recharge-requests", body);
      setNotice(
        "Bank transfer recorded. A SuperAdmin will review your proof and credit the wallet within 24 hours.",
      );
      setManualAmount("");
      setManualProofUrl("");
      setManualReference("");
      setManualNote("");
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? e.message
          : "Could not file the recharge request.",
      );
    } finally {
      setFilingManual(false);
    }
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#5c52d6]">
          {canSelfRecharge ? "Billing" : "Platform finance"}
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-950">
          {canSelfRecharge ? "Payment history & wallet" : "Wallets"}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {canSelfRecharge
            ? "Review Nexa Flow wallet activity and invoices. Meta bills messaging on your directly connected number separately."
            : "Manage partner and customer credits with a complete transaction ledger."}
        </p>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <div
        className={`grid gap-6 ${
          canSelfRecharge ? "grid-cols-1" : "lg:grid-cols-[360px_1fr]"
        }`}
      >
        {!canSelfRecharge && (
          <aside className="space-y-3">
            {rows.map((row) => (
              <button
                key={row.tenant.id}
                type="button"
                onClick={() => {
                  setSelectedTenantId(row.tenant.id);
                  syncSettings(
                    walletFor(row, selectedWalletType) ?? row.wallet,
                  );
                  void loadTransactions(row.tenant.id, selectedWalletType);
                }}
                className={`w-full rounded-lg border p-4 text-left text-sm ${
                  selected?.tenant.id === row.tenant.id
                    ? "border-slate-900 bg-slate-50"
                    : "border-slate-200 bg-white hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {row.tenant.name}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {row.tenant.type}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusClass(row.wallet.status)}`}
                  >
                    {row.wallet.status}
                  </span>
                </div>
                <div className="mt-4 grid gap-2">
                  {CUSTOMER_WALLET_TYPES.map((meta) => {
                    const wallet = walletFor(row, meta.key);
                    return (
                      <div
                        key={meta.key}
                        className="flex items-center justify-between rounded-md bg-white/70 px-2 py-1.5"
                      >
                        <span className="text-xs text-slate-500">
                          {meta.shortLabel}
                        </span>
                        <span className="font-semibold text-slate-900">
                          {formatCredits(wallet?.balanceCredits ?? 0)}
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 text-xs text-slate-500">
                  {row.wallet.billingMode} · limit{" "}
                  {formatCredits(row.wallet.creditLimit)}
                </div>
              </button>
            ))}
            {rows.length === 0 && (
              <div className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
                No wallets found.
              </div>
            )}
          </aside>
        )}

        <main className="space-y-6">
          {selected && (
            <>
              {!canSelfRecharge && <section className="grid gap-4 md:grid-cols-2">
                {CUSTOMER_WALLET_TYPES.map((meta) => {
                  const wallet = walletFor(selected, meta.key);
                  const isActive = selectedWalletType === meta.key;
                  return (
                    <button
                      key={meta.key}
                      type="button"
                      onClick={() => setSelectedWalletType(meta.key)}
                      className={`overflow-hidden rounded-lg border bg-white text-left transition ${
                        isActive
                          ? "border-slate-900 shadow-sm"
                          : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <div
                        className={`h-1.5 bg-gradient-to-r ${meta.accent}`}
                      />
                      <div className="p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-slate-950">
                              {meta.label}
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-slate-500">
                              {meta.description}
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                              isActive
                                ? "bg-slate-900 text-white"
                                : "bg-slate-100 text-slate-600"
                            }`}
                          >
                            {isActive ? "Selected" : "View"}
                          </span>
                        </div>
                        <div className="mt-5 flex items-end justify-between gap-3">
                          <div>
                            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                              Available credits
                            </div>
                            <div className="mt-1 text-3xl font-semibold text-slate-950">
                              {formatCredits(wallet?.balanceCredits ?? 0)}
                            </div>
                          </div>
                          <span
                            className={`rounded-full px-2 py-1 text-xs font-medium ${statusClass(
                              wallet?.status ?? "ACTIVE",
                            )}`}
                          >
                            {wallet?.status ?? "ACTIVE"}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </section>}

              <section className="grid gap-4 md:grid-cols-4">
                <StatCard
                  label="Balance"
                  value={formatCredits(selectedWallet?.balanceCredits ?? 0)}
                />
                <StatCard
                  label="Reserved"
                  value={formatCredits(selectedWallet?.reservedCredits ?? 0)}
                />
                <StatCard
                  label="Credit line"
                  value={formatCredits(selectedWallet?.creditLimit ?? 0)}
                />
                <StatCard
                  label="Low balance"
                  value={formatCredits(
                    selectedWallet?.lowBalanceThreshold ?? 0,
                  )}
                />
              </section>

              {canSelfRecharge && (
                <section className="overflow-hidden rounded-3xl border border-[#e5e2ff] bg-white shadow-soft">
                  <div className="border-b border-slate-100 bg-gradient-to-r from-[#f6f5ff] via-white to-[#effaff] px-5 py-5 sm:px-6">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#5c52d6]">
                          Wallet checkout
                        </p>
                        <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-950">
                          Add funds to {shortWalletLabel(selectedWalletType)}
                        </h2>
                        <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">
                          Pick an amount and payment method. The hosted gateway
                          handles sensitive payment details; NexaFlow credits
                          the wallet only after a verified webhook.
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
                        <ShieldCheck className="h-4 w-4" />
                        Secure checkout
                      </span>
                    </div>
                  </div>

                  <div className="grid gap-6 p-5 sm:p-6 xl:grid-cols-[1.3fr_.7fr]">
                    <div className="space-y-6">
                      <fieldset>
                        <legend className="text-sm font-bold text-slate-900">
                          1. Choose payment method
                        </legend>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          {RECHARGE_METHODS.map((method) => {
                            const Icon = PAYMENT_METHOD_ICONS[method.key];
                            const selectedMethod = paymentMethod === method.key;
                            return (
                              <label
                                key={method.key}
                                className={`relative flex cursor-pointer items-center gap-3 rounded-2xl border p-4 transition ${
                                  selectedMethod
                                    ? "border-[#6d62e4] bg-[#f4f2ff] shadow-[0_0_0_2px_rgba(92,82,214,.1)]"
                                    : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="recharge-payment-method"
                                  value={method.key}
                                  checked={selectedMethod}
                                  onChange={() => {
                                    setPaymentMethod(method.key);
                                    const nextGateway =
                                      gatewayForRechargeMethod(method.key);
                                    setGateway(nextGateway);
                                    setRechargeAmount(
                                      String(
                                        rechargePresetsForGateway(
                                          nextGateway,
                                        )[0],
                                      ),
                                    );
                                  }}
                                  disabled={recharging}
                                  className="sr-only"
                                />
                                <span
                                  className={`inline-flex h-11 w-11 flex-none items-center justify-center rounded-xl ${
                                    selectedMethod
                                      ? "bg-[#5c52d6] text-white"
                                      : "bg-slate-100 text-slate-600"
                                  }`}
                                >
                                  <Icon className="h-5 w-5" />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                                    {method.label}
                                    {method.recommended && (
                                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                                        Recommended
                                      </span>
                                    )}
                                  </span>
                                  <span className="mt-0.5 block text-xs text-slate-500">
                                    {method.description}
                                  </span>
                                </span>
                                <span
                                  aria-hidden="true"
                                  className={`h-4 w-4 rounded-full border-2 ${
                                    selectedMethod
                                      ? "border-[#5c52d6] bg-[#5c52d6] shadow-[inset_0_0_0_3px_white]"
                                      : "border-slate-300 bg-white"
                                  }`}
                                />
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>

                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          2. Enter amount
                        </h3>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {rechargePresets.map((amount) => (
                            <button
                              key={`${gateway}-${amount}`}
                              type="button"
                              onClick={() => setRechargeAmount(String(amount))}
                              className={`rounded-xl px-4 py-2 text-sm font-bold transition ${
                                rechargeValue === amount
                                  ? "bg-[#17171f] text-white shadow-sm"
                                  : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                              }`}
                              disabled={recharging}
                            >
                              {rechargeSymbol}
                              {amount.toLocaleString("en-IN")}
                            </button>
                          ))}
                        </div>
                        <label className="mt-4 block max-w-sm">
                          <span className="text-xs font-semibold text-slate-600">
                            Custom amount ({rechargeCurrency})
                          </span>
                          <div className="mt-1.5 flex h-12 items-center rounded-xl border border-slate-200 bg-white px-3 focus-within:border-[#8077e8] focus-within:ring-2 focus-within:ring-[#ebe9ff]">
                            <span className="mr-2 text-lg font-bold text-slate-500">
                              {rechargeSymbol}
                            </span>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              value={rechargeAmount}
                              onChange={(event) =>
                                setRechargeAmount(event.target.value)
                              }
                              className="min-w-0 flex-1 bg-transparent text-lg font-bold text-slate-950 outline-none"
                              disabled={recharging}
                              aria-label={`Recharge amount in ${rechargeCurrency}`}
                            />
                          </div>
                        </label>
                      </div>

                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          3. Apply partner coupon
                        </h3>
                        <div className="mt-3 flex max-w-md gap-2">
                          <input
                            type="text"
                            value={couponCode}
                            onChange={(event) => {
                              setCouponCode(event.target.value.toUpperCase());
                              setCouponQuote(null);
                            }}
                            placeholder="Enter coupon code"
                            maxLength={32}
                            disabled={recharging || applyingCoupon}
                            className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold uppercase tracking-wide text-slate-950 outline-none focus:border-[#8077e8] focus:ring-2 focus:ring-[#ebe9ff]"
                          />
                          <button
                            type="button"
                            onClick={() => void applyCoupon()}
                            disabled={
                              applyingCoupon || recharging || !couponCode.trim()
                            }
                            className="h-11 rounded-xl border border-[#6d62e4] bg-[#f4f2ff] px-4 text-sm font-bold text-[#5147c2] hover:bg-[#ebe9ff] disabled:opacity-50"
                          >
                            {applyingCoupon ? "Checking…" : "Apply"}
                          </button>
                        </div>
                        {couponQuote && (
                          <p className="mt-2 text-xs font-semibold text-emerald-700">
                            {couponQuote.code} applied · saves {rechargeSymbol}
                            {(couponQuote.discountAmount / 100).toLocaleString(
                              "en-IN",
                            )}
                          </p>
                        )}
                      </div>
                    </div>

                    <aside className="self-start rounded-2xl border border-slate-200 bg-slate-50/80 p-5">
                      <h3 className="text-sm font-bold text-slate-950">
                        Payment summary
                      </h3>
                      <dl className="mt-4 space-y-3 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-slate-500">Wallet credit</dt>
                          <dd className="font-semibold text-slate-900">
                            {rechargeSymbol}
                            {rechargeBreakdown.walletCredit.toLocaleString(
                              "en-IN",
                            )}
                          </dd>
                        </div>
                        {rechargeBreakdown.discount > 0 && (
                          <div className="flex items-center justify-between gap-3">
                            <dt className="text-slate-500">
                              Coupon {couponQuote?.code}
                            </dt>
                            <dd className="font-semibold text-emerald-700">
                              −{rechargeSymbol}
                              {rechargeBreakdown.discount.toLocaleString(
                                "en-IN",
                              )}
                            </dd>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-slate-500">
                            NexaFlow platform fee
                          </dt>
                          <dd className="font-semibold text-emerald-700">
                            {rechargeSymbol}0
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-slate-500">Gateway</dt>
                          <dd className="font-semibold text-slate-900">
                            {gateway === "RAZORPAY" ? "Razorpay" : "Stripe"}
                          </dd>
                        </div>
                        <div className="border-t border-slate-200 pt-3">
                          <div className="flex items-end justify-between gap-3">
                            <dt>
                              <span className="block font-bold text-slate-950">
                                Payable now
                              </span>
                              <span className="mt-0.5 block text-[11px] text-slate-500">
                                Provider charges, if any, appear before
                                confirmation.
                              </span>
                            </dt>
                            <dd className="text-xl font-black text-slate-950">
                              {rechargeSymbol}
                              {rechargeBreakdown.payableNow.toLocaleString(
                                "en-IN",
                              )}
                            </dd>
                          </div>
                        </div>
                      </dl>
                      <button
                        type="button"
                        onClick={() => void recharge(rechargeValue)}
                        disabled={
                          recharging ||
                          !Number.isFinite(rechargeValue) ||
                          rechargeValue < 1
                        }
                        className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#5c52d6] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#4d44c3] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {recharging
                          ? "Opening secure checkout…"
                          : `Pay ${rechargeSymbol}${rechargeBreakdown.payableNow.toLocaleString("en-IN")}`}
                      </button>
                      <p className="mt-3 text-center text-[11px] leading-5 text-slate-500">
                        {gateway === "STRIPE"
                          ? "International card payments are processed in USD."
                          : "India payments are processed in INR. Each ₹1 credits 100 wallet units."}
                      </p>
                    </aside>
                  </div>
                </section>
              )}

              {canSelfRecharge && (
                <section className="rounded-lg border border-sky-200 bg-sky-50/40 p-5">
                  <div className="mb-3">
                    <h2 className="text-sm font-semibold text-sky-900">
                      File a manual bank transfer for{" "}
                      {shortWalletLabel(selectedWalletType)}
                    </h2>
                    <p className="mt-0.5 text-xs text-sky-800">
                      Already paid by NEFT/IMPS/UPI? Paste your proof and the
                      transaction reference — a SuperAdmin will credit your
                      selected wallet after reviewing (typically within 24
                      hours).
                    </p>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="block">
                      <span className="text-[10px] font-medium uppercase tracking-wide text-sky-900">
                        Amount (₹)
                      </span>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={manualAmount}
                        onChange={(e) => setManualAmount(e.target.value)}
                        className="mt-1 w-full rounded-md border border-sky-200 bg-white px-3 py-2 text-sm"
                        disabled={filingManual}
                        placeholder="1000"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-medium uppercase tracking-wide text-sky-900">
                        Reference (UTR / txn id)
                      </span>
                      <input
                        type="text"
                        value={manualReference}
                        onChange={(e) => setManualReference(e.target.value)}
                        className="mt-1 w-full rounded-md border border-sky-200 bg-white px-3 py-2 text-sm"
                        disabled={filingManual}
                        placeholder="UTR1234567890"
                        maxLength={80}
                      />
                    </label>
                    <label className="block md:col-span-2">
                      <span className="text-[10px] font-medium uppercase tracking-wide text-sky-900">
                        Proof URL (link to receipt / screenshot)
                      </span>
                      <input
                        type="url"
                        value={manualProofUrl}
                        onChange={(e) => setManualProofUrl(e.target.value)}
                        className="mt-1 w-full rounded-md border border-sky-200 bg-white px-3 py-2 text-sm"
                        disabled={filingManual}
                        placeholder="https://files.example.com/receipt.pdf"
                        maxLength={1024}
                      />
                    </label>
                    <label className="block md:col-span-2">
                      <span className="text-[10px] font-medium uppercase tracking-wide text-sky-900">
                        Note (optional — bank, payer name, etc.)
                      </span>
                      <textarea
                        value={manualNote}
                        onChange={(e) => setManualNote(e.target.value)}
                        className="mt-1 w-full rounded-md border border-sky-200 bg-white px-3 py-2 text-sm"
                        rows={2}
                        maxLength={1024}
                        disabled={filingManual}
                      />
                    </label>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void fileManualRecharge()}
                      disabled={filingManual || !manualAmount}
                      className="rounded-md bg-sky-700 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-600 disabled:opacity-50"
                    >
                      {filingManual ? "Filing…" : "File request"}
                    </button>
                    <p className="text-xs text-sky-800">
                      You can also check the status of past requests with your
                      account manager.
                    </p>
                  </div>
                </section>
              )}

              {canSelfRecharge && (
                <WalletUsageCard
                  usage={usage}
                  loading={usageLoading}
                  windowDays={usageWindow}
                  walletLabel={walletLabel(selectedWalletType)}
                  onWindowChange={setUsageWindow}
                />
              )}

              {canSelfRecharge && selectedWalletType === "WHATSAPP_USAGE" && (
                <section className="rounded-lg border border-slate-200 bg-white p-5">
                  <h2 className="text-sm font-semibold">Wallet settings</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Set your low-balance alert and (optionally) auto-recharge so
                    you never run out mid-campaign.
                  </p>
                  <form
                    onSubmit={saveCustomerSettings}
                    className="mt-4 grid gap-4 md:grid-cols-2"
                  >
                    <label className="block text-xs text-slate-600">
                      Low-balance alert (credits)
                      <input
                        value={lowBalanceThreshold}
                        onChange={(e) => setLowBalanceThreshold(e.target.value)}
                        type="number"
                        min={0}
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                      />
                    </label>
                    <div className="flex items-end">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={autoRechargeEnabled}
                          onChange={(e) =>
                            setAutoRechargeEnabled(e.target.checked)
                          }
                          className="h-4 w-4"
                        />
                        <span className="text-xs font-medium text-slate-700">
                          Auto-recharge {autoRechargeEnabled ? "on" : "off"}
                        </span>
                      </label>
                    </div>
                    <label className="block text-xs text-slate-600">
                      Top-up amount (credits)
                      <input
                        value={autoRechargeAmount}
                        onChange={(e) => setAutoRechargeAmount(e.target.value)}
                        type="number"
                        min={0}
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        placeholder="e.g. 5000"
                      />
                    </label>
                    <label className="block text-xs text-slate-600">
                      Payment provider
                      <select
                        value={autoRechargeProvider}
                        onChange={(e) =>
                          setAutoRechargeProvider(
                            e.target.value as AutoRechargeProvider,
                          )
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="">— Select —</option>
                        <option value="razorpay">Razorpay</option>
                        <option value="stripe">Stripe</option>
                      </select>
                    </label>
                    <label className="block text-xs text-slate-600">
                      Billing email
                      <input
                        value={billingEmail}
                        onChange={(e) => setBillingEmail(e.target.value)}
                        type="email"
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        placeholder="billing@yourcompany.com"
                      />
                    </label>
                    <label className="block text-xs text-slate-600">
                      Billing contact (phone)
                      <input
                        value={billingContact}
                        onChange={(e) => setBillingContact(e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        placeholder="+919999999999"
                      />
                    </label>
                    <div className="md:col-span-2 rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-xs text-slate-600">
                          {autoRechargeToken ? (
                            <>
                              Saved method:{" "}
                              <span className="font-mono">
                                …{autoRechargeToken.slice(-8)}
                              </span>{" "}
                              ({autoRechargeProvider || "provider unknown"})
                            </>
                          ) : (
                            "No payment method saved yet."
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void startSavePaymentMethod()}
                          disabled={savingPaymentMethod}
                          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                        >
                          {savingPaymentMethod
                            ? "Starting…"
                            : autoRechargeToken
                              ? "Replace payment method"
                              : "Save payment method"}
                        </button>
                      </div>
                      {/* Stripe Payment Element mounts here on demand. */}
                      <div id="autorecharge-stripe-element" className="mt-3" />
                      {stripeSetupIntentId && (
                        <button
                          type="button"
                          onClick={() => void confirmStripePaymentMethod()}
                          disabled={savingPaymentMethod}
                          className="mt-3 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                        >
                          {savingPaymentMethod ? "Confirming…" : "Confirm card"}
                        </button>
                      )}
                    </div>
                    <div className="md:col-span-2">
                      <button
                        type="submit"
                        disabled={savingAutoRecharge}
                        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {savingAutoRecharge
                          ? "Saving…"
                          : "Save wallet settings"}
                      </button>
                    </div>
                  </form>
                </section>
              )}

              {canManage && (
                <section className="grid gap-6 lg:grid-cols-3">
                  <form
                    onSubmit={adjust}
                    className="rounded-lg border border-slate-200 bg-white p-5"
                  >
                    <h2 className="text-sm font-semibold">Manual adjustment</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Applies to {walletLabel(selectedWalletType)}.
                    </p>
                    <select
                      value={direction}
                      onChange={(event) =>
                        setDirection(event.target.value as "CREDIT" | "DEBIT")
                      }
                      className="mt-4 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="CREDIT">Credit</option>
                      <option value="DEBIT">Debit</option>
                    </select>
                    <input
                      value={amountCredits}
                      onChange={(event) => setAmountCredits(event.target.value)}
                      type="number"
                      min={1}
                      className="mt-3 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                    <textarea
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      className="mt-3 h-20 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                    <button className="mt-3 w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white">
                      Record adjustment
                    </button>
                  </form>

                  <form
                    onSubmit={saveSettings}
                    className="rounded-lg border border-slate-200 bg-white p-5"
                  >
                    <h2 className="text-sm font-semibold">Settings</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Applies to {walletLabel(selectedWalletType)}.
                    </p>
                    <select
                      value={status}
                      onChange={(event) =>
                        setStatus(event.target.value as "ACTIVE" | "SUSPENDED")
                      }
                      className="mt-4 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="SUSPENDED">Suspended</option>
                    </select>
                    <select
                      value={billingMode}
                      onChange={(event) =>
                        setBillingMode(
                          event.target.value as "PREPAID" | "POSTPAID",
                        )
                      }
                      className="mt-3 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="PREPAID">Prepaid</option>
                      <option value="POSTPAID">Postpaid</option>
                    </select>
                    <input
                      value={creditLimit}
                      onChange={(event) => setCreditLimit(event.target.value)}
                      type="number"
                      min={0}
                      className="mt-3 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                      placeholder="Credit limit"
                    />
                    <input
                      value={lowBalanceThreshold}
                      onChange={(event) =>
                        setLowBalanceThreshold(event.target.value)
                      }
                      type="number"
                      min={0}
                      className="mt-3 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                      placeholder="Low balance alert"
                    />
                    <button className="mt-3 w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white">
                      Save settings
                    </button>
                  </form>

                  <form
                    onSubmit={saveAutoRecharge}
                    className="rounded-lg border border-slate-200 bg-white p-5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold">Auto-recharge</h2>
                        <p className="mt-1 text-xs text-slate-500">
                          Top up {shortWalletLabel(selectedWalletType)} when the
                          balance drops below the low-balance alert above.
                        </p>
                      </div>
                      <label className="inline-flex shrink-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={autoRechargeEnabled}
                          onChange={(event) =>
                            setAutoRechargeEnabled(event.target.checked)
                          }
                          disabled={!canManage}
                          className="h-4 w-4"
                        />
                        <span className="text-xs font-medium text-slate-700">
                          {autoRechargeEnabled ? "On" : "Off"}
                        </span>
                      </label>
                    </div>

                    <label className="mt-4 block text-xs text-slate-600">
                      Top-up amount (credits)
                      <input
                        value={autoRechargeAmount}
                        onChange={(event) =>
                          setAutoRechargeAmount(event.target.value)
                        }
                        type="number"
                        min={0}
                        disabled={!canManage}
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                        placeholder="e.g. 5000"
                      />
                    </label>

                    <label className="mt-3 block text-xs text-slate-600">
                      Payment provider
                      <select
                        value={autoRechargeProvider}
                        onChange={(event) =>
                          setAutoRechargeProvider(
                            event.target.value as AutoRechargeProvider,
                          )
                        }
                        disabled={!canManage}
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="">— select —</option>
                        <option value="razorpay">Razorpay</option>
                        <option value="stripe">Stripe</option>
                      </select>
                    </label>

                    <label className="mt-3 block text-xs text-slate-600">
                      Saved payment method token
                      <input
                        value={autoRechargeToken}
                        onChange={(event) =>
                          setAutoRechargeToken(event.target.value)
                        }
                        type="text"
                        disabled={!canManage}
                        className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono text-xs"
                        placeholder="e.g. pm_xxx (Stripe) / token_xxx (Razorpay)"
                      />
                    </label>

                    <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                      The token is opaque to NexaFlow — your payment provider
                      generates and validates it. Live charge integrations
                      (T-021b) are stubs today; the scheduler will log a charge
                      attempt and record the result without actually billing
                      until the integration ships.
                    </p>

                    <button
                      disabled={!canManage || savingAutoRecharge}
                      className="mt-3 w-full rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      {savingAutoRecharge ? "Saving..." : "Save auto-recharge"}
                    </button>
                  </form>

                  <form
                    onSubmit={transfer}
                    className="rounded-lg border border-slate-200 bg-white p-5"
                  >
                    <h2 className="text-sm font-semibold">Transfer credits</h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Transfers {walletLabel(selectedWalletType)} credits.
                    </p>
                    <select
                      value={toTenantId}
                      onChange={(event) => setToTenantId(event.target.value)}
                      required
                      className="mt-4 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="">Send to...</option>
                      {rows
                        .filter((row) => row.tenant.id !== selected.tenant.id)
                        .map((row) => (
                          <option key={row.tenant.id} value={row.tenant.id}>
                            {row.tenant.name}
                          </option>
                        ))}
                    </select>
                    <input
                      value={transferAmount}
                      onChange={(event) =>
                        setTransferAmount(event.target.value)
                      }
                      type="number"
                      min={1}
                      className="mt-3 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                    <textarea
                      value={transferReason}
                      onChange={(event) =>
                        setTransferReason(event.target.value)
                      }
                      className="mt-3 h-20 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                    <button className="mt-3 w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white">
                      Transfer
                    </button>
                  </form>
                </section>
              )}

              <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">
                  {walletLabel(selectedWalletType)} ledger
                </div>
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">When</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Amount</th>
                      <th className="px-4 py-3">Balance</th>
                      <th className="px-4 py-3">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {new Date(tx.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium">
                            {tx.type.replace(/_/g, " ")}
                          </div>
                          {tx.counterpartyWallet && (
                            <div className="text-xs text-slate-500">
                              {tx.counterpartyWallet.tenant.name}
                            </div>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 font-semibold ${
                            tx.direction === "CREDIT"
                              ? "text-emerald-700"
                              : "text-red-700"
                          }`}
                        >
                          {tx.direction === "CREDIT" ? "+" : "-"}
                          {formatCredits(tx.amountCredits)}
                        </td>
                        <td className="px-4 py-3">
                          {formatCredits(tx.balanceAfterCredits)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {tx.reason}
                        </td>
                      </tr>
                    ))}
                    {transactions.length === 0 && (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-slate-500"
                        >
                          No transactions yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>

              <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-950">
                      Invoices
                    </h2>
                    <p className="text-xs text-slate-500">
                      Auto-issued for every successful recharge. PDFs are
                      generated on demand when you download.
                    </p>
                  </div>
                </header>
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Number</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Amount</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {invoices.map((inv) => {
                      const major = inv.amountInPaisa / 100;
                      const amountLabel = (() => {
                        try {
                          return new Intl.NumberFormat("en-IN", {
                            style: "currency",
                            currency: inv.currency,
                            maximumFractionDigits: 0,
                          }).format(major);
                        } catch {
                          return `${inv.currency} ${major.toLocaleString("en-IN")}`;
                        }
                      })();
                      return (
                        <tr key={inv.id}>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700">
                            {inv.invoiceNumber}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-500">
                            {new Date(
                              inv.paidAt ?? inv.createdAt,
                            ).toLocaleDateString()}
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-900">
                            {amountLabel}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
                                inv.status === "paid"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : inv.status === "failed"
                                    ? "bg-rose-50 text-rose-700"
                                    : "bg-slate-100 text-slate-700"
                              }`}
                            >
                              {inv.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <button
                              type="button"
                              onClick={() => void downloadInvoicePdf(inv)}
                              disabled={downloadingInvoiceId === inv.id}
                              className="text-sky-700 underline hover:text-sky-900 disabled:cursor-wait disabled:text-slate-400"
                            >
                              {downloadingInvoiceId === inv.id
                                ? "Preparing..."
                                : "Download"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {invoices.length === 0 && (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-8 text-center text-slate-500"
                        >
                          No invoices yet. They'll appear after your first
                          recharge.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>
            </>
          )}
        </main>
      </div>
    </DashboardShell>
  );
}

function WalletUsageCard({
  usage,
  loading,
  windowDays,
  walletLabel,
  onWindowChange,
}: {
  usage: WalletUsageSummary | null;
  loading: boolean;
  windowDays: UsageWindowDays;
  walletLabel: string;
  onWindowChange: (days: UsageWindowDays) => void;
}) {
  const days = usage?.days ?? [];
  const maxTotal = Math.max(1, ...days.map((day) => day.total));
  const totalDebited = usage?.totalDebited ?? 0;
  const labelEvery = windowDays > 45 ? 14 : windowDays > 14 ? 7 : 1;

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-950">
            {walletLabel} usage
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Daily debit breakdown across messaging, AI, workflow, and other
            wallet spend.
          </p>
        </div>
        <div className="flex rounded-full bg-slate-100 p-1">
          {USAGE_WINDOWS.map((daysOption) => (
            <button
              key={daysOption}
              type="button"
              onClick={() => onWindowChange(daysOption)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                windowDays === daysOption
                  ? "bg-white text-slate-950 shadow-sm"
                  : "text-slate-500 hover:text-slate-900"
              }`}
            >
              {daysOption}d
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[220px_1fr]">
        <div className="rounded-lg bg-slate-50 p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Debited in window
          </div>
          <div className="mt-2 text-3xl font-semibold text-slate-950">
            {loading ? "..." : formatCredits(totalDebited)}
          </div>
          <div className="mt-3 grid gap-2">
            {USAGE_CATEGORIES.map((cat) => {
              const value = usage?.byCategory[cat.key] ?? 0;
              const percent =
                totalDebited > 0 ? Math.round((value / totalDebited) * 100) : 0;
              return (
                <div
                  key={cat.key}
                  className="flex items-center justify-between gap-3 text-xs"
                >
                  <span
                    className={`rounded-full px-2 py-0.5 font-medium ${cat.badgeClass}`}
                  >
                    {cat.label}
                  </span>
                  <span className="font-semibold text-slate-700">
                    {formatCredits(value)} · {percent}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="min-w-0 rounded-lg border border-slate-100 p-4">
          {loading && !usage ? (
            <div className="flex h-36 items-center justify-center text-sm text-slate-500">
              Loading usage...
            </div>
          ) : days.length === 0 ? (
            <div className="flex h-36 items-center justify-center rounded-md border border-dashed border-slate-200 text-sm text-slate-500">
              No usage yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <div className="flex min-w-[520px] items-end gap-1.5 pb-1">
                {days.map((day, index) => {
                  const height = day.total
                    ? Math.max(8, Math.round((day.total / maxTotal) * 100))
                    : 2;
                  const showLabel =
                    index === 0 ||
                    index === days.length - 1 ||
                    index % labelEvery === 0;

                  return (
                    <div
                      key={day.day}
                      className="flex min-w-0 flex-1 flex-col items-center gap-2"
                      title={`${formatDayLabel(day.day)}: ${formatCredits(
                        day.total,
                      )} credits`}
                    >
                      <div className="flex h-36 w-full max-w-5 items-end rounded-full bg-slate-100">
                        <div
                          className="flex w-full flex-col-reverse overflow-hidden rounded-full"
                          style={{ height: `${height}%` }}
                        >
                          {USAGE_CATEGORIES.map((cat) => {
                            const value = day[cat.key];
                            if (!value || !day.total) return null;
                            return (
                              <span
                                key={cat.key}
                                className={cat.barClass}
                                style={{
                                  height: `${(value / day.total) * 100}%`,
                                }}
                              />
                            );
                          })}
                        </div>
                      </div>
                      <span
                        className={`h-4 whitespace-nowrap text-[10px] text-slate-400 ${
                          showLabel ? "" : "opacity-0"
                        }`}
                      >
                        {formatDayLabel(day.day)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="mt-2 text-2xl font-semibold">{value}</div>
    </div>
  );
}
