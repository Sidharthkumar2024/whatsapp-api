import { requireFeature } from "../services/features.service";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { IntegrationProvider, IntegrationStatus } from "@nexaflow/db";
import { ApiError, COMMERCE_STARTER_PROVIDERS, ErrorCodes, Permissions, UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission, requireRole } from "../middleware/rbac";
import { getShopifyWebhookReadiness, setupShopifyWebhooks } from "../services/shopifyWebhookSetup.service";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { commerceStarterPermissions, importCommerceStarters, selectCommerceStarters } from "../services/commerceStarterImport.service";
import { bindShiprocketShipment, listShiprocketShipments, removeShiprocketShipment, shipmentBindingSchema, shiprocketConversationOptions } from "../services/shiprocketShipment.service";
import {
  connectIntegration,
  disconnectIntegration,
  getConnectorCatalog,
  getIntegration,
  listIntegrations,
  updateIntegration,
} from "../services/integrations.service";
import {
  listIntegrationSyncRuns,
  runIntegrationSync,
} from "../services/integrationSync.service";
import {
  OAUTH_CONNECTOR_PROVIDERS,
  INTEGRATION_OAUTH_COOKIE_TTL_MS,
  completeGoogleConnectorOAuth,
  completeHubspotOAuth,
  completeCalendlyOAuth,
  completePipedriveOAuth,
  completeSlackOAuth,
  completeSalesforceOAuth,
  completeShopifyOAuth,
  completeZohoOAuth,
  connectorOAuthReadiness,
  integrationOAuthRedirect,
  startIntegrationOAuth,
  verifyShopifyOAuthHmac,
} from "../services/integrationOAuth.service";

// Integrations Hub routes (Complete Planning PDF §2.22). Tenant-scoped
// connector catalog + connection management, gated by INTEGRATION_MANAGE.
// Credentials are referenced by secretId in the Secret Vault; this layer
// never stores or returns raw secrets.

const router = Router();

const oauthNonce = /^[A-Za-z0-9_-]{43}$/;
const oauthCookieName = (state: string, secure: boolean) =>
  `${secure ? "__Host-" : ""}nx_integration_oauth_${state}`;

function readOAuthBrowserCookie(req: RequestWithAuth, state: string): { name: string; value: string } | null {
  if (!oauthNonce.test(state)) return null;
  const names = [oauthCookieName(state, true), oauthCookieName(state, false)];
  const matches = (req.headers.cookie ?? "").split(";").map((part) => part.trim().split("="))
    .filter(([name]) => names.includes(name));
  if (matches.length !== 1 || !oauthNonce.test(matches[0][1] ?? "")) return null;
  const [name, value] = matches[0];
  return { name, value };
}

async function oauthCallback(
  provider: "google" | "hubspot" | "zoho" | "shopify" | "pipedrive" | "salesforce" | "calendly" | "slack",
  req: RequestWithAuth,
  res: Response,
) {
  try {
    const browserBound = provider !== "hubspot" && provider !== "zoho";
    if (browserBound) res.set("Cache-Control", "no-store").set("Referrer-Policy", "no-referrer");
    if (req.query.error) {
      return res.redirect(await integrationOAuthRedirect("error"));
    }
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!code || !state) return res.redirect(await integrationOAuthRedirect("error"));
    const browserCookie = browserBound ? readOAuthBrowserCookie(req, state) : null;
    if ((browserBound && !browserCookie) || (provider === "shopify" && !verifyShopifyOAuthHmac(req.query))) {
      return res.redirect(await integrationOAuthRedirect("error"));
    }
    const integration =
      provider === "google"
        ? await completeGoogleConnectorOAuth({ code, state, browserNonce: browserCookie!.value })
        : provider === "calendly"
          ? await completeCalendlyOAuth({ code, state, browserNonce: browserCookie!.value })
        : provider === "slack"
          ? await completeSlackOAuth({ code, state, browserNonce: browserCookie!.value })
        : provider === "pipedrive"
          ? await completePipedriveOAuth({ code, state, browserNonce: browserCookie!.value })
        : provider === "salesforce"
          ? await completeSalesforceOAuth({ code, state, browserNonce: browserCookie!.value })
        : provider === "hubspot"
          ? await completeHubspotOAuth({ code, state })
          : provider === "zoho"
            ? await completeZohoOAuth({ code, state })
            : await completeShopifyOAuth({
                code,
                state,
                shop: typeof req.query.shop === "string" ? req.query.shop : "",
                browserNonce: browserCookie!.value,
              });
    if (browserCookie) {
      res.clearCookie(browserCookie.name, {
        httpOnly: true, secure: browserCookie.name.startsWith("__Host-"), sameSite: "lax", path: "/",
      });
    }
    await logAudit({
      tenantId: integration.tenantId,
      userId: integration.createdByUserId!,
      action: "CREATE",
      resource: "IntegrationOAuthConnection",
      resourceId: integration.id,
      newValues: { provider: integration.provider, authMethod: "OAUTH" },
      ...extractRequestMeta(req),
    });
    if (provider === "shopify") {
      // Turn on the store's updates now, so nothing is left to set up by hand.
      // The Shopify hub still shows and repairs them if this is refused.
      await setupShopifyWebhooks({ tenantId: integration.tenantId, integrationId: integration.id, userId: integration.createdByUserId! }).catch((error) => {
        console.warn("[integrations] Shopify updates not set up:", error instanceof Error ? error.message : error);
      });
    }
    return res.redirect(await integrationOAuthRedirect("success"));
  } catch {
    return res.redirect(await integrationOAuthRedirect("error"));
  }
}

router.get("/oauth/google/callback", (req, res) => void oauthCallback("google", req, res));
router.get("/oauth/hubspot/callback", (req, res) => void oauthCallback("hubspot", req, res));
router.get("/oauth/zoho/callback", (req, res) => void oauthCallback("zoho", req, res));
router.get("/oauth/calendly/callback", (req, res) => void oauthCallback("calendly", req, res));
router.get("/oauth/slack/callback", (req, res) => void oauthCallback("slack", req, res));
router.get("/oauth/pipedrive/callback", (req, res) => void oauthCallback("pipedrive", req, res));
router.get("/oauth/salesforce/callback", (req, res) => void oauthCallback("salesforce", req, res));
router.get("/oauth/shopify/callback", (req, res) => void oauthCallback("shopify", req, res));

router.use(requireAuth, requireTenantScope, requireFeature("integrations"), requirePermission(Permissions.INTEGRATION_MANAGE));

router.get("/:id/shopify/webhooks", requireRole(UserRole.BUSINESS_ADMIN), async (req: RequestWithAuth, res, next) => {
  try {
    const integrationId = z.string().cuid().parse(req.params.id);
    const data = await getShopifyWebhookReadiness({ tenantId: req.tenantId!, integrationId });
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) { next(error); }
});

router.post("/:id/shopify/webhooks/setup", requireRole(UserRole.BUSINESS_ADMIN), async (req: RequestWithAuth, res, next) => {
  try {
    if (req.impersonating || req.actorUserId) throw new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Use your own workspace admin account to set up Shopify webhooks.");
    const integrationId = z.string().cuid().parse(req.params.id);
    z.object({}).strict().parse(req.body ?? {});
    const data = await setupShopifyWebhooks({ tenantId: req.tenantId!, integrationId, userId: req.userId! });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "ShopifyWebhookSetup", resourceId: integrationId,
      newValues: { state: data.state, topics: data.topics.map(topic => ({ topic: topic.topic, status: topic.status })) }, ...extractRequestMeta(req) });
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) { next(error); }
});

router.get("/:id/shiprocket/shipments", requirePermission(Permissions.CONVERSATION_READ, Permissions.COMMERCE_MANAGE), async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await listShiprocketShipments(req.tenantId!, req.params.id, { userId: req.userId!, role: req.userRole!, chatAccess: req.customRole }) }); }
  catch (error) { next(error); }
});

router.get("/:id/shiprocket/shipment-options", requirePermission(Permissions.CONVERSATION_READ, Permissions.COMMERCE_MANAGE), async (req: RequestWithAuth, res, next) => {
  try {
    const { orderId } = z.object({ orderId: z.string().trim().min(1).max(80) }).parse(req.query);
    res.json({ success: true, data: await shiprocketConversationOptions({ tenantId: req.tenantId!, integrationId: req.params.id, orderId,
      userId: req.userId!, role: req.userRole!, chatAccess: req.customRole }) });
  } catch (error) { next(error); }
});

router.post("/:id/shiprocket/shipments", requirePermission(Permissions.CONVERSATION_READ, Permissions.COMMERCE_MANAGE), async (req: RequestWithAuth, res, next) => {
  try {
    const data = await bindShiprocketShipment({
      tenantId: req.tenantId!, integrationId: req.params.id, userId: req.userId!, role: req.userRole!,
      chatAccess: req.customRole, shipment: shipmentBindingSchema.parse(req.body),
    });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "ShiprocketShipmentBinding", resourceId: data.id,
      newValues: { integrationId: req.params.id, orderId: data.orderId, conversationId: data.conversationId, awb: data.awb }, ...extractRequestMeta(req) });
    res.status(201).json({ success: true, data });
  } catch (error) { next(error); }
});

router.delete("/:id/shiprocket/shipments/:bindingId", requirePermission(Permissions.CONVERSATION_READ, Permissions.COMMERCE_MANAGE), async (req: RequestWithAuth, res, next) => {
  try {
    await removeShiprocketShipment(req.tenantId!, req.params.id, req.params.bindingId, { userId: req.userId!, role: req.userRole!, chatAccess: req.customRole });
    await logAudit({ tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "ShiprocketShipmentBinding", resourceId: req.params.bindingId,
      newValues: { integrationId: req.params.id }, ...extractRequestMeta(req) });
    res.json({ success: true, data: null });
  } catch (error) { next(error); }
});

router.get("/oauth/readiness", (_req, res) => {
  res.json({ success: true, data: connectorOAuthReadiness() });
});

const oauthStartSchema = z.object({
  provider: z.nativeEnum(IntegrationProvider).refine(
    (provider) => (OAUTH_CONNECTOR_PROVIDERS as readonly IntegrationProvider[]).includes(provider),
    "This connector does not use OAuth.",
  ),
  label: z.string().trim().max(120).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  syncMode: z.enum(["IMPORT", "EXPORT", "BIDIRECTIONAL"]).default("BIDIRECTIONAL"),
  purpose: z.literal("DISCOUNTS").optional(),
  integrationId: z.string().cuid().optional(),
}).superRefine((body, context) => {
  if (body.purpose && (body.provider !== "SHOPIFY" || !body.integrationId)) context.addIssue({ code: "custom", message: "Discount authorization requires an existing Shopify connection." });
});

router.post(
  "/oauth/start",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = oauthStartSchema.parse(req.body);
      if (req.impersonating && body.provider !== "HUBSPOT" && body.provider !== "ZOHO_CRM") {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Connect this integration from your own account.");
      }
      const result = await startIntegrationOAuth({
        tenantId: req.tenantId!,
        userId: req.userId!,
        provider: body.provider as (typeof OAUTH_CONNECTOR_PROVIDERS)[number],
        label: body.label,
        config: body.config,
        syncMode: body.syncMode,
        purpose: body.purpose,
        integrationId: body.integrationId,
      });
      if (result.browserCookie) {
        const { state, browserNonce, secure } = result.browserCookie;
        res.set("Cache-Control", "no-store");
        res.cookie(oauthCookieName(state, secure), browserNonce, {
          httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: INTEGRATION_OAUTH_COOKIE_TTL_MS,
        });
      }
      res.json({ success: true, data: { authorizationUrl: result.authorizationUrl } });
    } catch (err) {
      next(err);
    }
  },
);

const listSchema = z.object({ status: z.nativeEnum(IntegrationStatus).optional() });

const connectSchema = z.object({
  provider: z.nativeEnum(IntegrationProvider),
  label: z.string().trim().max(120).optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  secretId: z.string().cuid().nullable().optional(),
  externalAccountLabel: z.string().trim().max(160).optional(),
  syncMode: z.enum(["IMPORT", "EXPORT", "BIDIRECTIONAL", "CONFIG_ONLY"]).optional(),
});

const updateSchema = z
  .object({
    label: z.string().trim().max(120).optional(),
    config: z.record(z.string(), z.unknown()).nullable().optional(),
    secretId: z.string().cuid().nullable().optional(),
    externalAccountLabel: z.string().trim().max(160).nullable().optional(),
    status: z.nativeEnum(IntegrationStatus).optional(),
    syncMode: z.enum(["IMPORT", "EXPORT", "BIDIRECTIONAL", "CONFIG_ONLY"]).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: "PATCH body must include a field." });

// Static catalog of available connectors.
router.get("/catalog", (_req: RequestWithAuth, res: Response) => {
  res.json({ success: true, data: getConnectorCatalog() });
});

const starterProviderSchema = z.enum(COMMERCE_STARTER_PROVIDERS);
const importStartersSchema = z.object({
  items: z.array(z.string().min(1).max(100).regex(/^[a-z0-9_-]+$/)).min(1).max(100).optional(),
}).strict();

router.post(
  "/:provider/automation-starters/import",
  (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const provider = starterProviderSchema.parse(req.params.provider);
      const { items } = importStartersSchema.parse(req.body ?? {});
      const starters = selectCommerceStarters(provider, items);
      res.locals.commerceStarterImport = { provider, starters };
      const permissions = new Set(starters.map(starter => commerceStarterPermissions[starter.kind]));
      requirePermission(...permissions)(req, res, error => {
        if (error) return next(error);
        if (permissions.has(Permissions.FLOW_PUBLISH)) return requireFeature("flows")(req, res, next);
        next();
      });
    } catch (error) {
      next(error);
    }
  },
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const { provider, starters } = res.locals.commerceStarterImport as Pick<Parameters<typeof importCommerceStarters>[0], "provider" | "starters">;
      const data = await importCommerceStarters({
        provider, starters, tenantId: req.tenantId!,
        actor: { userId: req.actorUserId ?? req.userId!, ...extractRequestMeta(req) },
      });
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  },
);

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { status } = listSchema.parse(req.query);
    res.json({ success: true, data: await listIntegrations(req.tenantId!, status) });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = connectSchema.parse(req.body);
    const integration = await connectIntegration(req.tenantId!, { ...body, createdByUserId: req.userId });
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "CREATE",
      resource: "Integration",
      resourceId: integration.id,
      newValues: { provider: integration.provider, label: integration.label },
      ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: integration });
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getIntegration(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    const integration = await updateIntegration(req.tenantId!, req.params.id, body);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "Integration",
      resourceId: integration.id,
      newValues: { fieldsUpdated: Object.keys(body) },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: integration });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await disconnectIntegration(req.tenantId!, req.params.id);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "DELETE",
      resource: "Integration",
      resourceId: req.params.id,
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { disconnected: true } });
  } catch (err) {
    next(err);
  }
});

const syncSchema = z.object({
  direction: z.enum(["IMPORT", "EXPORT"]).optional(),
});

router.get(
  "/:id/sync-runs",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const take = z.coerce.number().int().min(1).max(100).default(20).parse(req.query.take);
      res.json({
        success: true,
        data: await listIntegrationSyncRuns(req.tenantId!, req.params.id, take),
      });
    } catch (err) {
      next(err);
    }
  },
);

// Provider-aware import/export with a durable, tenant-scoped run ledger.
router.post(
  "/:id/sync",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const integration = await getIntegration(req.tenantId!, req.params.id);
      const body = syncSchema.parse(req.body ?? {});
      const direction = body.direction ??
        (integration.syncMode === "EXPORT" ? "EXPORT" : "IMPORT");
      const result = await runIntegrationSync({
        tenantId: req.tenantId!,
        integrationId: integration.id,
        direction,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Integration",
        resourceId: integration.id,
        newValues: { action: "integration_sync", direction, runId: result.runId, status: result.status },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
