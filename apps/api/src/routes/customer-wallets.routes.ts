// ============================================================================
// Customer self-recharge wallet routes (Claude FINAL §4-§5, slice 2)
//
// The PRD distinguishes this surface from the SuperAdmin manual
// wallet routes shipped earlier (/api/v1/wallets) — customers hit
// /api/v1/customer/wallets/* with their own tenant scope; admins use
// the management routes to credit/debit on the customer's behalf.
//
// The /recharge endpoint creates a PaymentOrder + Razorpay order and
// returns the Checkout.js init payload. Idempotency is mandatory:
// the client supplies a key that pins the row, so a network retry
// re-uses the same order instead of double-charging.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import {
  ApiError,
  ErrorCodes,
  Permissions,
  UserRole,
  WalletType,
} from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  initiateRazorpayRecharge,
  initiateStripeRecharge,
} from "../services/paymentOrder.service";
import { quoteCustomerCoupon } from "../services/partnerCoupon.service";
import {
  createRechargeRequest,
  listRechargeRequests,
} from "../services/rechargeRequest.service";
import {
  listInvoicesForTenant,
  loadInvoicePdfBytes,
} from "../services/invoice.service";
import { getWalletUsage } from "../services/walletUsage.service";
import {
  sanitizeCustomerWalletSettings,
  type CustomerWalletSettingsPatch,
} from "../services/customerWalletSettings.service";
import { aiCreditPrices, isWalletBillingEnabled } from "../services/billing.service";
import { aiCreditsEnabled, ensureMonthlyAiCredits } from "../services/aiCredits.service";
import { updateWalletSettings, ensureWallet } from "../services/wallet.service";
import { customerWalletView, hasVerifiedWalletPaymentMethod, walletPaymentMethodBinding } from "../services/walletPaymentMethod.service";
import { prisma } from "@nexaflow/db";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  createRazorpayCustomer,
  createRazorpayOrder,
  getRazorpayOrder,
  getRazorpayPayment,
  isRazorpayConfigured,
} from "../lib/razorpay";
import {
  createStripeCustomer,
  createStripeSetupIntent,
  getStripeSetupIntent,
  isStripeConfigured,
} from "../lib/stripe";

const router = Router();
router.use(requireAuth, requireTenantScope);

/**
 * Money goes only into a wallet that something can spend. Customers pay Meta
 * for messages directly, so with message billing off a WhatsApp top-up would
 * sit unused; AI credits can be bought once Super Admin turns them on.
 */
async function requireAvailableRechargeWallet(role: RequestWithAuth["userRole"], walletType: WalletType): Promise<void> {
  if (role !== UserRole.BUSINESS_ADMIN) return;
  if (walletType === WalletType.AI_CREDIT && !(await aiCreditsEnabled())) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "AI credits are not on sale yet. AI use is not charged to this wallet.");
  }
  if (walletType === WalletType.WHATSAPP_USAGE && !isWalletBillingEnabled()) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Meta bills your WhatsApp messages directly, so this wallet does not need money.");
  }
}

const ledgerQuerySchema = z.object({
  walletType: z.nativeEnum(WalletType).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

const usageQuerySchema = z.object({
  walletType: z.nativeEnum(WalletType).optional(),
  sinceDays: z.coerce.number().int().min(1).max(90).optional(),
});

const rechargeSchema = z.object({
  amount: z.number().int().positive(),
  currency: z
    .string()
    .trim()
    .min(3)
    .max(3)
    .regex(/^[A-Z]{3}$/i, "Currency must be a 3-letter ISO code")
    .optional(),
  idempotencyKey: z.string().min(8).max(80),
  gateway: z.enum(["RAZORPAY", "STRIPE"]).default("RAZORPAY"),
  walletType: z.nativeEnum(WalletType).default(WalletType.WHATSAPP_USAGE),
  couponCode: z.string().trim().min(3).max(32).optional(),
});

const couponQuoteSchema = z.object({
  code: z.string().trim().min(3).max(32),
  amount: z.number().int().positive(),
  currency: z
    .string()
    .trim()
    .length(3)
    .regex(/^[A-Z]{3}$/i, "Currency must be a 3-letter ISO code"),
});

router.post(
  "/coupon-quote",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = couponQuoteSchema.parse(req.body);
      const quote = await quoteCustomerCoupon({
        customerTenantId: req.tenantId!,
        code: body.code,
        amountInMinor: body.amount,
        currency: body.currency,
      });
      res.json({ success: true, data: quote });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const tenantId = req.tenantId!;
      const aiCredits = await aiCreditsEnabled();
      if (aiCredits) await ensureMonthlyAiCredits(tenantId);
      const [usageWallet, aiWallet, tenant, prices] = await Promise.all([
        ensureWallet(tenantId, WalletType.WHATSAPP_USAGE),
        req.userRole === UserRole.BUSINESS_ADMIN && !aiCredits
          ? prisma.wallet.findUnique({ where: { tenantId_type: { tenantId, type: WalletType.AI_CREDIT } } })
          : ensureWallet(tenantId, WalletType.AI_CREDIT),
        prisma.tenant.findUnique({ where: { id: tenantId }, select: { aiCreditsPerMonth: true } }),
        aiCredits ? aiCreditPrices() : [],
      ]);
      const messageBilling = isWalletBillingEnabled();
      // The balance shown first is the one that pays for something.
      const primaryWallet = aiCredits && !messageBilling && aiWallet ? aiWallet : usageWallet;
      res.json({
        success: true,
        data: {
          wallets: [usageWallet, ...(aiWallet ? [aiWallet] : [])].map(customerWalletView),
          primaryWallet: customerWalletView(primaryWallet),
          aiWallet: aiWallet ? customerWalletView(aiWallet) : null,
          aiCreditsEnabled: aiCredits,
          messageBillingEnabled: messageBilling,
          monthlyAiCredits: aiCredits ? tenant?.aiCreditsPerMonth ?? 0 : 0,
          aiPrices: prices,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/recharge",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = rechargeSchema.parse(req.body);
      await requireAvailableRechargeWallet(req.userRole, body.walletType);

      const result =
        body.gateway === "STRIPE"
          ? await initiateStripeRecharge({
              tenantId: req.tenantId!,
              amount: body.amount,
              walletType: body.walletType,
              // Stripe defaults to USD when the body doesn't carry one
              // — keeps the non-INR market working without forcing
              // every UI to send a currency.
              currency: body.currency,
              idempotencyKey: body.idempotencyKey,
              createdByUserId: req.userId,
              couponCode: body.couponCode,
            })
          : await initiateRazorpayRecharge({
              tenantId: req.tenantId!,
              amount: body.amount,
              walletType: body.walletType,
              currency: body.currency,
              idempotencyKey: body.idempotencyKey,
              createdByUserId: req.userId,
              couponCode: body.couponCode,
            });

      // Only audit fresh orders — replays would spam the audit log.
      if (!result.replayed) {
        await logAudit({
          tenantId: req.tenantId!,
          userId: req.userId!,
          action: "CREATE",
          resource: "payment_order",
          resourceId: result.paymentOrder.id,
          newValues: {
            gateway: result.paymentOrder.gateway,
            amount: result.paymentOrder.amount,
            walletCreditAmount:
              result.paymentOrder.walletCreditAmount ??
              result.paymentOrder.amount,
            discountAmount: result.paymentOrder.discountAmount,
            couponCode: result.paymentOrder.couponCode,
            currency: result.paymentOrder.currency,
            gatewayOrderId: result.paymentOrder.gatewayOrderId,
          },
          ...extractRequestMeta(req),
        });
      }

      res.status(result.replayed ? 200 : 201).json({
        success: true,
        data: {
          orderId: result.paymentOrder.id,
          status: result.paymentOrder.status,
          replayed: result.replayed,
          checkout: {
            walletCreditAmount:
              result.paymentOrder.walletCreditAmount ??
              result.paymentOrder.amount,
            discountAmount: result.paymentOrder.discountAmount,
            payableAmount: result.paymentOrder.amount,
            couponCode: result.paymentOrder.couponCode,
            currency: result.paymentOrder.currency,
          },
          init: result.init,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ----------------------------------------------------------------------------
// Saved payment method for auto-recharge (T-021 follow-up).
//
// Two-step, server-verified flow — the client never supplies raw
// pm_*/token_* ids:
//   1. POST /payment-method/setup   → gateway customer + client init
//      (Stripe: SetupIntent client_secret; Razorpay: ₹1 auth order for
//      a `recurring: 1` checkout that mints a token)
//   2. POST /payment-method/confirm → server fetches the completed
//      SetupIntent / payment from the gateway, extracts the saved
//      method, and persists it on the wallet.
// ----------------------------------------------------------------------------

// Razorpay card mandates require a small auth charge; ₹1 is the
// conventional minimum. The charge is real but nominal.
const RAZORPAY_AUTH_AMOUNT_PAISE = 100;

const pmSetupSchema = z.object({
  provider: z.enum(["razorpay", "stripe"]),
  // Razorpay customers need email + contact; Stripe takes email only.
  email: z.string().trim().email().max(320).optional(),
  contact: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{7,15}$/, "Contact must be a phone number")
    .optional(),
});

router.post(
  "/payment-method/setup",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = pmSetupSchema.parse(req.body);
      const wallet = await ensureWallet(req.tenantId!);
      const tenant = await prisma.tenant.findUniqueOrThrow({
        where: { id: req.tenantId! },
        select: { name: true },
      });
      const user = await prisma.user.findUnique({
        where: { id: req.userId! },
        select: { email: true, name: true },
      });
      const email = body.email ?? user?.email;
      if (!email) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "A billing email is required to save a payment method.",
        );
      }

      if (body.provider === "stripe") {
        if (!isStripeConfigured()) {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            "Stripe is not configured on this platform.",
          );
        }
        // Reuse the wallet's existing Stripe customer when present so
        // repeated setups don't litter the Stripe account.
        const customerId =
          hasVerifiedWalletPaymentMethod(wallet) && wallet.autoRechargeCustomerId?.startsWith("cus_") === true
            ? wallet.autoRechargeCustomerId
            : (
                await createStripeCustomer({
                  email,
                  name: tenant.name,
                  metadata: { tenantId: req.tenantId! },
                })
              ).id;
        const intent = await createStripeSetupIntent({
          customerId,
          metadata: { tenantId: req.tenantId!, walletId: wallet.id, customerId, purpose: "payment_method_auth" },
        });
        res.json({
          success: true,
          data: {
            provider: "stripe",
            customerId,
            setupIntentId: intent.id,
            clientSecret: intent.client_secret,
            publishableKey: process.env.STRIPE_PUBLISHABLE_KEY ?? null,
            billingEmail: email,
          },
        });
        return;
      }

      // Razorpay
      if (!isRazorpayConfigured()) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Razorpay is not configured on this platform.",
        );
      }
      if (!body.contact) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "A contact number is required to save a Razorpay payment method.",
        );
      }
      const customer =
        hasVerifiedWalletPaymentMethod(wallet) && wallet.autoRechargeCustomerId?.startsWith("cust_") === true
          ? { id: wallet.autoRechargeCustomerId }
          : await createRazorpayCustomer({
              name: user?.name ?? tenant.name,
              email,
              contact: body.contact,
              notes: { tenantId: req.tenantId! },
            });
      const order = await createRazorpayOrder({
        amount: RAZORPAY_AUTH_AMOUNT_PAISE,
        currency: "INR",
        receipt: `pmauth_${wallet.id.slice(-12)}_${Date.now()}`,
        notes: {
          tenantId: req.tenantId!,
          walletId: wallet.id,
          customerId: customer.id,
          purpose: "payment_method_auth",
        },
      });
      res.json({
        success: true,
        data: {
          provider: "razorpay",
          customerId: customer.id,
          orderId: order.id,
          amount: RAZORPAY_AUTH_AMOUNT_PAISE,
          currency: "INR",
          keyId: process.env.RAZORPAY_KEY_ID ?? null,
          billingEmail: email,
          billingContact: body.contact,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const pmConfirmSchema = z.discriminatedUnion("provider", [
  z.object({
    provider: z.literal("stripe"),
    setupIntentId: z.string().trim().min(1).max(255),
  }),
  z.object({
    provider: z.literal("razorpay"),
    paymentId: z.string().trim().min(1).max(255),
    billingEmail: z.string().trim().email().max(320),
    billingContact: z
      .string()
      .trim()
      .regex(/^\+?[0-9]{7,15}$/, "Contact must be a phone number"),
  }),
]);

router.post(
  "/payment-method/confirm",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = pmConfirmSchema.parse(req.body);
      const wallet = await ensureWallet(req.tenantId!);

      let method: { provider: "stripe" | "razorpay"; customerId: string; token: string };
      let billing: CustomerWalletSettingsPatch = {};
      if (body.provider === "stripe") {
        const intent = await getStripeSetupIntent(body.setupIntentId);
        if (intent.status !== "succeeded" || !intent.payment_method || !intent.customer) {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            `Payment method setup not completed (status: ${intent.status}).`,
          );
        }
        if (
          intent.id !== body.setupIntentId || intent.metadata?.purpose !== "payment_method_auth" ||
          intent.metadata.tenantId !== req.tenantId || intent.metadata.walletId !== wallet.id ||
          intent.metadata.customerId !== intent.customer
        ) {
          throw new ApiError(
            ErrorCodes.FORBIDDEN,
            403,
            "Setup intent belongs to a different wallet or setup.",
          );
        }
        method = { provider: "stripe", customerId: intent.customer, token: intent.payment_method };
      } else {
        const payment = await getRazorpayPayment(body.paymentId);
        if (payment.status !== "captured" && payment.status !== "authorized") {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            `Auth payment not completed (status: ${payment.status}).`,
          );
        }
        if (!payment.token_id || !payment.customer_id) {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            "Razorpay did not mint a reusable token for this payment — retry the setup with a supported card.",
          );
        }
        if (payment.id !== body.paymentId || !payment.order_id || payment.currency !== "INR" || payment.amount !== RAZORPAY_AUTH_AMOUNT_PAISE) {
          throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Payment does not match a wallet setup order.");
        }
        const order = await getRazorpayOrder(payment.order_id);
        if (order.id !== payment.order_id || order.currency !== payment.currency || order.amount !== payment.amount ||
          order.notes?.purpose !== "payment_method_auth" || order.notes.tenantId !== req.tenantId ||
          order.notes.walletId !== wallet.id || order.notes.customerId !== payment.customer_id) {
          throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Payment belongs to a different wallet or setup.");
        }
        method = { provider: "razorpay", customerId: payment.customer_id, token: payment.token_id };
        billing = {
          autoRechargeBillingEmail: body.billingEmail,
          autoRechargeBillingContact: body.billingContact,
        };
      }

      const savedMethod = {
        autoRechargePaymentProvider: method.provider,
        autoRechargeCustomerId: method.customerId,
        autoRechargePaymentMethodToken: method.token,
      };
      const updated = await updateWalletSettings({
        tenantId: req.tenantId!,
        ...savedMethod,
        ...billing,
        ...(hasVerifiedWalletPaymentMethod(wallet) ? {} : { autoRechargeEnabled: false }),
        autoRechargePaymentMethodBinding: walletPaymentMethodBinding({ ...wallet, ...savedMethod }),
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "wallet_payment_method",
        resourceId: updated.id,
        newValues: {
          provider: method.provider,
        },
        ...extractRequestMeta(req),
      });

      res.json({
        success: true,
        data: {
          provider: method.provider,
          customerId: method.customerId,
          paymentMethodVerified: true,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---- Manual bank transfer recharge requests (Claude FINAL §4) -------------

const rechargeRequestCreateSchema = z.object({
  amount: z.number().int().positive(),
  currency: z
    .string()
    .trim()
    .min(3)
    .max(3)
    .regex(/^[A-Z]{3}$/i)
    .optional(),
  proofUrl: z.string().trim().max(1024).optional().nullable(),
  reference: z.string().trim().max(80).optional().nullable(),
  customerNote: z.string().trim().max(1024).optional().nullable(),
  walletType: z.nativeEnum(WalletType).default(WalletType.WHATSAPP_USAGE),
});

router.post(
  "/recharge-requests",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = rechargeRequestCreateSchema.parse(req.body);
      await requireAvailableRechargeWallet(req.userRole, body.walletType);
      const created = await createRechargeRequest({
        tenantId: req.tenantId!,
        amount: body.amount,
        walletType: body.walletType,
        currency: body.currency,
        proofUrl: body.proofUrl ?? null,
        reference: body.reference ?? null,
        customerNote: body.customerNote ?? null,
        createdByUserId: req.userId,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "recharge_request",
        resourceId: created.id,
        newValues: {
          amount: created.amount,
          currency: created.currency,
          reference: created.reference,
          proofUrl: created.proofUrl,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/recharge-requests",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      // Customer only sees their own tenant's requests — pass tenantId
      // explicitly so an admin imitating this surface stays scoped too.
      const items = await listRechargeRequests({ tenantId: req.tenantId });
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/invoices",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const items = await listInvoicesForTenant({
        tenantId: req.tenantId!,
      });
      res.set("Cache-Control", "private, no-store").json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/usage",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const q = usageQuerySchema.parse(req.query);
      const summary = await getWalletUsage({
        tenantId: req.tenantId!,
        walletType: q.walletType,
        sinceDays: q.sinceDays,
      });
      res.json({ success: true, data: summary });
    } catch (err) {
      next(err);
    }
  },
);

router.get(
  "/ledger",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const q = ledgerQuerySchema.parse(req.query);
      const where = {
        tenantId: req.tenantId!,
        ...(q.walletType ? { wallet: { type: q.walletType } } : {}),
      };
      const [total, items] = await prisma.$transaction([
        prisma.walletTransaction.count({ where }),
        prisma.walletTransaction.findMany({
          where,
          skip: (q.page - 1) * q.limit,
          take: q.limit,
          orderBy: { createdAt: "desc" },
          include: {
            actorUser: { select: { id: true, name: true, email: true } },
            counterpartyWallet: {
              select: {
                id: true,
                tenant: { select: { id: true, name: true, type: true } },
              },
            },
            wallet: { select: { id: true, type: true } },
          },
        }),
      ]);

      res.json({
        success: true,
        data: {
          items,
          pagination: {
            page: q.page,
            limit: q.limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / q.limit)),
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * PUT /api/v1/customer/wallets/settings
 *
 * Customer self-serve for low-balance threshold + auto-recharge
 * config (PRD §4 / §5 POST /customer/wallets/auto-recharge). Tenant
 * scope comes from the JWT (req.tenantId) — no tenantId in the path —
 * so a customer can only touch their own wallet. The sanitizer
 * whitelists the editable fields; status / billingMode / creditLimit
 * stay admin-only.
 */
router.put(
  "/settings", auditAfter("UPDATE", "WalletSettings"),
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const patch: CustomerWalletSettingsPatch = sanitizeCustomerWalletSettings(
        req.body ?? {},
      );

      // Merged-state guard: enabling auto-recharge requires a complete,
      // chargeable config. We check the effective state (incoming patch
      // overlaid on the current wallet) so a caller can't enable it in
      // one request and leave amount/provider/token unset from a prior
      // state.
      const current = await ensureWallet(req.tenantId!);
      const willBeEnabled =
        patch.autoRechargeEnabled ?? current.autoRechargeEnabled;
      if (willBeEnabled) {
        const amount =
          patch.autoRechargeAmountCredits ?? current.autoRechargeAmountCredits;
        if (!amount || amount <= 0 || !hasVerifiedWalletPaymentMethod(current)) {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            "Enabling auto-recharge requires an amount and a verified payment method.",
          );
        }
        // Razorpay's create/recurring endpoint refuses charges without
        // the customer's email + contact, so demand them up front.
        if (current.autoRechargePaymentProvider === "razorpay") {
          const email =
            patch.autoRechargeBillingEmail !== undefined
              ? patch.autoRechargeBillingEmail
              : current.autoRechargeBillingEmail;
          const contact =
            patch.autoRechargeBillingContact !== undefined
              ? patch.autoRechargeBillingContact
              : current.autoRechargeBillingContact;
          if (!email || !contact) {
            throw new ApiError(
              ErrorCodes.BAD_REQUEST,
              400,
              "Razorpay auto-recharge requires billing email and contact number.",
            );
          }
        }
      }

      const wallet = await updateWalletSettings({
        tenantId: req.tenantId!,
        ...patch,
      });
      res.json({ success: true, data: customerWalletView(wallet) });
    } catch (err) {
      next(err);
    }
  },
);

/**
 * GET /api/v1/customer/wallets/invoices/:id/pdf
 *
 * Streams the invoice PDF as application/pdf. Tenant scope is
 * enforced server-side: the prisma lookup filters by tenantId so a
 * customer can never download another tenant's invoice even by
 * guessing the id.
 *
 * The route regenerates the PDF on demand if the file isn't on disk
 * (e.g. fresh container, ephemeral storage). Production should mount
 * a volume at INVOICE_STORAGE_DIR or front the renderer with an R2
 * adapter.
 */
router.get(
  "/invoices/:id/pdf",
  requirePermission(Permissions.WALLET_VIEW),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const invoice = await prisma.invoice.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId! },
      });
      if (!invoice) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Invoice not found.");
      }
      const bytes = await loadInvoicePdfBytes(invoice);
      res.set("Cache-Control", "private, no-store").attachment(`${invoice.invoiceNumber}.pdf`).send(bytes);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
