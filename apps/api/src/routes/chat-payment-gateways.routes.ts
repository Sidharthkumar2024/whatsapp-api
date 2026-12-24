// The business's own payment gateways for links in chat (ADR-136).
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { requireFeature } from "../services/features.service";
import { CHAT_GATEWAYS, chooseChatGateway, connectChatGateway, disconnectChatGateway, listChatGateways } from "../services/chatPaymentGateways.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("integrations"), requirePermission(Permissions.INTEGRATION_MANAGE));

const key = z.string().trim().min(4).max(300).regex(/^[\x21-\x7e]+$/, "Remove spaces from the key.");
const connectSchema = z.discriminatedUnion("gateway", [
  z.object({ gateway: z.literal("CASHFREE"), live: z.boolean(), keyId: key, secret: key }).strict(),
  z.object({ gateway: z.literal("PHONEPE"), live: z.boolean(), keyId: key, secret: key, clientVersion: z.string().trim().regex(/^\d{1,4}$/) }).strict(),
  z.object({ gateway: z.literal("PAYU"), live: z.boolean(), keyId: key, secret: key, merchantId: z.string().trim().regex(/^\w{1,40}$/) }).strict(),
  z.object({ gateway: z.literal("STRIPE"), secret: key.refine((value) => /^(sk|rk)_(test|live)_/.test(value), "Use a Stripe secret key (sk_live_… or sk_test_…).") }).strict(),
]);
const gatewayParam = z.enum(CHAT_GATEWAYS);

const audit = (req: RequestWithAuth, action: "CREATE" | "UPDATE" | "DELETE", gateway: string) => logAudit({
  tenantId: req.tenantId!, userId: req.userId!, action, resource: "ChatPaymentGateway", newValues: { gateway }, ...extractRequestMeta(req),
});

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listChatGateways(req.tenantId!) });
  } catch (err) { next(err); }
});

router.post("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = connectSchema.parse(req.body);
    await connectChatGateway(req.tenantId!, req.userId!, body.gateway === "STRIPE"
      ? { ...body, keyId: "", live: /^(sk|rk)_live_/.test(body.secret) } : body);
    await audit(req, "CREATE", body.gateway);
    res.status(201).json({ success: true, data: await listChatGateways(req.tenantId!) });
  } catch (err) { next(err); }
});

router.post("/:gateway/use", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const gateway = gatewayParam.parse(req.params.gateway);
    await chooseChatGateway(req.tenantId!, gateway);
    await audit(req, "UPDATE", gateway);
    res.json({ success: true, data: await listChatGateways(req.tenantId!) });
  } catch (err) { next(err); }
});

router.delete("/:gateway", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const gateway = gatewayParam.parse(req.params.gateway);
    await disconnectChatGateway(req.tenantId!, gateway);
    await audit(req, "DELETE", gateway);
    res.json({ success: true, data: await listChatGateways(req.tenantId!) });
  } catch (err) { next(err); }
});

export default router;
