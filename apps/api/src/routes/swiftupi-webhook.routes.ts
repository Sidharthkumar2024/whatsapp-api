import { Router, type Request } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { handlePaidPartnerWalletTopUp } from "../services/partnerWalletTopUp.service";
import { verifySwiftMerchantWebhook } from "../services/partnerMerchantClient";
import { loadPlatformSwiftUpiCredentials } from "../services/platformSwiftUpiSettings.service";

const checkoutReference = z.string().regex(/^c[a-z0-9]{24}$/);
const providerOrderId = z.string().regex(/^[\w-]{1,64}$/);
const eventSchema = z.object({
  event: z.string().min(1).max(80),
  mode: z.enum(["test", "live"]),
  data: z.object({ client_order_id: z.string().max(64).nullish(), order_id: providerOrderId.optional() }).nullish(),
});

function rejected() {
  return new ApiError(ErrorCodes.FORBIDDEN, 403, "SwiftUPI payment signature is invalid.");
}

const router = Router();
router.post("/", async (req, res, next) => {
  try {
    const raw = (req as Request & { rawBody?: Buffer }).rawBody;
    const timestamp = req.get("X-Gateway-Timestamp") ?? "";
    const signature = req.get("X-Gateway-Signature") ?? "";
    if (!raw?.length || raw.length > 64_000 || !/^\d{10}$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 || !/^[a-f0-9]{64}$/i.test(signature)) throw rejected();

    const event = eventSchema.safeParse(req.body);
    if (!event.success) throw rejected();
    const { event: type, mode, data } = event.data;
    // SwiftUPI sends this diagnostic in test mode even for a live merchant.
    const dashboardTest = type === "webhook.test" && mode === "test";
    const reference = checkoutReference.safeParse(data?.client_order_id);
    const walletOrder = !dashboardTest && reference.success ? await prisma.paymentOrder.findFirst({
      where: { id: reference.data, gateway: "SWIFTUPI", walletType: "PARTNER_CREDIT" },
      select: { id: true, swiftUpiCredentialId: true },
    }) : null;
    const expectedCredentialId = walletOrder?.swiftUpiCredentialId;
    const credential = await loadPlatformSwiftUpiCredentials(expectedCredentialId
      ? { credentialId: expectedCredentialId } : { forExistingOrder: true });
    if (!credential || (!dashboardTest && credential.value.mode !== mode) ||
      !verifySwiftMerchantWebhook(raw, credential.value.webhookSecret, timestamp, signature)) throw rejected();

    if (type === "payment.success" && walletOrder?.swiftUpiCredentialId && data?.order_id) {
      await handlePaidPartnerWalletTopUp(walletOrder.id, data.order_id, walletOrder.swiftUpiCredentialId);
    }
    res.set("Cache-Control", "no-store").json({ success: true });
  } catch (error) { next(error); }
});

export default router;
