import { jsonBody, rejectNulCharacters } from "./middleware/requestInput";
import { startPartnerWalletTopUpWorker, stopPartnerWalletTopUpWorker } from "./services/partnerWalletTopUp.service";
import swiftUpiWebhookRoutes from "./routes/swiftupi-webhook.routes";
import "dotenv/config";
import shopifyCommerceRoutes from "./routes/shopify-commerce.routes";
import express, { Express, NextFunction, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import { prisma } from "@nexaflow/db";
import { closeRedis, pingRedis } from "./lib/redis";
import { closeQueues } from "./lib/queue";
import { attachRealtime, closeRealtime } from "./lib/realtime";
import { getAllowedWebOrigins } from "./lib/webOrigins";
import { CUSTOMER_PORTAL_HOST_CHECK, MANAGED_RESELLER_READY_CHECK, customerPortalCors, verifyCustomerPortalHost, verifyManagedResellerReadinessHost } from "./lib/customerWebOrigin";
import {
  initSentry,
  httpMetricsMiddleware,
  captureException,
} from "./lib/observability";
import { errorHandler } from "./middleware/errorHandler";
import { redisRateLimit } from "./middleware/redisRateLimit";
import { telegramWebhookJson } from "./middleware/telegramWebhookJson";
import {
  authMiddleware,
  blockDangerousImpersonationActions,
} from "./middleware/auth";
import { requestLoggerMiddleware, logger } from "./lib/logger";
import partnerAndroidDownloadRoutes from "./routes/partnerAndroidDownload.routes";
import { startPartnerAndroidBuildWorker, stopPartnerAndroidBuildWorker } from "./services/partnerAndroidBuild.worker";
import authRoutes from "./routes/auth.routes";
import platformSessionRoutes from "./routes/platform-session.routes";
import tenantsRoutes from "./routes/tenants.routes";
import contactsRoutes from "./routes/contacts.routes";
import leadsRoutes from "./routes/leads.routes";
import templatesRoutes from "./routes/templates.routes";
import campaignsRoutes from "./routes/campaigns.routes";
import conversationsRoutes from "./routes/conversations.routes";
import inboxCommerceRoutes from "./routes/inbox-commerce.routes";
import aiRoutes from "./routes/ai.routes";
import adCreativeRoutes from "./routes/ad-creative.routes";
import analyticsRoutes from "./routes/analytics.routes";
import reportsRoutes from "./routes/reports.routes";
import csatRoutes from "./routes/csat.routes";
import publicHelpRoutes from "./routes/public-help.routes";
import adminRoutes from "./routes/admin.routes";
import adminPlanEntitlementsRoutes from "./routes/admin-plan-entitlements.routes";
import impersonationRoutes from "./routes/impersonation.routes";
import supportAccessRoutes from "./routes/support-access.routes";
import whatsAppCallsRoutes from "./routes/whatsapp-calls.routes";
import { startWhatsAppCallWorker, stopWhatsAppCallWorker } from "./services/whatsappCalling.service";
import whatsappRoutes, { webhookRouter } from "./routes/whatsapp.routes";
import cannedRepliesRoutes from "./routes/canned-replies.routes";
import supportTicketsRoutes from "./routes/support-tickets.routes";
import servicesRoutes from "./routes/services.routes";
import appointmentsRoutes, {
  publicBookingRouter,
} from "./routes/appointments.routes";
import flowsRoutes from "./routes/flows.routes";
import chatbotRoutes from "./routes/chatbot.routes";
import socialRoutes from "./routes/social.routes";
import socialCommentAutomationRoutes from "./routes/social-comment-automation.routes";
import youtubeLiveChatRoutes from "./routes/youtube-live-chat.routes";
import { telegramRouter, telegramPublicRouter } from "./routes/telegram.routes";
import socialYouTubeOAuthRoutes from "./routes/social-youtube-oauth.routes";
import socialLinkedInOAuthRoutes from "./routes/social-linkedin-oauth.routes";
import socialMetaOAuthRoutes from "./routes/social-meta-oauth.routes";
import commerceRoutes from "./routes/commerce.routes";
import webhooksRoutes from "./routes/webhooks.routes";
import domainsRoutes from "./routes/domains.routes";
import walletsRoutes from "./routes/wallets.routes";
import apiKeysRoutes from "./routes/api-keys.routes";
import publicApiRoutes from "./routes/public-api.routes";
import publicRatesRoutes from "./routes/public-rates.routes";
import { isPublicApiKeyRequest } from "./middleware/apiKeyAuth";
import integrationEventsRoutes from "./routes/integration-events.routes";
import userFeaturesRoutes from "./routes/user-features.routes";
import searchRoutes from "./routes/search.routes";
import partnerCommissionsRoutes from "./routes/partner-commissions.routes";
import receptionistRoutes from "./routes/receptionist.routes";
import aiVisibilityRoutes from "./routes/ai-visibility.routes";
import npsRoutes from "./routes/nps.routes";
import pricingRoutes from "./routes/pricing.routes";
import billingRoutes from "./routes/billing.routes";
import { partnerMerchantRouter, partnerRetailCheckoutRouter, merchantPaymentWebhookRouter } from "./routes/partner-merchant.routes";
import productsRoutes from "./routes/products.routes";
import featureSettingsRoutes from "./routes/feature-settings.routes";
import adminProductsRoutes from "./routes/admin-products.routes";
import adminAppKeysRoutes from "./routes/admin-app-keys.routes";
import { startPlatformAppKeySync, stopPlatformAppKeySync } from "./services/platformAppKeys.service";
import adminPlatformSettingsRoutes from "./routes/admin-platform-settings.routes";
import adminTemplateStartersRoutes from "./routes/admin-template-starters.routes";
import adminChatbotStartersRoutes from "./routes/admin-chatbot-starters.routes";
import reviewRequestsRoutes from "./routes/review-requests.routes";
import adminReviewRequestsRoutes from "./routes/admin-review-requests.routes";
import whatsappNotificationsRoutes from "./routes/whatsapp-notifications.routes";
import partnerReviewRequestsRoutes from "./routes/partner-review-requests.routes";
import providerRoutesRoutes from "./routes/provider-routes.routes";
import demoRoutes from "./routes/demo.routes";
import proposalRoutes from "./routes/proposal.routes";
import publicProposalRoutes from "./routes/public-proposals.routes";
import publicLandingRoutes from "./routes/public-landing.routes";
import publicCmsRoutes from "./routes/public-cms.routes";
import publicWebchatRoutes from "./routes/public-webchat.routes";
import retentionRoutes from "./routes/retention.routes";
import auditLogsRoutes from "./routes/audit-logs.routes";
import partnerRoutes from "./routes/partner.routes";
import flowTemplatesRoutes from "./routes/flow-templates.routes";
import whitelabelRoutes from "./routes/whitelabel.routes";
import knowledgeBaseRoutes from "./routes/knowledge-base.routes";
import helpCenterRoutes from "./routes/help-center.routes";
import teamsRoutes from "./routes/teams.routes";
import customRolesRoutes from "./routes/custom-roles.routes";
import { maskPhonesForRestrictedRoles } from "./middleware/privacy";
import platformStaffRoutes from "./routes/platform-staff.routes";
import platformOperationsRoutes, {
  platformOperationsWebhookRouter,
} from "./routes/platform-operations.routes";
import partnerPayoutWebhookRoutes from "./routes/partner-payout-webhook.routes";
import adminSupportTicketsRoutes from "./routes/admin-support-tickets.routes";
import notificationsRoutes from "./routes/notifications.routes";
import labelsRoutes from "./routes/labels.routes";
import customAttributesRoutes from "./routes/custom-attributes.routes";
import macrosRoutes from "./routes/macros.routes";
import automationRulesRoutes from "./routes/automation-rules.routes";
import businessHoursRoutes from "./routes/business-hours.routes";
import { startFlowTimeTriggerWorker } from "./services/flow/flowTimeTriggers.service";
import { startReminderWorker } from "./services/reminder.service";
import { startNativeAiReplyWorker, stopNativeAiReplyWorker } from "./services/nativeAiReply.worker";
import { startCommentAutomationWorker, stopCommentAutomationWorker } from "./services/commentAutomation.worker";
import { startSocialCommentAutomationWorker, stopSocialCommentAutomationWorker } from "./services/socialCommentAutomation.worker";
import { startYouTubeLiveChatWorker, stopYouTubeLiveChatWorker } from "./services/youtubeLiveChat.worker";
import { startTelegramWorker, stopTelegramWorker } from "./services/telegram.worker";
import autoRemindersRoutes from "./routes/auto-reminders.routes";
import { apiRateLimitKey, apiRateLimitMax } from "./middleware/apiRateLimit";
import inboxAutoReplyRoutes from "./routes/inbox-auto-reply.routes";
import qrCodesRoutes from "./routes/qr-codes.routes";
import contactGroupsRoutes from "./routes/contact-groups.routes";
import mediaRoutes from "./routes/media.routes";
import whatsappFormsRoutes from "./routes/whatsapp-forms.routes";
import segmentsRoutes from "./routes/segments.routes";
import chatWidgetsRoutes from "./routes/chat-widgets.routes";
import kanbanRoutes from "./routes/kanban.routes";
import smsRoutes from "./routes/sms.routes";
import { startSmsScheduleWorker, stopSmsScheduleWorker } from "./services/smsSchedule.worker";
import { startEmailMarketingWorker, stopEmailMarketingWorker } from "./services/emailCampaign.worker";
import { publicEmailUnsubscribeRouter } from "./routes/email-unsubscribe.routes";
import agentTasksRoutes from "./routes/agent-tasks.routes";
import instagramRoutes from "./routes/instagram.routes";
import facebookRoutes from "./routes/facebook.routes";
import callAssistantsRoutes from "./routes/call-assistants.routes";
import emailMarketingRoutes from "./routes/email-marketing.routes";
import aiUsageRoutes from "./routes/ai-usage.routes";
import aiAgentsRoutes from "./routes/ai-agents.routes";
import onboardingRoutes from "./routes/onboarding.routes";
import customerAccountProfileRoutes from "./routes/customer-account-profile.routes";
import dripSequencesRoutes from "./routes/drip-sequences.routes";
import metaAdsRoutes from "./routes/meta-ads.routes";
import whatsappAdsRoutes from "./routes/whatsapp-ads.routes";
import needsAttentionRoutes from "./routes/needs-attention.routes";
import adPlansRoutes from "./routes/ad-plans.routes";
import channelAvailabilityRoutes, { adminChannelAvailabilityRouter } from "./routes/channel-availability.routes";
import googleAdsRoutes from "./routes/google-ads.routes";
import { aiAppsRoutes, mcpRoutes } from "./routes/ai-apps.routes";
import adsOAuthRoutes from "./routes/ads-oauth.routes";
import devicesRoutes from "./routes/devices.routes";
import complianceRoutes from "./routes/compliance.routes";
import complianceEscalationsRoutes from "./routes/compliance-escalations.routes";
import walletRiskRoutes from "./routes/wallet-risk.routes";
import platformMonitorRoutes from "./routes/platform-monitor.routes";
import agentPerformanceRoutes from "./routes/agent-performance.routes";
import workforceRoutes from "./routes/workforce.routes";
import followUpTasksRoutes from "./routes/follow-up-tasks.routes";
import customerWalletsRoutes from "./routes/customer-wallets.routes";
import razorpayWebhookRoutes from "./routes/razorpay-webhook.routes";
import stripeWebhookRoutes from "./routes/stripe-webhook.routes";
import adminRechargeRequestsRoutes from "./routes/admin-recharge-requests.routes";
import creditLinesRoutes from "./routes/credit-lines.routes";
import adminPaymentsRoutes from "./routes/admin-payments.routes";
import adminRatesRoutes from "./routes/admin-rates.routes";
import adminCurrencyRatesRoutes from "./routes/admin-currency-rates.routes";
import adminCurrenciesRoutes from "./routes/admin-currencies.routes";
import adminCmsRoutes from "./routes/admin-cms.routes";
import adminManagedServicesRoutes from "./routes/admin-managed-services.routes";
import adminCreditRulesRoutes from "./routes/admin-credit-rules.routes";
import adminAiPromptsRoutes from "./routes/admin-ai-prompts.routes";
import adminLanguagesRoutes from "./routes/admin-languages.routes";
import adminPartnerOverviewRoutes from "./routes/admin-partner-overview.routes";
import adminPlanPricingRoutes from "./routes/admin-plan-pricing.routes";
import adminPartnerTierRoutes from "./routes/admin-partner-tiers.routes";
import { adminAnnouncementsRoutes, announcementsRoutes } from "./routes/announcements.routes";
import adminPartnerHealthRoutes from "./routes/admin-partner-health.routes";
import adminTrialsRoutes from "./routes/admin-trials.routes";
import inboxSettingsRoutes from "./routes/inbox-settings.routes";
import { pipelinesRouter, dealsRouter } from "./routes/pipelines.routes";
import crmRoutes from "./routes/crm.routes";
import quotationsRoutes, { publicQuotationsRouter } from "./routes/quotations.routes";
import companiesRoutes from "./routes/companies.routes";
import publicPortalStatusRoutes from "./routes/public-portal-status.routes";
import adminPartnerApplicationRoutes, { publicPartnerApplicationRouter } from "./routes/partner-applications.routes";
import adminStorageConfigRoutes from "./routes/admin-storage-config.routes";
import adminGoogleLoginRoutes from "./routes/admin-google-login.routes";
import googleAuthRoutes from "./routes/google-auth.routes";
import connectedAccountsRoutes from "./routes/connected-accounts.routes";
import loginActivityRoutes from "./routes/login-activity.routes";
import adminSmtpRoutes from "./routes/admin-smtp.routes";
import adminAiTemplateCategoriesRoutes from "./routes/admin-ai-template-categories.routes";
import adminAiRoutingRoutes from "./routes/admin-ai-routing.routes";
import {
  primeObjectStorageCache,
  registerObjectStorageResolver,
} from "./services/objectStorageConfig.service";
import currencySettingsRoutes from "./routes/currency-settings.routes";
import languageSettingsRoutes from "./routes/language-settings.routes";
import numberMigrationsRoutes from "./routes/number-migrations.routes";
import secretVaultRoutes from "./routes/secret-vault.routes";
import aiProvidersRoutes from "./routes/ai-providers.routes";
import twoFactorRoutes from "./routes/two-factor.routes";
import securityRoutes from "./routes/security.routes";
import incomingWebhooksRoutes from "./routes/incoming-webhooks.routes";
import leadSourcesRoutes from "./routes/lead-sources.routes";
import leadSourceIntakeRoutes from "./routes/lead-source-intake.routes";
import { startLeadSourceWorker, stopLeadSourceWorker } from "./services/leadSource.service";
import sheetRowSendRoutes from "./routes/sheet-row-send.routes";
import { startIntegrationSyncWorker, stopIntegrationSyncWorker } from "./services/integrationSync.service";
import { startSheetRowSendWorker, stopSheetRowSendWorker } from "./services/sheetRowSend.service";
import chatPaymentGatewayRoutes from "./routes/chat-payment-gateways.routes";
import { startChatPaymentSyncWorker } from "./services/chatPaymentSync.service";
import paymentLinkWebhookRoutes from "./routes/payment-link-webhook.routes";
import passkeysRoutes from "./routes/passkeys.routes";
import { adminReferralsRouter, referralsRouter } from "./routes/referrals.routes";
import landingPagesRoutes from "./routes/landing-pages.routes";
import integrationsRoutes from "./routes/integrations.routes";
import callingRoutes, {
  telephonyWebhookRouter,
} from "./routes/calling.routes";
import cdpRoutes from "./routes/cdp.routes";
import {
  startCampaignWorker,
  stopCampaignWorker,
} from "./services/campaign.service";
import {
  startAppointmentWorker,
  stopAppointmentWorker,
} from "./services/appointment.service";
import { startBusinessWhatsAppAlertWorker } from "./services/businessWhatsAppAlerts.service";
import { startFlowWorker, stopFlowWorker } from "./services/flow/engine";
import { startSlaWorker, stopSlaWorker } from "./services/sla.service";
import {
  startSocialPublishWorker,
  stopSocialPublishWorker,
} from "./services/socialPublish.service";
import {
  startWebhookWorker,
  stopWebhookWorker,
} from "./services/webhook.service";
import {
  startLeadFollowUpWorker,
  stopLeadFollowUpWorker,
} from "./services/leadFollowUp.service";
import {
  startWabaTokenExpiryWorker,
  stopWabaTokenExpiryWorker,
} from "./services/wabaTokenExpiry.service";
import {
  startSearchIndexWorker,
  stopSearchIndexWorker,
} from "./services/search.service";
import {
  startDemoExpiryWorker,
  stopDemoExpiryWorker,
} from "./services/demoExpiry.service";
import {
  startAiVisibilityWorker,
  stopAiVisibilityWorker,
} from "./services/aiVisibility.service";
import {
  startTemplateStatusSyncWorker,
  stopTemplateStatusSyncWorker,
} from "./services/whatsappTemplateSync.service";
import {
  startKnowledgeBaseEmbeddingWorker,
  stopKnowledgeBaseEmbeddingWorker,
} from "./services/knowledgeBaseEmbedding.service";
import {
  startWalletReconciliationWorker,
  stopWalletReconciliationWorker,
} from "./services/walletReconciliation.service";
import {
  startComplianceEscalationWorker,
  stopComplianceEscalationWorker,
} from "./services/complianceEscalation.service";
import {
  startWalletAlertsWorker,
  stopWalletAlertsWorker,
} from "./services/walletAlerts.service";
import {
  startAutoRechargeWorker,
  stopAutoRechargeWorker,
} from "./services/autoRecharge.service";
import {
  startDripWorker,
  stopDripWorker,
} from "./services/dripSequence.service";
import {
  startLeadAutoScoreWorker,
  stopLeadAutoScoreWorker,
} from "./services/leadAutoScore.service";
import {
  startMetaLeadSyncWorker,
  stopMetaLeadSyncWorker,
} from "./services/metaAds.service";
import {
  startWalletRiskWorker,
  stopWalletRiskWorker,
} from "./services/walletRisk.service";
import {
  startPlatformMonitorWorker,
  stopPlatformMonitorWorker,
} from "./services/platformMonitor.service";
import {
  startCustomerHealthWorker,
  stopCustomerHealthWorker,
} from "./services/customerHealth.service";
import {
  startContactRetentionWorker,
  stopContactRetentionWorker,
} from "./services/contactRetention.service";
import {
  startDomainHealthWorker,
  stopDomainHealthWorker,
} from "./services/domainHealth.service";
import {
  startAnalyticsReportWorker,
  stopAnalyticsReportWorker,
} from "./services/analyticsReportSchedule.service";

// Sentry init must run before any other module imports that throw, so
// keep this as the first stateful side-effect after env load.
initSentry();

const app: Express = express();
const PORT = process.env.PORT ?? 3001;
type AppMode = "api" | "worker" | "all";

function parseAppMode(value: string | undefined): AppMode {
  const fallback = process.env.NODE_ENV === "production" ? "api" : "all";
  if (!value) return fallback;
  if (value === "api" || value === "worker" || value === "all") return value;
  console.warn(
    `[startup] invalid APP_MODE=${value}; falling back to ${fallback}`,
  );
  return fallback;
}

const APP_MODE = parseAppMode(process.env.APP_MODE);
const START_HTTP = APP_MODE === "api" || APP_MODE === "all";
const START_WORKERS = APP_MODE === "worker" || APP_MODE === "all";
const API_RATE_LIMIT_MAX = Number(process.env.API_RATE_LIMIT_MAX ?? 300);
// Signed-in users get their own budget (see middleware/apiRateLimit.ts).
const API_USER_RATE_LIMIT_MAX = Number(process.env.API_USER_RATE_LIMIT_MAX ?? 1500);
const PUBLIC_BOOKING_RATE_LIMIT_MAX = Number(
  process.env.PUBLIC_BOOKING_RATE_LIMIT_MAX ?? 20,
);

const allowedWebOrigins = getAllowedWebOrigins();

function configuredTrustProxy(): number | false {
  const raw = process.env.TRUST_PROXY?.trim();
  if (!raw || raw === "0" || raw.toLowerCase() === "false") return false;
  if (!/^\d+$/.test(raw)) {
    throw new Error(
      "TRUST_PROXY must be a non-negative integer proxy-hop count.",
    );
  }
  return Number(raw);
}

// Trust forwarded client addresses only when deployment explicitly declares
// how many reverse-proxy hops sit in front of the API. Direct/local runs default
// to false so a forged X-Forwarded-For header cannot bypass rate limits.
app.set("trust proxy", configuredTrustProxy());
app.use(helmet());

// Private reverse-proxy checks use the actual Host before browser CORS.
// The public API listener rejects these paths.
app.get(CUSTOMER_PORTAL_HOST_CHECK, verifyCustomerPortalHost);
app.get(MANAGED_RESELLER_READY_CHECK, verifyManagedResellerReadinessHost);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    allowedWebOrigins.includes(origin) &&
    req.headers["access-control-request-private-network"] === "true"
  ) {
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }
  next();
});

// RED metrics — runs before all route handlers so it captures every
// request, including 404s and rate-limited bounces.
app.use(httpMetricsMiddleware);

// The download handler verifies the requesting branded host and paid build.
app.use("/app", partnerAndroidDownloadRoutes);

// Structured request logging with correlation IDs
app.use(requestLoggerMiddleware());

app.use(
  cors<Request>(customerPortalCors(allowedWebOrigins, (origin) => logger.warn({ origin }, "CORS request from unauthorized origin"))),
);

// The Telegram-specific limit must run before the global JSON parser. The
// webhook verifies the saved route, secret and epoch before accepting work.
app.use("/api/v1/public/telegram", redisRateLimit({
  name: "telegram-webhook", windowMs: 60_000, max: 600,
}), telegramWebhookJson, telegramPublicRouter);

// Meta webhook must accept raw JSON with no rate limiting; mount before
// the global rate limiter and before auth.
// The `verify` hook stashes the raw request body on req.rawBody so the
// Meta signature handler can recompute HMAC-SHA256 over the exact bytes
// Meta signed. This is the ONLY safe way to verify a signature behind
// express.json().
app.use(jsonBody);
app.use(express.urlencoded({ extended: true }));
app.use(rejectNulCharacters);
app.use("/webhooks/whatsapp", webhookRouter);
app.use("/webhooks/platform-operations", platformOperationsWebhookRouter);
app.use("/webhooks/calling", telephonyWebhookRouter);
app.use("/webhooks/partner-payout", partnerPayoutWebhookRoutes);

// Public booking endpoints — no auth, so they need their own rate limit.
// 20 requests per IP per 15 minutes is plenty for legitimate bookings while
// blunting spam.
const publicBookingLimiter = redisRateLimit({
  name: "public-booking",
  windowMs: 15 * 60 * 1000,
  max: PUBLIC_BOOKING_RATE_LIMIT_MAX,
});
app.use("/public/booking", publicBookingLimiter, publicBookingRouter);
app.use("/public/email-unsubscribe", redisRateLimit({ name: "public-email-unsubscribe", windowMs: 15 * 60 * 1000, max: 60 }), publicEmailUnsubscribeRouter);

// E-commerce store webhooks (Shopify / WooCommerce). HMAC-authenticated
// per integration; rate-limited per IP so a misbehaving store can't
// flood the pipeline.
const integrationEventsLimiter = redisRateLimit({
  name: "integration-events",
  windowMs: 60 * 1000,
  max: 600,
});
app.use(
  "/webhooks/integrations",
  integrationEventsLimiter,
  integrationEventsRoutes,
);

// Leads from portals and forms; the private URL token is the credential.
app.use("/webhooks/leads", redisRateLimit({ name: "lead-sources", windowMs: 60 * 1000, max: 600 }), leadSourceIntakeRoutes);

// AI apps connector (ADR-112): own sign-in, own limits, no browser session.
app.use(mcpRoutes);

const apiLimiter = redisRateLimit({
  name: "api",
  windowMs: 15 * 60 * 1000,
  key: apiRateLimitKey,
  max: apiRateLimitMax({ perUser: API_USER_RATE_LIMIT_MAX, perIp: API_RATE_LIMIT_MAX }),
});
// Public API calls with an API key are limited per key and per wrong-key IP
// in requireApiKey instead (ADR-088); the per-IP budget here is too small
// for a server integration.
app.use("/api/", (req: Request, res: Response, next: NextFunction) =>
  isPublicApiKeyRequest(req) ? next() : apiLimiter(req, res, next));

app.use(authMiddleware);
app.use(blockDangerousImpersonationActions);

app.get("/live", (_req: Request, res: Response) => {
  res.json({ status: "alive", timestamp: new Date().toISOString() });
});

app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});
app.get("/api/v1/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    api: "Nexadly v0.1.0",
    timestamp: new Date().toISOString(),
  });
});
app.get(["/ready", "/api/v1/ready"], async (_req: Request, res: Response) => {
  const startedAt = Date.now();
  const checks = await Promise.allSettled([
    prisma.$queryRaw`SELECT 1`,
    pingRedis().then((ok) => {
      if (!ok) throw new Error("redis ping failed");
    }),
  ]);
  const services = [
    { name: "postgres", ok: checks[0].status === "fulfilled" },
    { name: "redis", ok: checks[1].status === "fulfilled" },
  ];
  const ready = services.every((service) => service.ok);
  res.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "not_ready",
    mode: APP_MODE,
    latencyMs: Date.now() - startedAt,
    services,
    timestamp: new Date().toISOString(),
  });
});

// Hide contact phone numbers from members whose custom role says so (ADR-073).
app.use("/api/v1", maskPhonesForRestrictedRoles);
app.use("/api/v1/auth/google", googleAuthRoutes);
app.use("/api/v1/auth/platform-session", platformSessionRoutes);
app.use("/api/v1/auth/connected-accounts", connectedAccountsRoutes);
app.use("/api/v1/auth/login-activity", loginActivityRoutes);
app.use("/api/v1/auth/passkeys", passkeysRoutes);
const loginIpLimit = redisRateLimit({ name: "login-ip", windowMs: 60_000, max: 30, retryJitter: true });
const loginGlobalLimit = redisRateLimit({ name: "login-global", windowMs: 10_000, max: 60, key: () => "global", retryJitter: true });
app.post("/api/v1/auth/login", loginIpLimit, loginGlobalLimit);
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/pricing", pricingRoutes);
app.use("/api/v1/billing", billingRoutes);
app.use("/api/v1/partner-merchant-gateways", partnerMerchantRouter);
app.use("/api/v1/partner-retail-checkouts", partnerRetailCheckoutRouter);
app.use("/api/v1/merchant-payment-hooks", merchantPaymentWebhookRouter);
app.use("/api/v1/products", productsRoutes);
app.use("/api/v1/feature-settings", featureSettingsRoutes);
app.use("/api/v1/tenants", tenantsRoutes);
app.use("/api/v1/contacts", contactsRoutes);
app.use("/api/v1/leads", leadsRoutes);
app.use("/api/v1/templates", templatesRoutes);
app.use("/api/v1/campaigns", campaignsRoutes);
app.use("/api/v1/review-requests", reviewRequestsRoutes);
app.use("/api/v1/conversations", inboxCommerceRoutes);
app.use("/api/v1/conversations", conversationsRoutes);
app.use("/api/v1/inbox-settings", inboxSettingsRoutes);
app.use("/api/v1/pipelines", pipelinesRouter);
app.use("/api/v1/deals", dealsRouter);
app.use("/api/v1/crm", crmRoutes);
app.use("/api/v1/quotations", quotationsRoutes);
app.use("/api/v1/companies", companiesRoutes);
app.use("/api/v1/whatsapp", whatsappRoutes);
app.use("/api/v1/whatsapp-calls", whatsAppCallsRoutes);
app.use("/api/v1/ai", aiRoutes);
app.use("/api/v1/ad-creative", adCreativeRoutes);
app.use("/api/v1/analytics", analyticsRoutes);
app.use("/api/v1/reports", reportsRoutes);
app.use("/api/v1/csat", csatRoutes);
app.use("/api/v1/public/help-center", publicHelpRoutes);
app.use("/api/v1/admin/impersonate", impersonationRoutes);
app.use("/api/v1/support-access", supportAccessRoutes);
app.use("/api/v1/admin/products", adminProductsRoutes);
app.use("/api/v1/admin/platform-settings", adminPlatformSettingsRoutes);
app.use("/api/v1/admin/app-keys", adminAppKeysRoutes);
app.use("/api/v1/admin/template-starters", adminTemplateStartersRoutes);
app.use("/api/v1/admin/chatbot-starters", adminChatbotStartersRoutes);
app.use("/api/v1/admin/review-requests", adminReviewRequestsRoutes);
app.use("/api/v1/channel-availability", channelAvailabilityRoutes);
app.use("/api/v1/admin/channel-availability", adminChannelAvailabilityRouter);
app.use("/api/v1/admin/plans", adminPlanEntitlementsRoutes);
app.use("/api/v1/admin", adminRoutes);
app.use("/api/v1/canned-replies", cannedRepliesRoutes);
app.use("/api/v1/support-tickets", supportTicketsRoutes);
app.use("/api/v1/services", servicesRoutes);
app.use("/api/v1/appointments", appointmentsRoutes);
app.use("/api/v1/flows", flowsRoutes);
app.use("/api/v1/chatbot", chatbotRoutes);
app.use("/api/v1/social/youtube/oauth", socialYouTubeOAuthRoutes);
app.use("/api/v1/social/linkedin/oauth", socialLinkedInOAuthRoutes);
app.use("/api/v1/social/meta/oauth", socialMetaOAuthRoutes);
app.use("/api/v1/social/comment-automation", socialCommentAutomationRoutes);
app.use("/api/v1/youtube/live-chat", youtubeLiveChatRoutes);
app.use("/api/v1/social", socialRoutes);
app.use("/api/v1/telegram", telegramRouter);
app.use("/api/v1/commerce", commerceRoutes);
// Razorpay webhook — public, HMAC-authenticated, and must be mounted
// before the tenant-scoped /api/v1/webhooks router below. That router
// has auth middleware at router level and would otherwise intercept
// Razorpay callbacks before this handler can verify the signature.
app.use("/api/v1/webhooks/razorpay", razorpayWebhookRoutes);
app.use("/api/v1/webhooks/stripe", stripeWebhookRoutes);
app.use("/api/v1/webhooks/swiftupi", swiftUpiWebhookRoutes);
app.use("/api/v1/admin/recharge-requests", adminRechargeRequestsRoutes);
app.use("/api/v1/admin/credit-lines", creditLinesRoutes);
app.use("/api/v1/admin/payments", adminPaymentsRoutes);
app.use("/api/v1/admin/rates", adminRatesRoutes);
app.use("/api/v1/admin/currencies", adminCurrenciesRoutes);
app.use("/api/v1/admin/cms", adminCmsRoutes);
app.use("/api/v1/admin/managed-services", adminManagedServicesRoutes);
app.use("/api/v1/admin/credit-rules", adminCreditRulesRoutes);
app.use("/api/v1/admin/currency-rates", adminCurrencyRatesRoutes);
app.use("/api/v1/admin/ai-prompts", adminAiPromptsRoutes);
app.use("/api/v1/admin/partner-overview", adminPartnerOverviewRoutes);
app.use("/api/v1/admin/plan-pricing", adminPlanPricingRoutes);
app.use("/api/v1/admin/partner-tiers", adminPartnerTierRoutes);
app.use("/api/v1/announcements", announcementsRoutes);
app.use("/api/v1/admin/announcements", adminAnnouncementsRoutes);
app.use("/api/v1/admin/partner-health", adminPartnerHealthRoutes);
app.use("/api/v1/admin/trials", adminTrialsRoutes);
app.use("/api/v1/admin/partner-applications", adminPartnerApplicationRoutes);
app.use("/api/v1/admin/storage-config", adminStorageConfigRoutes);
app.use("/api/v1/admin/google-login-config", adminGoogleLoginRoutes);
app.use("/api/v1/admin/smtp-config", adminSmtpRoutes);
app.use(
  "/api/v1/admin/ai-template-categories",
  adminAiTemplateCategoriesRoutes,
);
app.use("/api/v1/admin/ai-routing", adminAiRoutingRoutes);
// Register the storage resolver first (so uploads prefer DB config even before
// the async prime finishes), then warm the cache from the DB.
registerObjectStorageResolver();
void primeObjectStorageCache();
app.use("/api/v1/admin/languages", adminLanguagesRoutes);
app.use("/api/v1/currency-settings", currencySettingsRoutes);
app.use("/api/v1/language-settings", languageSettingsRoutes);
app.use("/api/v1/admin/number-migrations", numberMigrationsRoutes);
app.use("/api/v1/webhooks", webhooksRoutes);
app.use("/api/v1/domains", domainsRoutes);
app.use("/api/v1/wallets", walletsRoutes);
app.use("/api/v1/api-keys", apiKeysRoutes);
app.use("/api/v1/ai-apps", aiAppsRoutes);
app.use("/api/v1/secret-vault", secretVaultRoutes);
app.use("/api/v1/ai-providers", aiProvidersRoutes);
app.use("/api/v1/2fa", twoFactorRoutes);
app.use("/api/v1/security", securityRoutes);
app.use("/api/v1/incoming-webhooks", incomingWebhooksRoutes);
app.use("/api/v1/lead-sources", leadSourcesRoutes);
app.use("/api/v1/sheet-row-send", sheetRowSendRoutes);
app.use("/api/v1/chat-payment-gateways", chatPaymentGatewayRoutes);
app.use("/api/v1/payment-link-webhook", paymentLinkWebhookRoutes);
app.use("/api/v1/referrals", referralsRouter);
app.use("/api/v1/admin/customer-referrals", adminReferralsRouter);
app.use("/api/v1/landing-pages", landingPagesRoutes);
app.use("/api/v1/integrations", integrationsRoutes);
app.use("/api/v1/calling", callingRoutes);
app.use("/api/v1/cdp", cdpRoutes);
app.use("/api/v1/admin/provider-routes", providerRoutesRoutes);
app.use("/api/v1/partner/demo", demoRoutes);
app.use("/api/v1/partner/proposals", proposalRoutes);
// Public "Become a partner" form: 5 applications per IP per hour.
const partnerApplyLimiter = redisRateLimit({ name: "public-partner-apply", windowMs: 60 * 60 * 1000, max: 5 });
app.use("/api/v1/shopify-commerce", shopifyCommerceRoutes);
app.use("/api/v1/public/partner-applications", (req, res, next) => {
  // Browsing available tiers must not consume the registration submission quota.
  if (req.method !== "POST") return next();
  return partnerApplyLimiter(req, res, next);
}, publicPartnerApplicationRouter);
// Brand + paused state for partner custom domains: 120 lookups per IP per minute.
const portalStatusLimiter = redisRateLimit({ name: "public-portal-status", windowMs: 60 * 1000, max: 120 });
app.use("/api/v1/public/portal-status", portalStatusLimiter, publicPortalStatusRoutes);
app.use("/api/v1/public/landing", publicLandingRoutes);
app.use("/api/v1/public/cms", publicCmsRoutes);
// Rate card for the public WhatsApp cost calculator (ADR-089).
app.use("/api/v1/public/whatsapp-rates", publicRatesRoutes);
// Public web-chat channel (T-042) — unauthenticated widget in/poll; rate
// limited per IP so a widget can't flood the inbox.
const webchatLimiter = redisRateLimit({
  name: "public-webchat",
  windowMs: 60 * 1000,
  max: 120,
});
app.use("/api/v1/public/webchat", webchatLimiter, publicWebchatRoutes);
// Customer links to quotations: 60 requests per IP per minute.
app.use("/api/v1/public/quotations", redisRateLimit({ name: "public-quotations", windowMs: 60 * 1000, max: 60 }), publicQuotationsRouter);
app.use("/api/v1/public", publicProposalRoutes);
app.use("/api/v1/partner/whitelabel", whitelabelRoutes);
app.use("/api/v1/partner/review-requests", partnerReviewRequestsRoutes);
app.use("/api/v1/partner", partnerRoutes);
app.use("/api/v1/flow-templates", flowTemplatesRoutes);
app.use("/api/v1/retention", retentionRoutes);
app.use("/api/v1/audit-logs", auditLogsRoutes);
app.use("/api/v1/knowledge-base", knowledgeBaseRoutes);
app.use("/api/v1/help-center", helpCenterRoutes);
app.use("/api/v1/teams", teamsRoutes);
app.use("/api/v1/custom-roles", customRolesRoutes);
app.use("/api/v1/platform-staff", platformStaffRoutes);
app.use("/api/v1/admin/platform-operations", platformOperationsRoutes);
app.use("/api/v1/admin/support-tickets", adminSupportTicketsRoutes);
app.use("/api/v1/notifications", notificationsRoutes);
app.use("/api/v1/user-features", userFeaturesRoutes);
app.use("/api/v1/search", searchRoutes);
app.use("/api/v1/partner-commissions", partnerCommissionsRoutes);
app.use("/api/v1/receptionist", receptionistRoutes);
app.use("/api/v1/ai-visibility", aiVisibilityRoutes);
app.use("/api/v1/nps", npsRoutes);
app.use("/api/v1/labels", labelsRoutes);
app.use("/api/v1/custom-attributes", customAttributesRoutes);
app.use("/api/v1/macros", macrosRoutes);
app.use("/api/v1/automation-rules", automationRulesRoutes);
app.use("/api/v1/business-hours", businessHoursRoutes);
app.use("/api/v1/inbox-auto-reply", inboxAutoReplyRoutes);
app.use("/api/v1/auto-reminders", autoRemindersRoutes);
app.use("/api/v1/qr-codes", qrCodesRoutes);
app.use("/api/v1/contact-groups", contactGroupsRoutes);
app.use("/api/v1/media", mediaRoutes);
app.use("/api/v1/whatsapp-forms", whatsappFormsRoutes);
app.use("/api/v1/segments", segmentsRoutes);
app.use("/api/v1/chat-widgets", chatWidgetsRoutes);
app.use("/api/v1/kanban", kanbanRoutes);
app.use("/api/v1/sms", smsRoutes);
app.use("/api/v1/agent-tasks", agentTasksRoutes);
app.use("/api/v1/instagram", instagramRoutes);
app.use("/api/v1/facebook", facebookRoutes);
app.use("/api/v1/call-assistants", callAssistantsRoutes);
app.use("/api/v1/email-marketing", emailMarketingRoutes);
app.use("/api/v1/ai-usage", aiUsageRoutes);
app.use("/api/v1/ai-agents", aiAgentsRoutes);
app.use("/api/v1/onboarding", onboardingRoutes);
app.use("/api/v1/customer/account-profile", customerAccountProfileRoutes);
app.use("/api/v1/drip-sequences", dripSequencesRoutes);
app.use("/api/v1/meta-ads", metaAdsRoutes);
app.use("/api/v1/whatsapp-ads", whatsappAdsRoutes);
app.use("/api/v1/needs-attention", needsAttentionRoutes);
app.use("/api/v1/ad-plans", adPlansRoutes);
app.use("/api/v1/google-ads", googleAdsRoutes);
app.use("/api/v1/ads-oauth", adsOAuthRoutes);
app.use("/api/v1/devices", devicesRoutes);
app.use("/api/v1/compliance", complianceRoutes);
app.use("/api/v1/admin/compliance-escalations", complianceEscalationsRoutes);
app.use("/api/v1/wallet-risk", walletRiskRoutes);
app.use("/api/v1/admin/platform-monitor", platformMonitorRoutes);
app.use("/api/v1/whatsapp-notifications", whatsappNotificationsRoutes);
app.use("/api/v1/agent-performance", agentPerformanceRoutes);
app.use("/api/v1/workforce", workforceRoutes);
app.use("/api/v1/follow-up-tasks", followUpTasksRoutes);
app.use("/api/v1/customer/wallets", customerWalletsRoutes);
app.use("/api/public/v1", publicApiRoutes);

app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: {
      code: "NOT_FOUND",
      message: `Route ${req.method} ${req.originalUrl} not found`,
    },
  });
});

app.use(errorHandler);

let server: ReturnType<Express["listen"]> | null = null;
let shuttingDown = false;

async function startWorkers(): Promise<void> {
  startWhatsAppCallWorker();
  await startCampaignWorker();
  await startAppointmentWorker();
  startBusinessWhatsAppAlertWorker();
  await startFlowWorker();
  await startFlowTimeTriggerWorker();
  await startReminderWorker();
  await startSlaWorker();
  await startSocialPublishWorker();
  await startNativeAiReplyWorker();
  await startCommentAutomationWorker();
  await startSocialCommentAutomationWorker();
  await startYouTubeLiveChatWorker();
  await startTelegramWorker();
  await startSmsScheduleWorker();
  await startEmailMarketingWorker();
  await startWebhookWorker();
  await startLeadFollowUpWorker();
  await startWabaTokenExpiryWorker();
  await startKnowledgeBaseEmbeddingWorker();
  await startWalletReconciliationWorker();
  startPartnerWalletTopUpWorker();
  await startComplianceEscalationWorker();
  await startWalletAlertsWorker();
  await startAutoRechargeWorker();
  await startDripWorker();
  await startLeadAutoScoreWorker();
  await startMetaLeadSyncWorker();
  await startWalletRiskWorker();
  await startPlatformMonitorWorker();
  startCustomerHealthWorker();
  startContactRetentionWorker();
  await startDomainHealthWorker();
  await startAnalyticsReportWorker();
  await startSearchIndexWorker();
  await startDemoExpiryWorker();
  await startAiVisibilityWorker();
  await startTemplateStatusSyncWorker();
  await startSheetRowSendWorker();
  await startIntegrationSyncWorker();
  await startLeadSourceWorker();
  startChatPaymentSyncWorker();
  startPartnerAndroidBuildWorker();
}

async function stopWorkers(): Promise<void> {
  stopPartnerAndroidBuildWorker();
  stopWhatsAppCallWorker();
  stopSheetRowSendWorker();
  stopIntegrationSyncWorker();
  stopLeadSourceWorker();
  stopCampaignWorker();
  stopAppointmentWorker();
  stopFlowWorker();
  stopSlaWorker();
  stopSocialPublishWorker();
  stopNativeAiReplyWorker();
  stopCommentAutomationWorker();
  await stopSocialCommentAutomationWorker();
  await stopYouTubeLiveChatWorker();
  await stopTelegramWorker();
  stopSmsScheduleWorker();
  stopEmailMarketingWorker();
  stopWebhookWorker();
  stopLeadFollowUpWorker();
  stopWabaTokenExpiryWorker();
  stopKnowledgeBaseEmbeddingWorker();
  stopWalletReconciliationWorker();
  stopPartnerWalletTopUpWorker();
  stopComplianceEscalationWorker();
  stopWalletAlertsWorker();
  stopAutoRechargeWorker();
  stopDripWorker();
  stopLeadAutoScoreWorker();
  stopMetaLeadSyncWorker();
  stopWalletRiskWorker();
  stopPlatformMonitorWorker();
  stopCustomerHealthWorker();
  stopContactRetentionWorker();
  stopDomainHealthWorker();
  stopAnalyticsReportWorker();
  stopSearchIndexWorker();
  stopDemoExpiryWorker();
  stopAiVisibilityWorker();
  stopTemplateStatusSyncWorker();
}

if (START_HTTP) {
  void startPlatformAppKeySync();
  // An explicit bind host keeps an isolated local review on loopback. Omitting
  // it preserves the existing deployment listener behavior.
  const onListening = () => {
    logger.info(
      {
        port: PORT,
        mode: APP_MODE,
        nodeEnv: process.env.NODE_ENV,
      },
      "🚀 Nexadly API started",
    );

    logger.info(
      { url: `http://localhost:${PORT}/api/v1/health` },
      "Health endpoint",
    );
    logger.info(
      { url: `http://localhost:${PORT}/api/v1/ready` },
      "Readiness endpoint",
    );
    logger.info(
      { url: `http://localhost:${PORT}/webhooks/whatsapp` },
      "Webhook endpoint",
    );
    logger.info(
      { routes: "/api/v1/auth/{signup,login,refresh,logout,me}" },
      "Auth routes",
    );
    logger.info({ routes: "/api/v1/tenants (SuperAdmin)" }, "Tenant routes");
    logger.info({ routes: "/api/v1/contacts" }, "Contact routes");
    logger.info({ routes: "/api/v1/campaigns" }, "Campaign routes");
    logger.info({ routes: "/api/v1/ai/copy" }, "AI routes");
    logger.info(
      { url: `ws://localhost:${PORT}/realtime` },
      "Realtime WebSocket",
    );
  };
  server = process.env.API_BIND_HOST
    ? app.listen(Number(PORT), process.env.API_BIND_HOST, onListening)
    : app.listen(PORT, onListening);
  // Attach Socket.io once the HTTP server is bound. attachRealtime is
  // idempotent — calling it again is a no-op.
  void attachRealtime(server!);
}

if (START_WORKERS) {
  // Saved app keys must be in place before a worker reads them.
  void startPlatformAppKeySync().then(startWorkers);
  if (!START_HTTP) {
    logger.info({ mode: APP_MODE }, "⚙️ Nexadly worker process started");
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "[shutdown] received signal");
  stopPlatformAppKeySync();
  await stopWorkers();

  await new Promise<void>((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
  });

  await closeRealtime();
  await closeQueues();
  await Promise.allSettled([prisma.$disconnect(), closeRedis()]);
  process.exit(0);
}

process.on("unhandledRejection", (reason) => {
  logger.error({ reason }, "Unhandled Rejection");
  captureException(
    reason instanceof Error ? reason : new Error(String(reason)),
    {
      source: "unhandledRejection",
    },
  );
});
process.on("uncaughtException", (error) => {
  logger.error({ error }, "Uncaught Exception");
  captureException(error, { source: "uncaughtException" });
  process.exit(1);
});
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

export default app;
