-- CreateEnum
CREATE TYPE "TenantType" AS ENUM ('DIRECT', 'WHITE_LABEL', 'BUSINESS');

-- CreateEnum
CREATE TYPE "PartnerModel" AS ENUM ('RESELLER', 'BRING_YOUR_OWN_META', 'HYBRID');

-- CreateEnum
CREATE TYPE "ProviderOwnership" AS ENUM ('NEXAFLOW_OWNED', 'PARTNER_OWNED', 'CUSTOMER_OWNED');

-- CreateEnum
CREATE TYPE "CreditSource" AS ENUM ('CUSTOMER_WALLET', 'PARTNER_WALLET', 'PARTNER_CREDIT_LINE', 'CUSTOMER_CREDIT_LINE');

-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DELETED');

-- CreateEnum
CREATE TYPE "DomainPortalType" AS ENUM ('PARTNER', 'CUSTOMER', 'DEMO', 'API', 'TRACKING');

-- CreateEnum
CREATE TYPE "DomainDnsStatus" AS ENUM ('PENDING', 'CNAME_FOUND', 'TXT_VERIFIED', 'FAILED');

-- CreateEnum
CREATE TYPE "DomainSslStatus" AS ENUM ('PENDING', 'ACTIVE', 'FAILED');

-- CreateEnum
CREATE TYPE "DomainStatus" AS ENUM ('PENDING_DNS', 'DNS_FOUND', 'TXT_VERIFIED', 'SSL_PENDING', 'SSL_ACTIVE', 'LIVE', 'FAILED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "ProductCategory" AS ENUM ('CORE', 'AI', 'AUTOMATION', 'BILLING', 'INTEGRATION', 'SUPPORT', 'DEVELOPER', 'COMPLIANCE', 'MARKETING');

-- CreateEnum
CREATE TYPE "ProductAccessSource" AS ENUM ('GLOBAL', 'SUPER_ADMIN', 'PARTNER', 'PLAN', 'LEGACY');

-- CreateEnum
CREATE TYPE "WhatsAppProviderKey" AS ENUM ('META', 'GUPSHUP', 'DIALOG_360', 'TWILIO', 'HAPTIK');

-- CreateEnum
CREATE TYPE "WhatsAppUsageCategory" AS ENUM ('MARKETING', 'UTILITY', 'AUTHENTICATION', 'SERVICE');

-- CreateEnum
CREATE TYPE "UsageEventKind" AS ENUM ('WHATSAPP_MESSAGE', 'AI_CALL');

-- CreateEnum
CREATE TYPE "UsageEventStatus" AS ENUM ('QUOTED', 'AUTHORIZED', 'DEBITED', 'BLOCKED', 'FAILED');

-- CreateEnum
CREATE TYPE "WhatsAppSendKind" AS ENUM ('TEXT', 'TEMPLATE');

-- CreateEnum
CREATE TYPE "ProviderIncidentStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RECOVERING', 'RESOLVED');

-- CreateEnum
CREATE TYPE "ProviderIncidentSeverity" AS ENUM ('WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ProviderRecoveryAction" AS ENUM ('RECHECK', 'PROMOTE_FALLBACK', 'DISABLE_ROUTE', 'MANUAL_RESOLVE', 'AUTO_RECOVERY');

-- CreateEnum
CREATE TYPE "TextDirection" AS ENUM ('LTR', 'RTL');

-- CreateEnum
CREATE TYPE "TranslationJobStatus" AS ENUM ('PENDING', 'RUNNING', 'PREVIEW_READY', 'APPROVED', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "TranslationSourceType" AS ENUM ('TEMPLATE', 'CAMPAIGN', 'CHATBOT_FLOW', 'LANDING_PAGE', 'INBOX_MESSAGE', 'KNOWLEDGE_BASE', 'PORTAL_KEY');

-- CreateEnum
CREATE TYPE "WhiteLabelRemediationStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('SUPER_ADMIN', 'WHITE_LABEL_ADMIN', 'BUSINESS_ADMIN', 'TEAM_LEAD', 'AGENT');

-- CreateEnum
CREATE TYPE "PartnerRole" AS ENUM ('OWNER', 'ADMIN', 'STAFF');

-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('OWNER', 'OPERATIONS', 'FINANCE', 'SUPPORT', 'AUDITOR');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'PENDING_EMAIL_VERIFICATION', 'SUSPENDED', 'DELETED');

-- CreateEnum
CREATE TYPE "TwoFactorMethod" AS ENUM ('TOTP', 'EMAIL');

-- CreateEnum
CREATE TYPE "WhatsAppNotificationEventType" AS ENUM ('LOGIN_ALERT', 'INBOUND_REPLY', 'REPORT_READY');

-- CreateEnum
CREATE TYPE "WhatsAppNotificationDeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "PlatformOperationType" AS ENUM ('BACKUP', 'RESTORE', 'DR_DRILL', 'DEPLOY');

-- CreateEnum
CREATE TYPE "PlatformOperationMode" AS ENUM ('DRY_RUN', 'LIVE');

-- CreateEnum
CREATE TYPE "PlatformOperationStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'DISPATCHING', 'DISPATCHED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LifecycleStage" AS ENUM ('LEAD', 'PROSPECT', 'CUSTOMER', 'REPEAT_CUSTOMER', 'VIP', 'CHURNED');

-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'QUALIFIED', 'NEGOTIATION', 'PROPOSAL_SENT', 'NEGOTIATION_FAILED', 'CLOSED_WON', 'CLOSED_LOST');

-- CreateEnum
CREATE TYPE "LeadFollowUpStatus" AS ENUM ('RECOMMENDED', 'SCHEDULED', 'SENT', 'DISMISSED', 'FAILED');

-- CreateEnum
CREATE TYPE "FollowUpTaskStatus" AS ENUM ('PENDING', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NumberMigrationStatus" AS ENUM ('PENDING_ELIGIBILITY', 'ELIGIBLE', 'NOT_ELIGIBLE', 'OTP_REQUESTED', 'OTP_VERIFIED', 'MIGRATING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MessageDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "MessageStatus" AS ENUM ('PENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED');

-- CreateEnum
CREATE TYPE "ConversationChannel" AS ENUM ('WHATSAPP', 'INSTAGRAM', 'FACEBOOK', 'WEBCHAT');

-- CreateEnum
CREATE TYPE "TemplateStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'FLAGGED');

-- CreateEnum
CREATE TYPE "CampaignType" AS ENUM ('BROADCAST', 'REVIEW_REQUEST', 'SCHEDULED', 'TRIGGERED', 'A_B_TEST');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "FlowNodeType" AS ENUM ('START', 'MESSAGE', 'CONDITION', 'ACTION', 'WEBHOOK', 'DELAY', 'END');

-- CreateEnum
CREATE TYPE "WebhookEvent" AS ENUM ('MESSAGE_SENT', 'MESSAGE_RECEIVED', 'LEAD_CREATED', 'CONTACT_TAGGED', 'CAMPAIGN_COMPLETED', 'CONVERSATION_ASSIGNED', 'APPOINTMENT_BOOKED', 'TOKEN_EXPIRING', 'FORM_SUBMITTED');

-- CreateEnum
CREATE TYPE "PlanName" AS ENUM ('STARTER', 'GROWTH', 'PRO', 'ENTERPRISE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'PAST_DUE', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "WalletStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "WalletBillingMode" AS ENUM ('PREPAID', 'POSTPAID');

-- CreateEnum
CREATE TYPE "WalletType" AS ENUM ('WHATSAPP_USAGE', 'AI_CREDIT', 'PARTNER_CREDIT');

-- CreateEnum
CREATE TYPE "WalletTransactionType" AS ENUM ('CREDIT_ALLOCATION', 'CREDIT_REVERSAL', 'MANUAL_ADJUSTMENT', 'TRANSFER_IN', 'TRANSFER_OUT', 'MESSAGE_DEBIT', 'AI_DEBIT', 'WORKFLOW_DEBIT', 'EXPIRY', 'AUTO_RECHARGE');

-- CreateEnum
CREATE TYPE "WalletTransactionDirection" AS ENUM ('CREDIT', 'DEBIT');

-- CreateEnum
CREATE TYPE "PaymentGateway" AS ENUM ('RAZORPAY', 'STRIPE');

-- CreateEnum
CREATE TYPE "PaymentOrderStatus" AS ENUM ('CREATED', 'PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "PaymentWebhookSignatureStatus" AS ENUM ('VALID', 'INVALID', 'MISSING');

-- CreateEnum
CREATE TYPE "CreditLineStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "RechargeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "WalletRiskTier" AS ENUM ('OK', 'WATCH', 'URGENT', 'CRITICAL');

-- CreateEnum
CREATE TYPE "WalletRiskAction" AS ENUM ('NONE', 'RECHARGE', 'ENABLE_AUTO_RECHARGE', 'THROTTLE_CAMPAIGNS', 'SWITCH_TO_POSTPAID', 'UPGRADE_PLAN');

-- CreateEnum
CREATE TYPE "KnowledgeBaseCategory" AS ENUM ('FAQ', 'SERVICE', 'PRODUCT', 'POLICY', 'HOURS', 'LOCATION', 'OTHER');

-- CreateEnum
CREATE TYPE "KnowledgeBaseStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AiAgentStatus" AS ENUM ('DRAFT', 'ACTIVE', 'DISABLED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AiAgentFallback" AS ENUM ('ESCALATE_TO_HUMAN', 'SEND_TEMPLATE', 'SILENT');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "FlowRunStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED', 'ABORTED', 'WAITING');

-- CreateEnum
CREATE TYPE "ComplianceScope" AS ENUM ('CAMPAIGN', 'DRIP_STEP', 'TEMPLATE', 'REPLY');

-- CreateEnum
CREATE TYPE "ComplianceVerdict" AS ENUM ('PASS', 'REVIEW', 'BLOCK');

-- CreateEnum
CREATE TYPE "ComplianceMode" AS ENUM ('MANUAL', 'ASSISTED', 'AUTOPILOT');

-- CreateEnum
CREATE TYPE "ComplianceEscalationStage" AS ENUM ('NONE', 'WARN', 'THROTTLE', 'BLOCK', 'SUSPEND');

-- CreateEnum
CREATE TYPE "AnalyticsReportScope" AS ENUM ('PLATFORM', 'TENANT');

-- CreateEnum
CREATE TYPE "AnalyticsReportFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "AnalyticsReportFormat" AS ENUM ('CSV', 'PDF');

-- CreateEnum
CREATE TYPE "AnalyticsReportStatus" AS ENUM ('SENT', 'FAILED', 'NEVER_RUN');

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('ANDROID', 'IOS', 'WEB');

-- CreateEnum
CREATE TYPE "SupportTicketStatus" AS ENUM ('NEW', 'OPEN', 'PENDING_CUSTOMER', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "SupportTicketPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "SupportTicketSenderType" AS ENUM ('CUSTOMER', 'PARTNER', 'SYSTEM');

-- CreateEnum
CREATE TYPE "DripSequenceStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DripSequenceTrigger" AS ENUM ('MANUAL', 'CONTACT_CREATED', 'TAG_ADDED');

-- CreateEnum
CREATE TYPE "DripEnrollmentStatus" AS ENUM ('RUNNING', 'COMPLETED', 'CANCELLED', 'FAILED');

-- CreateEnum
CREATE TYPE "MetaAudienceStatus" AS ENUM ('CREATING', 'READY', 'REFRESHING', 'FAILED');

-- CreateEnum
CREATE TYPE "AdsOAuthProvider" AS ENUM ('META_ADS', 'GOOGLE_ADS');

-- CreateEnum
CREATE TYPE "PlatformActionStatus" AS ENUM ('OPEN', 'ACKED', 'RESOLVED', 'DISMISSED', 'SNOOZED');

-- CreateEnum
CREATE TYPE "PlatformActionSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "PlatformActionCode" AS ENUM ('WALLET_RISK_CRITICAL', 'WALLET_RISK_URGENT', 'COMPLIANCE_BLOCK_SPIKE', 'PROVIDER_HEALTH_DEGRADED', 'WEBHOOK_FAILURE_SPIKE', 'AI_USAGE_SPIKE', 'CHURN_RISK', 'ONBOARDING_STALLED', 'DOMAIN_HEALTH_DEGRADED', 'CREDIT_LINE_OVERDUE', 'WABA_QUALITY_DEGRADED', 'TEMPLATE_REJECTION_RATE', 'SUSPICIOUS_BULK_SEND', 'COMPLIANCE_ESCALATION_SUSPEND_PENDING', 'PROVIDER_ROUTE_UNHEALTHY');

-- CreateEnum
CREATE TYPE "CustomerHealthTier" AS ENUM ('THRIVING', 'HEALTHY', 'AT_RISK', 'CHURNING');

-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('DRAFT', 'SENT', 'ACCEPTED', 'DECLINED');

-- CreateEnum
CREATE TYPE "RetentionTier" AS ENUM ('ACTIVE', 'COOLING', 'DORMANT', 'LOST');

-- CreateEnum
CREATE TYPE "RetentionMode" AS ENUM ('MANUAL', 'ASSISTED', 'AUTOPILOT');

-- CreateEnum
CREATE TYPE "DomainHealthOutcome" AS ENUM ('OK', 'DNS_DRIFT', 'SSL_FAILED', 'UNREACHABLE');

-- CreateEnum
CREATE TYPE "SecretScope" AS ENUM ('PLATFORM', 'PARTNER', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "SecretProvider" AS ENUM ('META', 'GOOGLE_BUSINESS_PROFILE', 'OPENAI', 'ANTHROPIC', 'GEMINI', 'DEEPSEEK', 'GROK', 'REPLICATE', 'RAZORPAY', 'STRIPE', 'PAYPAL', 'PAYU', 'SMTP', 'CUSTOM');

-- CreateEnum
CREATE TYPE "SecretStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "AiProviderKey" AS ENUM ('OPENAI', 'ANTHROPIC', 'GEMINI', 'DEEPSEEK', 'GROK', 'REPLICATE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "AiProviderKind" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'VOICE', 'EMBEDDING');

-- CreateEnum
CREATE TYPE "AiProviderStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "LandingPageStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "IntegrationProvider" AS ENUM ('SHOPIFY', 'WOOCOMMERCE', 'SHIPROCKET', 'GOOGLE_SHEETS', 'GOOGLE_CALENDAR', 'ZAPIER', 'MAKE', 'N8N', 'PAYPAL', 'PAYU', 'HUBSPOT', 'ZOHO_CRM', 'CUSTOM_WEBHOOK');

-- CreateEnum
CREATE TYPE "IntegrationStatus" AS ENUM ('CONNECTED', 'DISABLED', 'ERROR');

-- CreateEnum
CREATE TYPE "IntegrationSyncRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "CallDirection" AS ENUM ('INBOUND', 'OUTBOUND');

-- CreateEnum
CREATE TYPE "CallStatus" AS ENUM ('QUEUED', 'RINGING', 'IN_PROGRESS', 'COMPLETED', 'MISSED', 'FAILED', 'BUSY', 'NO_ANSWER', 'VOICEMAIL', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VirtualNumberStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'RELEASED');

-- CreateEnum
CREATE TYPE "CmsContentType" AS ENUM ('PAGE', 'BLOG', 'FAQ', 'TESTIMONIAL', 'LEGAL', 'SEO_META');

-- CreateEnum
CREATE TYPE "CmsContentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ManagedServiceInterval" AS ENUM ('ONE_TIME', 'MONTHLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "ManagedServiceStatus" AS ENUM ('REQUESTED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PricingScope" AS ENUM ('PARTNER', 'SELF');

-- CreateEnum
CREATE TYPE "PartnerSettlementStatus" AS ENUM ('DRAFT', 'APPROVED', 'PROCESSING', 'PAID', 'RECONCILED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SocialPlatform" AS ENUM ('FACEBOOK', 'INSTAGRAM', 'LINKEDIN', 'X', 'YOUTUBE', 'TIKTOK');

-- CreateEnum
CREATE TYPE "SocialAccountStatus" AS ENUM ('CONNECTED', 'DISCONNECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "SocialPostStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "CatalogStatus" AS ENUM ('DRAFT', 'CONNECTED', 'ERROR');

-- CreateEnum
CREATE TYPE "ProductAvailability" AS ENUM ('IN_STOCK', 'OUT_OF_STOCK', 'PREORDER');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PLACED', 'CONFIRMED', 'PAID', 'SHIPPED', 'CANCELLED');

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "TenantType" NOT NULL DEFAULT 'DIRECT',
    "status" "TenantStatus" NOT NULL DEFAULT 'ACTIVE',
    "domain" TEXT,
    "parentTenantId" TEXT,
    "partnerModel" "PartnerModel",
    "partnerMarginEnabled" BOOLEAN NOT NULL DEFAULT false,
    "partnerCommissionPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "providerOwnership" "ProviderOwnership" NOT NULL DEFAULT 'NEXAFLOW_OWNED',
    "creditSource" "CreditSource" NOT NULL DEFAULT 'CUSTOMER_WALLET',
    "logoUrl" TEXT,
    "faviconUrl" TEXT,
    "brandColors" TEXT,
    "customCss" TEXT,
    "customFont" TEXT,
    "website" TEXT,
    "industry" TEXT,
    "referralSource" TEXT,
    "businessCountry" TEXT,
    "onboardingProfileAt" TIMESTAMP(3),
    "metaBusinessId" TEXT,
    "wabaId" TEXT,
    "wabaPhoneNumber" TEXT,
    "wabaAccessToken" TEXT,
    "wabaTokenExpiresAt" TIMESTAMP(3),
    "wabaTokenExpiryWarnedAt" TIMESTAMP(3),
    "wabaDisplayPhoneNumber" TEXT,
    "wabaQualityRating" TEXT,
    "wabaMessagingLimitTier" TEXT,
    "wabaAccountStatus" TEXT,
    "wabaLastSyncedAt" TIMESTAMP(3),
    "wabaLastSyncError" TEXT,
    "wabaBusinessName" TEXT,
    "wabaBusinessVertical" TEXT,
    "wabaBusinessAbout" TEXT,
    "wabaBusinessProfileSyncedAt" TIMESTAMP(3),
    "emailProvider" TEXT,
    "emailFromAddress" TEXT,
    "emailConfig" TEXT,
    "messageQuotaPerMonth" INTEGER NOT NULL DEFAULT 1000000,
    "contactLimit" INTEGER NOT NULL DEFAULT 1000,
    "agentLimit" INTEGER NOT NULL DEFAULT 5,
    "aiCreditsPerMonth" INTEGER NOT NULL DEFAULT 1000,
    "campaignLimit" INTEGER NOT NULL DEFAULT 100,
    "featuresEnabled" TEXT,
    "aiAgentAutoReply" BOOLEAN NOT NULL DEFAULT false,
    "receptionistConfig" JSONB,
    "missedCallConfig" JSONB,
    "partnerMenuConfig" JSONB,
    "complianceMode" JSONB,
    "emailFromName" TEXT,
    "emailDomainVerifiedAt" TIMESTAMP(3),
    "emailDomainLastError" TEXT,
    "slaMinutes" INTEGER NOT NULL DEFAULT 30,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WabaNumber" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "displayPhoneNumber" TEXT,
    "label" TEXT,
    "wabaId" TEXT,
    "accessToken" TEXT,
    "qualityRating" TEXT,
    "messagingLimitTier" TEXT,
    "accountStatus" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WabaNumber_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "ProductCategory" NOT NULL DEFAULT 'CORE',
    "description" TEXT,
    "routeHref" TEXT,
    "featureKey" TEXT,
    "icon" TEXT,
    "isGlobalEnabled" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 1000,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductAddOn" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priceInPaisa" INTEGER NOT NULL DEFAULT 0,
    "billingCycle" TEXT NOT NULL DEFAULT 'monthly',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductAddOn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerProductAccess" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "limits" JSONB,
    "source" "ProductAccessSource" NOT NULL DEFAULT 'SUPER_ADMIN',
    "expiresAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerProductAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerProductAccess" (
    "id" TEXT NOT NULL,
    "customerTenantId" TEXT NOT NULL,
    "partnerTenantId" TEXT,
    "productId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "limits" JSONB,
    "source" "ProductAccessSource" NOT NULL DEFAULT 'SUPER_ADMIN',
    "expiresAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerProductAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderHealthSample" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "providerKey" "WhatsAppProviderKey" NOT NULL,
    "phoneNumberId" TEXT,
    "kind" "WhatsAppSendKind" NOT NULL,
    "success" BOOLEAN NOT NULL,
    "statusCode" INTEGER,
    "errorCode" TEXT,
    "latencyMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProviderHealthSample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderIncident" (
    "id" TEXT NOT NULL,
    "openKey" TEXT,
    "tenantId" TEXT NOT NULL,
    "routeId" TEXT,
    "providerKey" "WhatsAppProviderKey" NOT NULL,
    "status" "ProviderIncidentStatus" NOT NULL DEFAULT 'OPEN',
    "severity" "ProviderIncidentSeverity" NOT NULL DEFAULT 'WARNING',
    "summary" TEXT NOT NULL,
    "snapshot" JSONB,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" TEXT,
    "acknowledgment" TEXT,
    "recoveryAction" "ProviderRecoveryAction",
    "recoveryNote" TEXT,
    "lastObservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProviderIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderRoute" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "providerKey" "WhatsAppProviderKey" NOT NULL,
    "phoneNumberId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "config" TEXT,
    "fallbackProviderKey" "WhatsAppProviderKey",
    "fallbackConfig" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProviderRoute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppRateTable" (
    "id" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL,
    "category" "WhatsAppUsageCategory" NOT NULL,
    "providerKey" "WhatsAppProviderKey" NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "baseCostMicros" BIGINT NOT NULL,
    "providerCostMicros" BIGINT NOT NULL DEFAULT 0,
    "taxBps" INTEGER NOT NULL DEFAULT 0,
    "gatewayFeeBps" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppRateTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerRateRule" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "customerTenantId" TEXT,
    "countryCode" TEXT,
    "category" "WhatsAppUsageCategory",
    "providerKey" "WhatsAppProviderKey",
    "markupBps" INTEGER NOT NULL DEFAULT 0,
    "fixedMarkupMicros" BIGINT NOT NULL DEFAULT 0,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerRateRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "partnerTenantId" TEXT,
    "kind" "UsageEventKind" NOT NULL,
    "status" "UsageEventStatus" NOT NULL DEFAULT 'QUOTED',
    "idempotencyKey" TEXT NOT NULL,
    "providerKey" "WhatsAppProviderKey",
    "countryCode" TEXT,
    "category" "WhatsAppUsageCategory",
    "units" INTEGER NOT NULL DEFAULT 1,
    "source" TEXT,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "contentHash" TEXT,
    "rateTableId" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "baseCostMicros" BIGINT NOT NULL DEFAULT 0,
    "providerCostMicros" BIGINT NOT NULL DEFAULT 0,
    "partnerMarkupBps" INTEGER NOT NULL DEFAULT 0,
    "partnerMarkupMicros" BIGINT NOT NULL DEFAULT 0,
    "taxBps" INTEGER NOT NULL DEFAULT 0,
    "gatewayFeeBps" INTEGER NOT NULL DEFAULT 0,
    "subtotalMicros" BIGINT NOT NULL DEFAULT 0,
    "taxMicros" BIGINT NOT NULL DEFAULT 0,
    "gatewayFeeMicros" BIGINT NOT NULL DEFAULT 0,
    "totalCostMicros" BIGINT NOT NULL DEFAULT 0,
    "walletCurrency" TEXT NOT NULL DEFAULT 'INR',
    "currencyRateMicros" BIGINT NOT NULL DEFAULT 1000000,
    "walletCostMicros" BIGINT NOT NULL DEFAULT 0,
    "walletDebitCredits" INTEGER NOT NULL DEFAULT 0,
    "aiFeature" TEXT,
    "metadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UsageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CurrencyRate" (
    "id" TEXT NOT NULL,
    "baseCurrency" TEXT NOT NULL,
    "quoteCurrency" TEXT NOT NULL,
    "rateMicros" BIGINT NOT NULL,
    "source" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CurrencyRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Currency" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "minorUnit" INTEGER NOT NULL DEFAULT 2,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isLaunchCurrency" BOOLEAN NOT NULL DEFAULT false,
    "displayOrder" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Currency_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "CustomerCurrencySetting" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'INR',
    "locale" TEXT NOT NULL DEFAULT 'en-IN',
    "showConvertedAmounts" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerCurrencySetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerCurrencySetting" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "defaultCurrencyCode" TEXT NOT NULL DEFAULT 'INR',
    "settlementCurrencyCode" TEXT NOT NULL DEFAULT 'INR',
    "allowedCurrencies" JSONB,
    "passThroughCustomerCurrency" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerCurrencySetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Language" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nativeName" TEXT NOT NULL,
    "direction" "TextDirection" NOT NULL DEFAULT 'LTR',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isLaunchLanguage" BOOLEAN NOT NULL DEFAULT false,
    "displayOrder" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Language_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "TranslationKey" (
    "id" TEXT NOT NULL,
    "namespace" TEXT NOT NULL DEFAULT 'common',
    "key" TEXT NOT NULL,
    "defaultText" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TranslationKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortalTranslation" (
    "id" TEXT NOT NULL,
    "translationKeyId" TEXT NOT NULL,
    "languageCode" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'published',
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortalTranslation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerLanguageSetting" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "languageCode" TEXT NOT NULL DEFAULT 'en',
    "locale" TEXT NOT NULL DEFAULT 'en-IN',
    "allowAutoTranslate" BOOLEAN NOT NULL DEFAULT true,
    "requireApprovalForSensitive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerLanguageSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerLanguageSetting" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "defaultLanguageCode" TEXT NOT NULL DEFAULT 'en',
    "allowedLanguages" JSONB,
    "allowCustomerOverride" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerLanguageSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TranslationJob" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sourceType" "TranslationSourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sourceLanguageCode" TEXT NOT NULL DEFAULT 'en',
    "targetLanguageCode" TEXT NOT NULL,
    "status" "TranslationJobStatus" NOT NULL DEFAULT 'PENDING',
    "previewJson" JSONB,
    "error" TEXT,
    "requestedByUserId" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TranslationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Domain" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "partnerTenantId" TEXT,
    "domain" TEXT NOT NULL,
    "portalType" "DomainPortalType" NOT NULL,
    "verificationToken" TEXT NOT NULL,
    "cnameHost" TEXT NOT NULL,
    "cnameValue" TEXT NOT NULL,
    "txtHost" TEXT NOT NULL,
    "txtValue" TEXT NOT NULL,
    "dnsStatus" "DomainDnsStatus" NOT NULL DEFAULT 'PENDING',
    "sslStatus" "DomainSslStatus" NOT NULL DEFAULT 'PENDING',
    "status" "DomainStatus" NOT NULL DEFAULT 'PENDING_DNS',
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "lastCheckedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Domain_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhiteLabelInfrastructureConfig" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "dnsProvider" TEXT NOT NULL DEFAULT 'CLOUDFLARE',
    "apiTokenEncrypted" TEXT,
    "zoneId" TEXT,
    "autoRemediation" BOOLEAN NOT NULL DEFAULT false,
    "emailSpfInclude" TEXT,
    "emailDkimSelector" TEXT,
    "emailDkimValue" TEXT,
    "emailDmarcPolicy" TEXT NOT NULL DEFAULT 'none',
    "lastTestedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhiteLabelInfrastructureConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhiteLabelRemediationRun" (
    "id" TEXT NOT NULL,
    "configId" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "domainId" TEXT,
    "status" "WhiteLabelRemediationStatus" NOT NULL DEFAULT 'RUNNING',
    "action" TEXT NOT NULL,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "WhiteLabelRemediationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TwoFactorRecoveryCode" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TwoFactorRecoveryCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "partnerRole" "PartnerRole",
    "platformRole" "PlatformRole",
    "status" "UserStatus" NOT NULL DEFAULT 'PENDING_EMAIL_VERIFICATION',
    "emailVerified" TIMESTAMP(3),
    "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,
    "twoFactorSecret" TEXT,
    "twoFactorMethod" "TwoFactorMethod" NOT NULL DEFAULT 'TOTP',
    "emailOtpCodeHash" TEXT,
    "emailOtpExpiresAt" TIMESTAMP(3),
    "emailOtpAttempts" INTEGER NOT NULL DEFAULT 0,
    "tenantId" TEXT,
    "assignedTeamId" TEXT,
    "agentWorkforceConfig" JSONB,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppNotificationPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "loginAlerts" BOOLEAN NOT NULL DEFAULT false,
    "inboundReplies" BOOLEAN NOT NULL DEFAULT false,
    "reportReady" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppNotificationPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformStaffPolicy" (
    "tenantId" TEXT NOT NULL,
    "maxSeats" INTEGER NOT NULL DEFAULT 10,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformStaffPolicy_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "PlatformOperationRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "type" "PlatformOperationType" NOT NULL,
    "mode" "PlatformOperationMode" NOT NULL DEFAULT 'DRY_RUN',
    "environment" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "targetVersion" TEXT,
    "backupRef" TEXT,
    "plan" JSONB NOT NULL,
    "result" JSONB,
    "status" "PlatformOperationStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "requestedByUserId" TEXT NOT NULL,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "externalRunId" TEXT,
    "completedAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformOperationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppNotificationDelivery" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "eventType" "WhatsAppNotificationEventType" NOT NULL,
    "referenceId" TEXT NOT NULL,
    "status" "WhatsAppNotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "metaMessageId" TEXT,
    "failureReason" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppNotificationDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserFeatureOverride" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "reason" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserFeatureOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "email" TEXT,
    "name" TEXT,
    "image" TEXT,
    "refreshToken" TEXT,
    "accessToken" TEXT,
    "expiresAt" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OAuthAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "allowAutoAssign" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailVerificationToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "avatar" TEXT,
    "tags" TEXT[],
    "customFields" TEXT,
    "optedOut" BOOLEAN NOT NULL DEFAULT false,
    "optedOutAt" TIMESTAMP(3),
    "whatsappReachable" BOOLEAN NOT NULL DEFAULT true,
    "whatsappUnreachableAt" TIMESTAMP(3),
    "whatsappUnreachableReason" TEXT,
    "lastInteractionAt" TIMESTAMP(3),
    "aiScore" DOUBLE PRECISION,
    "lifecycleStage" "LifecycleStage" NOT NULL DEFAULT 'LEAD',
    "source" TEXT,
    "channel" "ConversationChannel" NOT NULL DEFAULT 'WHATSAPP',
    "npsAskedAt" TIMESTAMP(3),
    "mergedIntoId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NpsResponse" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "category" TEXT NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NpsResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
    "value" DOUBLE PRECISION,
    "probability" DOUBLE PRECISION,
    "assigneeId" TEXT,
    "teamId" TEXT,
    "followUpStatus" "LeadFollowUpStatus",
    "followUpPriority" TEXT,
    "followUpMessage" TEXT,
    "followUpReason" TEXT,
    "followUpDueAt" TIMESTAMP(3),
    "followUpRecommendedAt" TIMESTAMP(3),
    "followUpSentAt" TIMESTAMP(3),
    "followUpLastError" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedWonAt" TIMESTAMP(3),
    "metaLeadId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FollowUpTask" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" VARCHAR(280) NOT NULL,
    "notes" TEXT,
    "status" "FollowUpTaskStatus" NOT NULL DEFAULT 'PENDING',
    "dueAt" TIMESTAMP(3) NOT NULL,
    "assigneeId" TEXT NOT NULL,
    "createdById" TEXT,
    "contactId" TEXT,
    "conversationId" TEXT,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUpTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NumberMigration" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "targetWabaId" TEXT,
    "status" "NumberMigrationStatus" NOT NULL DEFAULT 'PENDING_ELIGIBILITY',
    "statusReason" TEXT,
    "eligibilityCheckedAt" TIMESTAMP(3),
    "otpRequestedAt" TIMESTAMP(3),
    "otpVerifiedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "webhookUpdatedAt" TIMESTAMP(3),
    "templatesSyncedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NumberMigration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "channel" "ConversationChannel" NOT NULL DEFAULT 'WHATSAPP',
    "channelUserId" TEXT,
    "teamId" TEXT,
    "agentId" TEXT,
    "wabaNumberId" TEXT,
    "lastMessageAt" TIMESTAMP(3),
    "lastInboundAt" TIMESTAMP(3),
    "lastOutboundAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "labels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "customFields" TEXT,
    "slaBreachedAt" TIMESTAMP(3),
    "firstResponseSeconds" INTEGER,
    "snoozedUntil" TIMESTAMP(3),
    "ctwaClid" TEXT,
    "adSourceId" TEXT,
    "adSourceType" TEXT,
    "adSourceUrl" TEXT,
    "adHeadline" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "campaignId" TEXT,
    "direction" "MessageDirection" NOT NULL,
    "status" "MessageStatus" NOT NULL DEFAULT 'PENDING',
    "content" TEXT NOT NULL,
    "mediaUrl" TEXT,
    "mediaType" TEXT,
    "reactions" JSONB,
    "templateId" TEXT,
    "metaMessageId" TEXT,
    "replyToId" TEXT,
    "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "aiModel" TEXT,
    "readAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "metaTemplateId" TEXT,
    "category" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'en',
    "templateType" TEXT DEFAULT 'CUSTOM',
    "catalogFormat" TEXT,
    "headerType" TEXT DEFAULT 'NONE',
    "headerText" TEXT,
    "headerMediaUrl" TEXT,
    "bodyText" TEXT NOT NULL,
    "footerText" TEXT,
    "buttons" JSONB,
    "carousel" JSONB,
    "samples" JSONB,
    "status" "TemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "approvalReason" TEXT,
    "variants" TEXT[],
    "aiScoreApprovalChance" DOUBLE PRECISION,
    "messageCount" INTEGER NOT NULL DEFAULT 0,
    "successRate" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Campaign" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" "CampaignType" NOT NULL,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "templateId" TEXT NOT NULL,
    "targetContacts" TEXT NOT NULL,
    "excludedContacts" TEXT,
    "scheduledFor" TIMESTAMP(3),
    "runEvery" TEXT,
    "variantId" TEXT,
    "abTestGroupId" TEXT,
    "abAllocationPercent" INTEGER,
    "abWinner" BOOLEAN NOT NULL DEFAULT false,
    "abWinnerMetric" TEXT,
    "abWinnerSelectedAt" TIMESTAMP(3),
    "totalContacts" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "deliveredCount" INTEGER NOT NULL DEFAULT 0,
    "readCount" INTEGER NOT NULL DEFAULT 0,
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "conversionCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "nextRetryAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Campaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatbotFlow" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "timeoutMinutes" INTEGER NOT NULL DEFAULT 5,
    "fallbackMessage" TEXT,
    "trigger" TEXT NOT NULL,
    "triggerKeywords" TEXT[],
    "nodes" TEXT NOT NULL,
    "edges" TEXT,
    "aiIntentEnabled" BOOLEAN NOT NULL DEFAULT false,
    "aiIntentModels" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatbotFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Webhook" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "events" "WebhookEvent"[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "secret" TEXT NOT NULL,
    "retryAttempts" INTEGER NOT NULL DEFAULT 3,
    "retryDelay" INTEGER NOT NULL DEFAULT 300,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Webhook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookLog" (
    "id" TEXT NOT NULL,
    "webhookId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "statusCode" INTEGER,
    "response" TEXT,
    "error" TEXT,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "nextRetryAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "name" "PlanName" NOT NULL,
    "displayName" TEXT NOT NULL,
    "description" TEXT,
    "priceInPaisa" INTEGER NOT NULL,
    "billingCycle" TEXT NOT NULL,
    "messageQuota" INTEGER NOT NULL,
    "contactLimit" INTEGER NOT NULL,
    "agentLimit" INTEGER NOT NULL,
    "aiCreditsPerMonth" INTEGER NOT NULL,
    "campaignLimit" INTEGER NOT NULL,
    "connectedNumberLimit" INTEGER,
    "chatbotEnabled" BOOLEAN NOT NULL DEFAULT false,
    "adsIntegrationEnabled" BOOLEAN NOT NULL DEFAULT false,
    "creativeStudioEnabled" BOOLEAN NOT NULL DEFAULT false,
    "apiAccessEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Wallet" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" "WalletType" NOT NULL DEFAULT 'WHATSAPP_USAGE',
    "status" "WalletStatus" NOT NULL DEFAULT 'ACTIVE',
    "billingMode" "WalletBillingMode" NOT NULL DEFAULT 'PREPAID',
    "balanceCredits" INTEGER NOT NULL DEFAULT 0,
    "reservedCredits" INTEGER NOT NULL DEFAULT 0,
    "creditLimit" INTEGER NOT NULL DEFAULT 0,
    "lowBalanceThreshold" INTEGER NOT NULL DEFAULT 100,
    "autoRechargeEnabled" BOOLEAN NOT NULL DEFAULT false,
    "autoRechargeAmountCredits" INTEGER NOT NULL DEFAULT 0,
    "autoRechargePaymentMethodToken" TEXT,
    "autoRechargePaymentProvider" TEXT,
    "autoRechargeCustomerId" TEXT,
    "autoRechargeBillingEmail" TEXT,
    "autoRechargeBillingContact" TEXT,
    "lastAutoRechargeAt" TIMESTAMP(3),
    "lastAutoRechargeError" TEXT,
    "zeroBalanceSince" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentOrder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "walletType" "WalletType" NOT NULL DEFAULT 'WHATSAPP_USAGE',
    "gateway" "PaymentGateway" NOT NULL,
    "amount" INTEGER NOT NULL,
    "walletCreditAmount" INTEGER,
    "discountAmount" INTEGER NOT NULL DEFAULT 0,
    "couponId" TEXT,
    "couponCode" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "PaymentOrderStatus" NOT NULL DEFAULT 'CREATED',
    "gatewayOrderId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "ledgerTransactionId" TEXT,
    "failureReason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "PaymentOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentWebhookLog" (
    "id" TEXT NOT NULL,
    "gateway" "PaymentGateway" NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "signatureStatus" "PaymentWebhookSignatureStatus" NOT NULL,
    "paymentOrderId" TEXT,
    "rawPayload" TEXT NOT NULL,
    "duplicate" BOOLEAN NOT NULL DEFAULT false,
    "processingError" TEXT,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentWebhookLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditLine" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "limitCredits" INTEGER NOT NULL,
    "status" "CreditLineStatus" NOT NULL DEFAULT 'ACTIVE',
    "dueDate" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "notes" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "suspendedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RechargeRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" "RechargeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "walletType" "WalletType" NOT NULL DEFAULT 'WHATSAPP_USAGE',
    "proofUrl" TEXT,
    "reference" TEXT,
    "customerNote" TEXT,
    "adminNotes" TEXT,
    "createdByUserId" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "ledgerTransactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RechargeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletRiskAssessment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "balanceCredits" INTEGER NOT NULL,
    "lowBalanceThreshold" INTEGER NOT NULL,
    "dailyBurnAvg" DOUBLE PRECISION NOT NULL,
    "dailyBurnP90" DOUBLE PRECISION NOT NULL,
    "daysToLowBalance" DOUBLE PRECISION,
    "daysToZero" DOUBLE PRECISION,
    "riskTier" "WalletRiskTier" NOT NULL,
    "recommendedActionCode" "WalletRiskAction" NOT NULL DEFAULT 'NONE',
    "recommendedAmountCredits" INTEGER,
    "reasoning" TEXT,
    "llmUsed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletRiskAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletTransaction" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "type" "WalletTransactionType" NOT NULL,
    "direction" "WalletTransactionDirection" NOT NULL,
    "amountCredits" INTEGER NOT NULL,
    "balanceAfterCredits" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "counterpartyWalletId" TEXT,
    "metadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletCurrencyLedger" (
    "id" TEXT NOT NULL,
    "walletTransactionId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "walletType" "WalletType" NOT NULL,
    "ledgerCurrency" TEXT NOT NULL DEFAULT 'INR',
    "amountCredits" INTEGER NOT NULL,
    "balanceAfterCredits" INTEGER NOT NULL,
    "creditUnitMinor" INTEGER NOT NULL DEFAULT 1,
    "amountMinor" INTEGER NOT NULL DEFAULT 0,
    "displayCurrency" TEXT NOT NULL DEFAULT 'INR',
    "displayRateMicros" BIGINT NOT NULL DEFAULT 1000000,
    "displayAmountMinor" INTEGER NOT NULL DEFAULT 0,
    "sourceCurrency" TEXT,
    "sourceAmountMinor" INTEGER,
    "sourceToLedgerRateMicros" BIGINT,
    "snapshotReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletCurrencyLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentPeriodStart" TIMESTAMP(3) NOT NULL,
    "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "razorpaySubscriptionId" TEXT,
    "stripeSubscriptionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT,
    "invoiceNumber" TEXT NOT NULL,
    "amountInPaisa" INTEGER NOT NULL,
    "subtotalInPaisa" INTEGER NOT NULL DEFAULT 0,
    "taxInPaisa" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "status" TEXT NOT NULL,
    "paymentOrderId" TEXT,
    "rechargeRequestId" TEXT,
    "razorpayInvoiceId" TEXT,
    "stripeInvoiceId" TEXT,
    "pdfUrl" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceCurrency" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "invoiceCurrency" TEXT NOT NULL DEFAULT 'INR',
    "amountMinor" INTEGER NOT NULL,
    "subtotalMinor" INTEGER NOT NULL,
    "taxMinor" INTEGER NOT NULL,
    "displayCurrency" TEXT NOT NULL DEFAULT 'INR',
    "exchangeRateMicros" BIGINT NOT NULL DEFAULT 1000000,
    "displayAmountMinor" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT,
    "snapshotJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceCurrency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiKey" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "rateLimit" INTEGER NOT NULL DEFAULT 1000,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "ApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiRequestLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "apiKeyId" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "statusCode" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApiRequestLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "feature" TEXT NOT NULL,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "costInCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeBaseEntry" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "summary" TEXT,
    "category" "KnowledgeBaseCategory" NOT NULL DEFAULT 'FAQ',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "source" TEXT,
    "sourceUrl" TEXT,
    "status" "KnowledgeBaseStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "embeddingVector" DOUBLE PRECISION[] DEFAULT ARRAY[]::DOUBLE PRECISION[],
    "embeddingModel" TEXT,
    "embeddingTextHash" TEXT,
    "lastEmbeddedAt" TIMESTAMP(3),
    "embeddingError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeBaseEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAgent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "persona" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'openai',
    "model" TEXT NOT NULL DEFAULT 'gpt-4o-mini',
    "temperature" DOUBLE PRECISION NOT NULL DEFAULT 0.7,
    "maxTokens" INTEGER NOT NULL DEFAULT 800,
    "knowledgeScope" JSONB NOT NULL DEFAULT '{}',
    "tools" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fallbackBehavior" "AiAgentFallback" NOT NULL DEFAULT 'ESCALATE_TO_HUMAN',
    "fallbackTemplateId" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "status" "AiAgentStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "disabledAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiAgent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "resourceId" TEXT,
    "oldValues" TEXT,
    "newValues" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CannedReply" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "shortcut" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CannedReply_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationNote" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "authorId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConversationNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Service" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "durationMinutes" INTEGER NOT NULL,
    "priceInPaisa" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appointment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "assignedAgentId" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "source" TEXT NOT NULL DEFAULT 'PUBLIC_FORM',
    "confirmationSentAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "postVisitSentAt" TIMESTAMP(3),
    "reviewRequestOptInAt" TIMESTAMP(3),
    "reviewRequestOptInSource" TEXT,
    "reviewRequestCampaignId" TEXT,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlowRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "contactId" TEXT,
    "conversationId" TEXT,
    "status" "FlowRunStatus" NOT NULL DEFAULT 'RUNNING',
    "currentNodeId" TEXT,
    "context" TEXT NOT NULL DEFAULT '{}',
    "trail" TEXT NOT NULL DEFAULT '[]',
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resumeAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "FlowRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Branding" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "logoUrl" TEXT,
    "logoSquareUrl" TEXT,
    "faviconUrl" TEXT,
    "primaryColor" TEXT NOT NULL DEFAULT '#0066cc',
    "secondaryColor" TEXT NOT NULL DEFAULT '#f0f0f0',
    "accentColor" TEXT NOT NULL DEFAULT '#ff6600',
    "fontFamily" TEXT NOT NULL DEFAULT 'Inter',
    "fontUrl" TEXT,
    "customCss" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Branding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlowTemplate" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "industry" TEXT NOT NULL,
    "description" TEXT,
    "definition" TEXT NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlowTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemoTenant" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdByPartnerId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "renewalCount" INTEGER NOT NULL DEFAULT 0,
    "lastRenewedAt" TIMESTAMP(3),
    "sampleDataSeeded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DemoTenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplianceCheck" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "scope" "ComplianceScope" NOT NULL,
    "refId" TEXT,
    "content" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "verdict" "ComplianceVerdict" NOT NULL,
    "score" INTEGER NOT NULL,
    "violations" JSONB NOT NULL DEFAULT '[]',
    "rewrite" TEXT,
    "reasoning" TEXT,
    "mode" "ComplianceMode" NOT NULL DEFAULT 'ASSISTED',
    "overridden" BOOLEAN NOT NULL DEFAULT false,
    "overriddenReason" TEXT,
    "overriddenByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" TEXT,

    CONSTRAINT "ComplianceCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplianceEscalation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "stage" "ComplianceEscalationStage" NOT NULL DEFAULT 'NONE',
    "reason" TEXT NOT NULL DEFAULT '',
    "signalCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pendingSuspendConfirmation" BOOLEAN NOT NULL DEFAULT false,
    "autoManaged" BOOLEAN NOT NULL DEFAULT true,
    "stageChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stageChangedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplianceEscalation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalyticsReportSchedule" (
    "id" TEXT NOT NULL,
    "scheduleKey" TEXT NOT NULL,
    "scope" "AnalyticsReportScope" NOT NULL,
    "tenantId" TEXT,
    "recipientEmail" TEXT NOT NULL,
    "frequency" "AnalyticsReportFrequency" NOT NULL DEFAULT 'WEEKLY',
    "format" "AnalyticsReportFormat" NOT NULL DEFAULT 'PDF',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "nextRunAt" TIMESTAMP(3) NOT NULL,
    "lastRunAt" TIMESTAMP(3),
    "lastSentAt" TIMESTAMP(3),
    "lastStatus" "AnalyticsReportStatus" NOT NULL DEFAULT 'NEVER_RUN',
    "lastError" TEXT,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnalyticsReportSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tenantId" TEXT,
    "fcmToken" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL DEFAULT 'ANDROID',
    "label" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportTicket" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "SupportTicketStatus" NOT NULL DEFAULT 'NEW',
    "priority" "SupportTicketPriority" NOT NULL DEFAULT 'MEDIUM',
    "createdByUserId" TEXT,
    "lastRepliedByUserId" TEXT,
    "lastRepliedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportTicketMessage" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "senderType" "SupportTicketSenderType" NOT NULL,
    "senderUserId" TEXT,
    "content" TEXT NOT NULL,
    "internalNote" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportTicketMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DripSequence" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "DripSequenceStatus" NOT NULL DEFAULT 'DRAFT',
    "trigger" "DripSequenceTrigger" NOT NULL DEFAULT 'MANUAL',
    "triggerTag" TEXT,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DripSequence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DripEnrollment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "currentStep" INTEGER NOT NULL DEFAULT 0,
    "status" "DripEnrollmentStatus" NOT NULL DEFAULT 'RUNNING',
    "nextStepAt" TIMESTAMP(3),
    "lastStepAt" TIMESTAMP(3),
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DripEnrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaAdsConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "accessToken" TEXT NOT NULL,
    "adAccountId" TEXT NOT NULL,
    "adAccountName" TEXT,
    "businessName" TEXT,
    "currency" TEXT,
    "timeZoneName" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "lastSyncError" TEXT,
    "authMethod" TEXT NOT NULL DEFAULT 'MANUAL',
    "tokenExpiresAt" TIMESTAMP(3),
    "lastAuthenticatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaAdsConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaAdsLeadForm" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "formName" TEXT,
    "pageId" TEXT,
    "pageName" TEXT,
    "importTag" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastFetchedAt" TIMESTAMP(3),
    "lastFetchError" TEXT,
    "importedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaAdsLeadForm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaAdsAudience" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "metaAudienceId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "filterSpec" JSONB NOT NULL DEFAULT '{}',
    "status" "MetaAudienceStatus" NOT NULL DEFAULT 'CREATING',
    "lastSyncError" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "contactCount" INTEGER NOT NULL DEFAULT 0,
    "uploadedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaAdsAudience_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoogleAdsConnection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "loginCustomerId" TEXT,
    "customerName" TEXT,
    "currency" TEXT,
    "timeZoneName" TEXT,
    "lastSyncedAt" TIMESTAMP(3),
    "lastSyncError" TEXT,
    "authMethod" TEXT NOT NULL DEFAULT 'MANUAL',
    "lastAuthenticatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoogleAdsConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdsOAuthState" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "AdsOAuthProvider" NOT NULL,
    "stateHash" TEXT NOT NULL,
    "codeVerifierEncrypted" TEXT,
    "metadata" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdsOAuthState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerHealthScore" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "score" INTEGER NOT NULL,
    "tier" "CustomerHealthTier" NOT NULL,
    "factors" JSONB NOT NULL DEFAULT '{}',
    "recommendation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CustomerHealthScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformActionItem" (
    "id" TEXT NOT NULL,
    "code" "PlatformActionCode" NOT NULL,
    "severity" "PlatformActionSeverity" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "targetTenantId" TEXT,
    "context" JSONB NOT NULL DEFAULT '{}',
    "status" "PlatformActionStatus" NOT NULL DEFAULT 'OPEN',
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "snoozedUntil" TIMESTAMP(3),
    "dedupeKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformActionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Proposal" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "prospectName" TEXT NOT NULL,
    "industry" TEXT NOT NULL,
    "brief" JSONB NOT NULL DEFAULT '{}',
    "content" JSONB NOT NULL DEFAULT '{}',
    "title" TEXT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "estimatedValue" INTEGER,
    "status" "ProposalStatus" NOT NULL DEFAULT 'DRAFT',
    "source" TEXT NOT NULL DEFAULT 'ai',
    "shareToken" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Proposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactRetentionScore" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "score" INTEGER NOT NULL,
    "tier" "RetentionTier" NOT NULL,
    "daysSinceInteraction" INTEGER NOT NULL,
    "factors" JSONB NOT NULL DEFAULT '{}',
    "recommendation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactRetentionScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetentionConfig" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "mode" "RetentionMode" NOT NULL DEFAULT 'MANUAL',
    "winbackSequenceId" TEXT,
    "maxEnrollPerRun" INTEGER NOT NULL DEFAULT 50,
    "lastRunAt" TIMESTAMP(3),
    "lastEnrolledCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetentionConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DomainHealthSample" (
    "id" TEXT NOT NULL,
    "domainId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "partnerTenantId" TEXT,
    "outcome" "DomainHealthOutcome" NOT NULL,
    "cnameOk" BOOLEAN NOT NULL,
    "txtOk" BOOLEAN NOT NULL,
    "sslOk" BOOLEAN NOT NULL,
    "latencyMs" INTEGER,
    "error" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DomainHealthSample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecretVaultEntry" (
    "id" TEXT NOT NULL,
    "scope" "SecretScope" NOT NULL,
    "tenantId" TEXT,
    "provider" "SecretProvider" NOT NULL,
    "label" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "last4" TEXT,
    "metadata" TEXT,
    "status" "SecretStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastRotatedAt" TIMESTAMP(3),
    "lastTestedAt" TIMESTAMP(3),
    "lastTestOk" BOOLEAN,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SecretVaultEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiProviderConfig" (
    "id" TEXT NOT NULL,
    "scope" "SecretScope" NOT NULL,
    "tenantId" TEXT,
    "provider" "AiProviderKey" NOT NULL,
    "kind" "AiProviderKind" NOT NULL DEFAULT 'TEXT',
    "label" TEXT NOT NULL,
    "secretId" TEXT,
    "defaultModel" TEXT,
    "models" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "baseUrl" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "status" "AiProviderStatus" NOT NULL DEFAULT 'ACTIVE',
    "metadata" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiProviderConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LandingPage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "blocks" JSONB,
    "theme" JSONB,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "status" "LandingPageStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LandingPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BrandKit" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "logoUrl" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "primaryColor" TEXT NOT NULL DEFAULT '#0f766e',
    "secondaryColor" TEXT NOT NULL DEFAULT '#065f46',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BrandKit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Integration" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "label" TEXT NOT NULL,
    "config" JSONB,
    "secretId" TEXT,
    "externalAccountLabel" TEXT,
    "status" "IntegrationStatus" NOT NULL DEFAULT 'CONNECTED',
    "lastSyncedAt" TIMESTAMP(3),
    "error" TEXT,
    "authMethod" TEXT NOT NULL DEFAULT 'MANUAL',
    "syncMode" TEXT NOT NULL DEFAULT 'IMPORT',
    "tokenExpiresAt" TIMESTAMP(3),
    "lastAuthenticatedAt" TIMESTAMP(3),
    "nextSyncAt" TIMESTAMP(3),
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Integration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationOAuthState" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "stateHash" TEXT NOT NULL,
    "codeVerifierEncrypted" TEXT,
    "metadata" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationOAuthState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationSyncRun" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "status" "IntegrationSyncRunStatus" NOT NULL DEFAULT 'RUNNING',
    "summary" JSONB,
    "error" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "IntegrationSyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationObjectLink" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "objectType" TEXT NOT NULL,
    "localId" TEXT NOT NULL,
    "remoteId" TEXT NOT NULL,
    "remoteUpdatedAt" TIMESTAMP(3),
    "contentHash" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationObjectLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT,
    "direction" "CallDirection" NOT NULL,
    "status" "CallStatus" NOT NULL DEFAULT 'COMPLETED',
    "fromNumber" TEXT NOT NULL,
    "toNumber" TEXT NOT NULL,
    "durationSeconds" INTEGER NOT NULL DEFAULT 0,
    "recordingUrl" TEXT,
    "transcript" TEXT,
    "aiSummary" TEXT,
    "provider" TEXT,
    "providerCallId" TEXT,
    "idempotencyKey" TEXT,
    "providerError" TEXT,
    "lastProviderEventAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VirtualNumber" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "label" TEXT,
    "countryCode" TEXT,
    "provider" TEXT,
    "capabilities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "secretId" TEXT,
    "status" "VirtualNumberStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VirtualNumber_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiPromptTemplate" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "template" TEXT NOT NULL,
    "variables" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "model" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiPromptTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CmsContent" (
    "id" TEXT NOT NULL,
    "type" "CmsContentType" NOT NULL,
    "slug" TEXT NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "title" TEXT NOT NULL,
    "excerpt" TEXT,
    "body" TEXT,
    "data" JSONB,
    "metaTitle" TEXT,
    "metaDescription" TEXT,
    "status" "CmsContentStatus" NOT NULL DEFAULT 'DRAFT',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CmsContent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagedServicePackage" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "priceCents" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "interval" "ManagedServiceInterval" NOT NULL DEFAULT 'MONTHLY',
    "deliverables" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManagedServicePackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ManagedServiceEngagement" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "locationId" TEXT,
    "status" "ManagedServiceStatus" NOT NULL DEFAULT 'REQUESTED',
    "notes" TEXT,
    "priceCentsSnapshot" INTEGER,
    "currency" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "assignedToUserId" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ManagedServiceEngagement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditRule" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "cost" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanPricingDefault" (
    "id" TEXT NOT NULL,
    "scope" "PricingScope" NOT NULL,
    "planName" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "monthlyPaisa" INTEGER NOT NULL DEFAULT 0,
    "quarterlyPaisa" INTEGER NOT NULL DEFAULT 0,
    "yearlyPaisa" INTEGER NOT NULL DEFAULT 0,
    "addLocationMonthlyPaisa" INTEGER NOT NULL DEFAULT 0,
    "addLocationQuarterlyPaisa" INTEGER NOT NULL DEFAULT 0,
    "addLocationYearlyPaisa" INTEGER NOT NULL DEFAULT 0,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanPricingDefault_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ObjectStorageConfig" (
    "id" TEXT NOT NULL,
    "bucket" TEXT NOT NULL DEFAULT '',
    "region" TEXT NOT NULL DEFAULT '',
    "endpoint" TEXT,
    "publicBaseUrl" TEXT NOT NULL DEFAULT '',
    "forcePathStyle" BOOLEAN NOT NULL DEFAULT false,
    "accessKeyId" TEXT NOT NULL DEFAULT '',
    "secretAccessKeyCipher" TEXT,
    "secretAccessKeyLast4" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ObjectStorageConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoogleLoginConfig" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL DEFAULT '',
    "clientSecretCipher" TEXT,
    "clientSecretLast4" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "allowedDomains" TEXT NOT NULL DEFAULT '',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GoogleLoginConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmtpConfig" (
    "id" TEXT NOT NULL,
    "host" TEXT NOT NULL DEFAULT '',
    "port" INTEGER NOT NULL DEFAULT 587,
    "secure" BOOLEAN NOT NULL DEFAULT false,
    "username" TEXT NOT NULL DEFAULT '',
    "passwordCipher" TEXT,
    "passwordLast4" TEXT,
    "fromEmail" TEXT NOT NULL DEFAULT '',
    "fromName" TEXT NOT NULL DEFAULT 'NexaFlow AI',
    "otpSubject" TEXT NOT NULL DEFAULT 'Your NexaFlow verification code',
    "otpTemplate" TEXT NOT NULL DEFAULT 'Your verification code is {{code}}. It expires in {{minutes}} minutes. If you did not request this, ignore this email.',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SmtpConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiTemplateCategory" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "icon" TEXT,
    "description" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiTemplateCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiWorkloadRoute" (
    "id" TEXT NOT NULL,
    "workload" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "provider" TEXT NOT NULL DEFAULT 'OpenAI',
    "model" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiWorkloadRoute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiGlobalSetting" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "defaultProvider" TEXT NOT NULL DEFAULT 'OpenAI',
    "textModel" TEXT NOT NULL DEFAULT 'gpt-5.4',
    "embeddingsModel" TEXT NOT NULL DEFAULT 'text-embedding-3-small',
    "defaultLanguage" TEXT NOT NULL DEFAULT 'English',
    "defaultTone" TEXT NOT NULL DEFAULT 'Friendly',
    "creativity" TEXT NOT NULL DEFAULT 'Economic',
    "maxInputLength" INTEGER NOT NULL DEFAULT 100,
    "maxOutputLength" INTEGER NOT NULL DEFAULT 2000,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiGlobalSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentGatewaySetting" (
    "id" TEXT NOT NULL,
    "gateway" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "mode" TEXT NOT NULL DEFAULT 'test',
    "credentialHint" TEXT,
    "instructions" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentGatewaySetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentNotificationTemplate" (
    "id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentNotificationTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerCommission" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "customerTenantId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "commissionPercent" DOUBLE PRECISION NOT NULL,
    "commissionAmount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACCRUED',
    "paidAt" TIMESTAMP(3),
    "payoutRef" TEXT,
    "settlementId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerCommission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerTaxProfile" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "legalName" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'IN',
    "taxId" TEXT,
    "gstin" TEXT,
    "pan" TEXT,
    "billingAddress" JSONB,
    "withholdingRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "verifiedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "rejectionReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerTaxProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSettlement" (
    "id" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "currency" TEXT NOT NULL,
    "grossAmount" INTEGER NOT NULL,
    "withholdingRate" DOUBLE PRECISION NOT NULL,
    "taxWithheldAmount" INTEGER NOT NULL,
    "netAmount" INTEGER NOT NULL,
    "commissionCount" INTEGER NOT NULL,
    "status" "PartnerSettlementStatus" NOT NULL DEFAULT 'DRAFT',
    "payoutProvider" TEXT NOT NULL DEFAULT 'MANUAL',
    "payoutRef" TEXT,
    "paidAmount" INTEGER,
    "discrepancyAmount" INTEGER,
    "failureReason" TEXT,
    "reconciliationNote" TEXT,
    "taxDocumentNumber" TEXT NOT NULL,
    "taxDocument" JSONB NOT NULL,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "processingAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "reconciledById" TEXT,
    "reconciledAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerCoupon" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "usageType" TEXT NOT NULL DEFAULT 'MULTI_USE',
    "discountType" TEXT NOT NULL,
    "discountValue" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "minimumAmount" INTEGER NOT NULL DEFAULT 0,
    "maxDiscountAmount" INTEGER,
    "maxRedemptions" INTEGER,
    "redeemedCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "startsAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerCoupon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerCouponRedemption" (
    "id" TEXT NOT NULL,
    "couponId" TEXT NOT NULL,
    "partnerTenantId" TEXT NOT NULL,
    "customerTenantId" TEXT NOT NULL,
    "paymentOrderId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "usageType" TEXT NOT NULL,
    "originalAmount" INTEGER NOT NULL,
    "discountAmount" INTEGER NOT NULL,
    "finalAmount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "redeemedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "releaseReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerCouponRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiVisibilityQuery" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "businessName" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiVisibilityQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiVisibilityCheck" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "queryId" TEXT NOT NULL,
    "mentioned" BOOLEAN NOT NULL,
    "position" INTEGER,
    "competitors" TEXT,
    "answerSnippet" TEXT,
    "model" TEXT,
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiVisibilityCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CsatResponse" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "contactName" TEXT,
    "agentId" TEXT,
    "agentName" TEXT,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CsatResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HelpArticle" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'General',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "content" TEXT NOT NULL,
    "excerpt" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "authorName" TEXT,
    "views" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HelpArticle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HelpCategory" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "locale" TEXT NOT NULL DEFAULT 'en',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HelpCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Label" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#64748b',
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Label_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomAttribute" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "appliesTo" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'TEXT',
    "description" TEXT,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "defaultValue" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomAttribute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Macro" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "actions" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Macro_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "eventType" TEXT NOT NULL,
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "actions" JSONB NOT NULL DEFAULT '[]',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessHours" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "schedule" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QrCode" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "prefilledMessage" TEXT,
    "scanCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QrCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactGroup" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT NOT NULL DEFAULT '#64748b',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContactGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactGroupMember" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactGroupMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppForm" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "questions" JSONB NOT NULL DEFAULT '[]',
    "metaFlowId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppForm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppFormResponse" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "contactId" TEXT,
    "conversationId" TEXT,
    "flowRunId" TEXT,
    "flowToken" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SENT',
    "answers" JSONB NOT NULL DEFAULT '{}',
    "raw" JSONB,
    "metaMessageId" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),

    CONSTRAINT "WhatsAppFormResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Segment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sources" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Segment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatWidget" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phoneNumber" TEXT NOT NULL,
    "prefilledMessage" TEXT,
    "welcomeMessage" TEXT,
    "buttonLabel" TEXT NOT NULL DEFAULT 'Chat with us',
    "color" TEXT NOT NULL DEFAULT '#25D366',
    "position" TEXT NOT NULL DEFAULT 'right',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatWidget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsConfig" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'GENERIC',
    "senderId" TEXT,
    "apiKey" TEXT,
    "apiSecret" TEXT,
    "baseUrl" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SmsConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SmsMessage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "segments" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "provider" TEXT,
    "providerMessageId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SmsMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentTask" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "assigneeId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'TODO',
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "dueAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstagramAccount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "igUserId" TEXT,
    "username" TEXT,
    "pageId" TEXT,
    "accessToken" TEXT,
    "connected" BOOLEAN NOT NULL DEFAULT false,
    "connectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstagramAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstagramAutoReply" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'DM',
    "replyVia" TEXT NOT NULL DEFAULT 'DM',
    "matchType" TEXT NOT NULL DEFAULT 'CONTAINS',
    "keywords" TEXT[],
    "responseText" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstagramAutoReply_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallAssistant" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "greeting" TEXT,
    "systemPrompt" TEXT,
    "model" TEXT NOT NULL DEFAULT 'gemini-1.5-flash',
    "voiceProvider" TEXT NOT NULL DEFAULT 'ELEVENLABS',
    "voiceId" TEXT,
    "tools" TEXT[],
    "recordCalls" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallAssistant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialAccount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "platform" "SocialPlatform" NOT NULL,
    "handle" TEXT NOT NULL,
    "externalId" TEXT,
    "accessToken" TEXT,
    "status" "SocialAccountStatus" NOT NULL DEFAULT 'CONNECTED',
    "connectedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialPost" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "caption" TEXT NOT NULL,
    "mediaUrls" TEXT[],
    "targetAccountIds" TEXT[],
    "scheduledAt" TIMESTAMP(3),
    "status" "SocialPostStatus" NOT NULL DEFAULT 'DRAFT',
    "results" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallFlow" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "assistantId" TEXT,
    "nodes" TEXT NOT NULL,
    "edges" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CallFlow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommerceCatalog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "metaCatalogId" TEXT,
    "status" "CatalogStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CommerceCatalog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CatalogProduct" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "catalogId" TEXT NOT NULL,
    "retailerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "price" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "imageUrl" TEXT,
    "availability" "ProductAvailability" NOT NULL DEFAULT 'IN_STOCK',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CatalogProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT,
    "status" "OrderStatus" NOT NULL DEFAULT 'PLACED',
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "subtotal" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 0,
    "note" TEXT,
    "paymentRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT,
    "title" TEXT NOT NULL,
    "unitPrice" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformSetting" (
    "id" TEXT NOT NULL,
    "webUrl" TEXT,
    "apiUrl" TEXT,
    "metaAppId" TEXT,
    "metaConfigId" TEXT,
    "metaWebhookVerifyToken" TEXT,
    "metaWebhookVerifyTokenCiphertext" TEXT,
    "metaAppSecretCiphertext" TEXT,
    "reviewRequestEnabled" BOOLEAN NOT NULL DEFAULT false,
    "reviewWabaId" TEXT,
    "reviewWabaPhoneNumberId" TEXT,
    "reviewWabaAccessTokenCiphertext" TEXT,
    "reviewTemplateIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "whatsappNotificationsEnabled" BOOLEAN NOT NULL DEFAULT false,
    "loginAlertTemplateId" TEXT,
    "inboundReplyTemplateId" TEXT,
    "reportReadyTemplateId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecuritySignal" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "ipAddress" TEXT NOT NULL,
    "route" TEXT NOT NULL,
    "bucketStart" TIMESTAMP(3) NOT NULL,
    "hitCount" INTEGER NOT NULL DEFAULT 1,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB,

    CONSTRAINT "SecuritySignal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "linkUrl" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tenant_domain_key" ON "Tenant"("domain");

-- CreateIndex
CREATE INDEX "Tenant_parentTenantId_idx" ON "Tenant"("parentTenantId");

-- CreateIndex
CREATE INDEX "Tenant_status_idx" ON "Tenant"("status");

-- CreateIndex
CREATE UNIQUE INDEX "WabaNumber_phoneNumberId_key" ON "WabaNumber"("phoneNumberId");

-- CreateIndex
CREATE INDEX "WabaNumber_tenantId_idx" ON "WabaNumber"("tenantId");

-- CreateIndex
CREATE INDEX "WabaNumber_tenantId_status_idx" ON "WabaNumber"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Product_key_key" ON "Product"("key");

-- CreateIndex
CREATE INDEX "Product_category_sortOrder_idx" ON "Product"("category", "sortOrder");

-- CreateIndex
CREATE INDEX "Product_featureKey_idx" ON "Product"("featureKey");

-- CreateIndex
CREATE INDEX "Product_isGlobalEnabled_idx" ON "Product"("isGlobalEnabled");

-- CreateIndex
CREATE INDEX "ProductAddOn_isActive_idx" ON "ProductAddOn"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ProductAddOn_productId_key_key" ON "ProductAddOn"("productId", "key");

-- CreateIndex
CREATE INDEX "PartnerProductAccess_partnerTenantId_enabled_idx" ON "PartnerProductAccess"("partnerTenantId", "enabled");

-- CreateIndex
CREATE INDEX "PartnerProductAccess_productId_enabled_idx" ON "PartnerProductAccess"("productId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerProductAccess_partnerTenantId_productId_key" ON "PartnerProductAccess"("partnerTenantId", "productId");

-- CreateIndex
CREATE INDEX "CustomerProductAccess_customerTenantId_enabled_idx" ON "CustomerProductAccess"("customerTenantId", "enabled");

-- CreateIndex
CREATE INDEX "CustomerProductAccess_partnerTenantId_enabled_idx" ON "CustomerProductAccess"("partnerTenantId", "enabled");

-- CreateIndex
CREATE INDEX "CustomerProductAccess_productId_enabled_idx" ON "CustomerProductAccess"("productId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerProductAccess_customerTenantId_productId_key" ON "CustomerProductAccess"("customerTenantId", "productId");

-- CreateIndex
CREATE INDEX "ProviderHealthSample_tenantId_providerKey_createdAt_idx" ON "ProviderHealthSample"("tenantId", "providerKey", "createdAt");

-- CreateIndex
CREATE INDEX "ProviderHealthSample_providerKey_createdAt_idx" ON "ProviderHealthSample"("providerKey", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderIncident_openKey_key" ON "ProviderIncident"("openKey");

-- CreateIndex
CREATE INDEX "ProviderIncident_status_severity_createdAt_idx" ON "ProviderIncident"("status", "severity", "createdAt");

-- CreateIndex
CREATE INDEX "ProviderIncident_tenantId_providerKey_status_idx" ON "ProviderIncident"("tenantId", "providerKey", "status");

-- CreateIndex
CREATE INDEX "ProviderIncident_routeId_status_idx" ON "ProviderIncident"("routeId", "status");

-- CreateIndex
CREATE INDEX "ProviderRoute_tenantId_idx" ON "ProviderRoute"("tenantId");

-- CreateIndex
CREATE INDEX "ProviderRoute_isActive_idx" ON "ProviderRoute"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderRoute_tenantId_phoneNumberId_key" ON "ProviderRoute"("tenantId", "phoneNumberId");

-- CreateIndex
CREATE INDEX "WhatsAppRateTable_countryCode_category_providerKey_isActive_idx" ON "WhatsAppRateTable"("countryCode", "category", "providerKey", "isActive", "effectiveFrom");

-- CreateIndex
CREATE INDEX "WhatsAppRateTable_providerKey_isActive_idx" ON "WhatsAppRateTable"("providerKey", "isActive");

-- CreateIndex
CREATE INDEX "PartnerRateRule_partnerTenantId_isActive_priority_idx" ON "PartnerRateRule"("partnerTenantId", "isActive", "priority");

-- CreateIndex
CREATE INDEX "PartnerRateRule_customerTenantId_isActive_idx" ON "PartnerRateRule"("customerTenantId", "isActive");

-- CreateIndex
CREATE INDEX "PartnerRateRule_countryCode_category_providerKey_idx" ON "PartnerRateRule"("countryCode", "category", "providerKey");

-- CreateIndex
CREATE INDEX "UsageEvent_tenantId_kind_createdAt_idx" ON "UsageEvent"("tenantId", "kind", "createdAt");

-- CreateIndex
CREATE INDEX "UsageEvent_status_createdAt_idx" ON "UsageEvent"("status", "createdAt");

-- CreateIndex
CREATE INDEX "UsageEvent_referenceType_referenceId_idx" ON "UsageEvent"("referenceType", "referenceId");

-- CreateIndex
CREATE INDEX "UsageEvent_partnerTenantId_createdAt_idx" ON "UsageEvent"("partnerTenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UsageEvent_tenantId_idempotencyKey_key" ON "UsageEvent"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "CurrencyRate_pair_active_from_idx" ON "CurrencyRate"("baseCurrency", "quoteCurrency", "isActive", "effectiveFrom");

-- CreateIndex
CREATE INDEX "Currency_isActive_displayOrder_idx" ON "Currency"("isActive", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerCurrencySetting_tenantId_key" ON "CustomerCurrencySetting"("tenantId");

-- CreateIndex
CREATE INDEX "CustomerCurrencySetting_currencyCode_idx" ON "CustomerCurrencySetting"("currencyCode");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerCurrencySetting_partnerTenantId_key" ON "PartnerCurrencySetting"("partnerTenantId");

-- CreateIndex
CREATE INDEX "PartnerCurrencySetting_defaultCurrencyCode_idx" ON "PartnerCurrencySetting"("defaultCurrencyCode");

-- CreateIndex
CREATE INDEX "PartnerCurrencySetting_settlementCurrencyCode_idx" ON "PartnerCurrencySetting"("settlementCurrencyCode");

-- CreateIndex
CREATE INDEX "Language_isActive_displayOrder_idx" ON "Language"("isActive", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "TranslationKey_key_key" ON "TranslationKey"("key");

-- CreateIndex
CREATE INDEX "TranslationKey_namespace_idx" ON "TranslationKey"("namespace");

-- CreateIndex
CREATE INDEX "PortalTranslation_languageCode_idx" ON "PortalTranslation"("languageCode");

-- CreateIndex
CREATE UNIQUE INDEX "PortalTranslation_translationKeyId_languageCode_key" ON "PortalTranslation"("translationKeyId", "languageCode");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerLanguageSetting_tenantId_key" ON "CustomerLanguageSetting"("tenantId");

-- CreateIndex
CREATE INDEX "CustomerLanguageSetting_languageCode_idx" ON "CustomerLanguageSetting"("languageCode");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerLanguageSetting_partnerTenantId_key" ON "PartnerLanguageSetting"("partnerTenantId");

-- CreateIndex
CREATE INDEX "PartnerLanguageSetting_defaultLanguageCode_idx" ON "PartnerLanguageSetting"("defaultLanguageCode");

-- CreateIndex
CREATE INDEX "TranslationJob_tenantId_status_createdAt_idx" ON "TranslationJob"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "TranslationJob_sourceType_sourceId_idx" ON "TranslationJob"("sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "TranslationJob_targetLanguageCode_idx" ON "TranslationJob"("targetLanguageCode");

-- CreateIndex
CREATE UNIQUE INDEX "Domain_domain_key" ON "Domain"("domain");

-- CreateIndex
CREATE INDEX "Domain_tenantId_idx" ON "Domain"("tenantId");

-- CreateIndex
CREATE INDEX "Domain_partnerTenantId_idx" ON "Domain"("partnerTenantId");

-- CreateIndex
CREATE INDEX "Domain_portalType_idx" ON "Domain"("portalType");

-- CreateIndex
CREATE INDEX "Domain_status_idx" ON "Domain"("status");

-- CreateIndex
CREATE UNIQUE INDEX "WhiteLabelInfrastructureConfig_partnerTenantId_key" ON "WhiteLabelInfrastructureConfig"("partnerTenantId");

-- CreateIndex
CREATE INDEX "WhiteLabelRemediationRun_partnerTenantId_startedAt_idx" ON "WhiteLabelRemediationRun"("partnerTenantId", "startedAt");

-- CreateIndex
CREATE INDEX "WhiteLabelRemediationRun_domainId_startedAt_idx" ON "WhiteLabelRemediationRun"("domainId", "startedAt");

-- CreateIndex
CREATE INDEX "TwoFactorRecoveryCode_userId_idx" ON "TwoFactorRecoveryCode"("userId");

-- CreateIndex
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");

-- CreateIndex
CREATE INDEX "User_status_idx" ON "User"("status");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_tenantId_key" ON "User"("email", "tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppNotificationPreference_userId_key" ON "WhatsAppNotificationPreference"("userId");

-- CreateIndex
CREATE INDEX "WhatsAppNotificationPreference_tenantId_idx" ON "WhatsAppNotificationPreference"("tenantId");

-- CreateIndex
CREATE INDEX "PlatformOperationRun_tenantId_status_createdAt_idx" ON "PlatformOperationRun"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformOperationRun_type_environment_createdAt_idx" ON "PlatformOperationRun"("type", "environment", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformOperationRun_externalRunId_idx" ON "PlatformOperationRun"("externalRunId");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformOperationRun_tenantId_idempotencyKey_key" ON "PlatformOperationRun"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppNotificationDelivery_metaMessageId_key" ON "WhatsAppNotificationDelivery"("metaMessageId");

-- CreateIndex
CREATE INDEX "WhatsAppNotificationDelivery_tenantId_createdAt_idx" ON "WhatsAppNotificationDelivery"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppNotificationDelivery_status_createdAt_idx" ON "WhatsAppNotificationDelivery"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppNotificationDelivery_userId_eventType_referenceId_key" ON "WhatsAppNotificationDelivery"("userId", "eventType", "referenceId");

-- CreateIndex
CREATE INDEX "UserFeatureOverride_tenantId_idx" ON "UserFeatureOverride"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "UserFeatureOverride_userId_featureKey_key" ON "UserFeatureOverride"("userId", "featureKey");

-- CreateIndex
CREATE INDEX "OAuthAccount_userId_idx" ON "OAuthAccount"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthAccount_provider_providerAccountId_key" ON "OAuthAccount"("provider", "providerAccountId");

-- CreateIndex
CREATE INDEX "Team_tenantId_idx" ON "Team"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");

-- CreateIndex
CREATE INDEX "PasswordResetToken_expiresAt_idx" ON "PasswordResetToken"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailVerificationToken_tokenHash_key" ON "EmailVerificationToken"("tokenHash");

-- CreateIndex
CREATE INDEX "EmailVerificationToken_userId_idx" ON "EmailVerificationToken"("userId");

-- CreateIndex
CREATE INDEX "EmailVerificationToken_expiresAt_idx" ON "EmailVerificationToken"("expiresAt");

-- CreateIndex
CREATE INDEX "Contact_tenantId_whatsappReachable_idx" ON "Contact"("tenantId", "whatsappReachable");

-- CreateIndex
CREATE INDEX "Contact_tenantId_idx" ON "Contact"("tenantId");

-- CreateIndex
CREATE INDEX "Contact_tags_idx" ON "Contact"("tags");

-- CreateIndex
CREATE INDEX "Contact_lifecycleStage_idx" ON "Contact"("lifecycleStage");

-- CreateIndex
CREATE INDEX "Contact_source_idx" ON "Contact"("source");

-- CreateIndex
CREATE INDEX "Contact_tenantId_channel_idx" ON "Contact"("tenantId", "channel");

-- CreateIndex
CREATE INDEX "Contact_tenantId_mergedIntoId_idx" ON "Contact"("tenantId", "mergedIntoId");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_tenantId_phoneNumber_key" ON "Contact"("tenantId", "phoneNumber");

-- CreateIndex
CREATE INDEX "NpsResponse_tenantId_createdAt_idx" ON "NpsResponse"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "NpsResponse_contactId_idx" ON "NpsResponse"("contactId");

-- CreateIndex
CREATE INDEX "Lead_tenantId_idx" ON "Lead"("tenantId");

-- CreateIndex
CREATE INDEX "Lead_contactId_idx" ON "Lead"("contactId");

-- CreateIndex
CREATE INDEX "Lead_status_idx" ON "Lead"("status");

-- CreateIndex
CREATE INDEX "Lead_assigneeId_idx" ON "Lead"("assigneeId");

-- CreateIndex
CREATE INDEX "Lead_followUpStatus_idx" ON "Lead"("followUpStatus");

-- CreateIndex
CREATE INDEX "Lead_followUpDueAt_idx" ON "Lead"("followUpDueAt");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_tenantId_metaLeadId_key" ON "Lead"("tenantId", "metaLeadId");

-- CreateIndex
CREATE INDEX "FollowUpTask_tenantId_idx" ON "FollowUpTask"("tenantId");

-- CreateIndex
CREATE INDEX "FollowUpTask_assigneeId_status_dueAt_idx" ON "FollowUpTask"("assigneeId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "FollowUpTask_contactId_idx" ON "FollowUpTask"("contactId");

-- CreateIndex
CREATE INDEX "FollowUpTask_conversationId_idx" ON "FollowUpTask"("conversationId");

-- CreateIndex
CREATE INDEX "NumberMigration_tenantId_status_idx" ON "NumberMigration"("tenantId", "status");

-- CreateIndex
CREATE INDEX "NumberMigration_status_createdAt_idx" ON "NumberMigration"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Conversation_tenantId_idx" ON "Conversation"("tenantId");

-- CreateIndex
CREATE INDEX "Conversation_contactId_idx" ON "Conversation"("contactId");

-- CreateIndex
CREATE INDEX "Conversation_teamId_idx" ON "Conversation"("teamId");

-- CreateIndex
CREATE INDEX "Conversation_agentId_idx" ON "Conversation"("agentId");

-- CreateIndex
CREATE INDEX "Conversation_isActive_idx" ON "Conversation"("isActive");

-- CreateIndex
CREATE INDEX "Conversation_labels_idx" ON "Conversation"("labels");

-- CreateIndex
CREATE INDEX "Conversation_slaBreachedAt_idx" ON "Conversation"("slaBreachedAt");

-- CreateIndex
CREATE INDEX "Conversation_tenantId_adSourceId_idx" ON "Conversation"("tenantId", "adSourceId");

-- CreateIndex
CREATE INDEX "Conversation_tenantId_wabaNumberId_idx" ON "Conversation"("tenantId", "wabaNumberId");

-- CreateIndex
CREATE INDEX "Conversation_tenantId_channel_idx" ON "Conversation"("tenantId", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "Message_metaMessageId_key" ON "Message"("metaMessageId");

-- CreateIndex
CREATE INDEX "Message_conversationId_idx" ON "Message"("conversationId");

-- CreateIndex
CREATE INDEX "Message_campaignId_idx" ON "Message"("campaignId");

-- CreateIndex
CREATE INDEX "Message_status_idx" ON "Message"("status");

-- CreateIndex
CREATE INDEX "Message_createdAt_idx" ON "Message"("createdAt");

-- CreateIndex
CREATE INDEX "WhatsAppTemplate_tenantId_idx" ON "WhatsAppTemplate"("tenantId");

-- CreateIndex
CREATE INDEX "WhatsAppTemplate_status_idx" ON "WhatsAppTemplate"("status");

-- CreateIndex
CREATE INDEX "Campaign_tenantId_idx" ON "Campaign"("tenantId");

-- CreateIndex
CREATE INDEX "Campaign_tenantId_abTestGroupId_idx" ON "Campaign"("tenantId", "abTestGroupId");

-- CreateIndex
CREATE INDEX "Campaign_tenantId_type_createdAt_idx" ON "Campaign"("tenantId", "type", "createdAt");

-- CreateIndex
CREATE INDEX "Campaign_type_createdAt_idx" ON "Campaign"("type", "createdAt");

-- CreateIndex
CREATE INDEX "Campaign_status_idx" ON "Campaign"("status");

-- CreateIndex
CREATE INDEX "Campaign_nextRetryAt_idx" ON "Campaign"("nextRetryAt");

-- CreateIndex
CREATE INDEX "Campaign_createdAt_idx" ON "Campaign"("createdAt");

-- CreateIndex
CREATE INDEX "ChatbotFlow_tenantId_idx" ON "ChatbotFlow"("tenantId");

-- CreateIndex
CREATE INDEX "ChatbotFlow_isActive_idx" ON "ChatbotFlow"("isActive");

-- CreateIndex
CREATE INDEX "Webhook_tenantId_idx" ON "Webhook"("tenantId");

-- CreateIndex
CREATE INDEX "Wallet_tenantId_idx" ON "Wallet"("tenantId");

-- CreateIndex
CREATE INDEX "Wallet_type_idx" ON "Wallet"("type");

-- CreateIndex
CREATE INDEX "Wallet_status_idx" ON "Wallet"("status");

-- CreateIndex
CREATE INDEX "Wallet_billingMode_idx" ON "Wallet"("billingMode");

-- CreateIndex
CREATE UNIQUE INDEX "Wallet_tenantId_type_key" ON "Wallet"("tenantId", "type");

-- CreateIndex
CREATE INDEX "PaymentOrder_tenantId_idx" ON "PaymentOrder"("tenantId");

-- CreateIndex
CREATE INDEX "PaymentOrder_walletId_idx" ON "PaymentOrder"("walletId");

-- CreateIndex
CREATE INDEX "PaymentOrder_status_createdAt_idx" ON "PaymentOrder"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentOrder_couponId_idx" ON "PaymentOrder"("couponId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentOrder_tenantId_idempotencyKey_key" ON "PaymentOrder"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentOrder_gateway_gatewayOrderId_key" ON "PaymentOrder"("gateway", "gatewayOrderId");

-- CreateIndex
CREATE INDEX "PaymentWebhookLog_gateway_processedAt_idx" ON "PaymentWebhookLog"("gateway", "processedAt");

-- CreateIndex
CREATE INDEX "PaymentWebhookLog_paymentOrderId_idx" ON "PaymentWebhookLog"("paymentOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentWebhookLog_gateway_eventId_key" ON "PaymentWebhookLog"("gateway", "eventId");

-- CreateIndex
CREATE INDEX "CreditLine_tenantId_status_idx" ON "CreditLine"("tenantId", "status");

-- CreateIndex
CREATE INDEX "CreditLine_status_dueDate_idx" ON "CreditLine"("status", "dueDate");

-- CreateIndex
CREATE INDEX "RechargeRequest_tenantId_idx" ON "RechargeRequest"("tenantId");

-- CreateIndex
CREATE INDEX "RechargeRequest_status_createdAt_idx" ON "RechargeRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "WalletRiskAssessment_tenantId_assessedAt_idx" ON "WalletRiskAssessment"("tenantId", "assessedAt" DESC);

-- CreateIndex
CREATE INDEX "WalletRiskAssessment_riskTier_assessedAt_idx" ON "WalletRiskAssessment"("riskTier", "assessedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "WalletRiskAssessment_tenantId_dayKey_key" ON "WalletRiskAssessment"("tenantId", "dayKey");

-- CreateIndex
CREATE INDEX "WalletTransaction_walletId_createdAt_idx" ON "WalletTransaction"("walletId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletTransaction_tenantId_createdAt_idx" ON "WalletTransaction"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletTransaction_actorUserId_idx" ON "WalletTransaction"("actorUserId");

-- CreateIndex
CREATE INDEX "WalletTransaction_type_idx" ON "WalletTransaction"("type");

-- CreateIndex
CREATE INDEX "WalletTransaction_referenceType_referenceId_idx" ON "WalletTransaction"("referenceType", "referenceId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletTransaction_walletId_referenceType_referenceId_key" ON "WalletTransaction"("walletId", "referenceType", "referenceId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletCurrencyLedger_walletTransactionId_key" ON "WalletCurrencyLedger"("walletTransactionId");

-- CreateIndex
CREATE INDEX "WalletCurrencyLedger_tenantId_createdAt_idx" ON "WalletCurrencyLedger"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletCurrencyLedger_walletId_createdAt_idx" ON "WalletCurrencyLedger"("walletId", "createdAt");

-- CreateIndex
CREATE INDEX "WalletCurrencyLedger_ledgerCurrency_idx" ON "WalletCurrencyLedger"("ledgerCurrency");

-- CreateIndex
CREATE INDEX "WalletCurrencyLedger_displayCurrency_idx" ON "WalletCurrencyLedger"("displayCurrency");

-- CreateIndex
CREATE INDEX "Subscription_tenantId_idx" ON "Subscription"("tenantId");

-- CreateIndex
CREATE INDEX "Subscription_status_idx" ON "Subscription"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_invoiceNumber_key" ON "Invoice"("invoiceNumber");

-- CreateIndex
CREATE INDEX "Invoice_tenantId_idx" ON "Invoice"("tenantId");

-- CreateIndex
CREATE INDEX "Invoice_status_idx" ON "Invoice"("status");

-- CreateIndex
CREATE INDEX "Invoice_paymentOrderId_idx" ON "Invoice"("paymentOrderId");

-- CreateIndex
CREATE INDEX "Invoice_rechargeRequestId_idx" ON "Invoice"("rechargeRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceCurrency_invoiceId_key" ON "InvoiceCurrency"("invoiceId");

-- CreateIndex
CREATE INDEX "InvoiceCurrency_tenantId_createdAt_idx" ON "InvoiceCurrency"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "InvoiceCurrency_invoiceCurrency_idx" ON "InvoiceCurrency"("invoiceCurrency");

-- CreateIndex
CREATE INDEX "InvoiceCurrency_displayCurrency_idx" ON "InvoiceCurrency"("displayCurrency");

-- CreateIndex
CREATE UNIQUE INDEX "ApiKey_keyHash_key" ON "ApiKey"("keyHash");

-- CreateIndex
CREATE INDEX "ApiKey_tenantId_idx" ON "ApiKey"("tenantId");

-- CreateIndex
CREATE INDEX "ApiKey_keyHash_idx" ON "ApiKey"("keyHash");

-- CreateIndex
CREATE INDEX "ApiRequestLog_tenantId_createdAt_idx" ON "ApiRequestLog"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "ApiRequestLog_apiKeyId_createdAt_idx" ON "ApiRequestLog"("apiKeyId", "createdAt");

-- CreateIndex
CREATE INDEX "ApiRequestLog_statusCode_idx" ON "ApiRequestLog"("statusCode");

-- CreateIndex
CREATE INDEX "AiUsage_tenantId_idx" ON "AiUsage"("tenantId");

-- CreateIndex
CREATE INDEX "AiUsage_model_idx" ON "AiUsage"("model");

-- CreateIndex
CREATE INDEX "AiUsage_createdAt_idx" ON "AiUsage"("createdAt");

-- CreateIndex
CREATE INDEX "KnowledgeBaseEntry_tenantId_status_idx" ON "KnowledgeBaseEntry"("tenantId", "status");

-- CreateIndex
CREATE INDEX "KnowledgeBaseEntry_tenantId_category_idx" ON "KnowledgeBaseEntry"("tenantId", "category");

-- CreateIndex
CREATE INDEX "KnowledgeBaseEntry_tenantId_updatedAt_idx" ON "KnowledgeBaseEntry"("tenantId", "updatedAt");

-- CreateIndex
CREATE INDEX "KnowledgeBaseEntry_tenantId_lastEmbeddedAt_idx" ON "KnowledgeBaseEntry"("tenantId", "lastEmbeddedAt");

-- CreateIndex
CREATE INDEX "AiAgent_tenantId_status_idx" ON "AiAgent"("tenantId", "status");

-- CreateIndex
CREATE INDEX "AiAgent_tenantId_updatedAt_idx" ON "AiAgent"("tenantId", "updatedAt");

-- CreateIndex
CREATE INDEX "AiAgent_tenantId_isDefault_status_idx" ON "AiAgent"("tenantId", "isDefault", "status");

-- CreateIndex
CREATE INDEX "AuditLog_tenantId_idx" ON "AuditLog"("tenantId");

-- CreateIndex
CREATE INDEX "AuditLog_userId_idx" ON "AuditLog"("userId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "CannedReply_tenantId_idx" ON "CannedReply"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "CannedReply_tenantId_shortcut_key" ON "CannedReply"("tenantId", "shortcut");

-- CreateIndex
CREATE INDEX "ConversationNote_conversationId_idx" ON "ConversationNote"("conversationId");

-- CreateIndex
CREATE INDEX "ConversationNote_tenantId_idx" ON "ConversationNote"("tenantId");

-- CreateIndex
CREATE INDEX "Service_tenantId_idx" ON "Service"("tenantId");

-- CreateIndex
CREATE INDEX "Service_isActive_idx" ON "Service"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Appointment_reviewRequestCampaignId_key" ON "Appointment"("reviewRequestCampaignId");

-- CreateIndex
CREATE INDEX "Appointment_tenantId_scheduledAt_idx" ON "Appointment"("tenantId", "scheduledAt");

-- CreateIndex
CREATE INDEX "Appointment_tenantId_assignedAgentId_scheduledAt_idx" ON "Appointment"("tenantId", "assignedAgentId", "scheduledAt");

-- CreateIndex
CREATE INDEX "Appointment_contactId_idx" ON "Appointment"("contactId");

-- CreateIndex
CREATE INDEX "Appointment_status_idx" ON "Appointment"("status");

-- CreateIndex
CREATE INDEX "Appointment_reminderSentAt_idx" ON "Appointment"("reminderSentAt");

-- CreateIndex
CREATE INDEX "Appointment_postVisitSentAt_idx" ON "Appointment"("postVisitSentAt");

-- CreateIndex
CREATE INDEX "Appointment_reviewRequestOptInAt_idx" ON "Appointment"("reviewRequestOptInAt");

-- CreateIndex
CREATE INDEX "FlowRun_tenantId_idx" ON "FlowRun"("tenantId");

-- CreateIndex
CREATE INDEX "FlowRun_flowId_idx" ON "FlowRun"("flowId");

-- CreateIndex
CREATE INDEX "FlowRun_conversationId_idx" ON "FlowRun"("conversationId");

-- CreateIndex
CREATE INDEX "FlowRun_status_resumeAt_idx" ON "FlowRun"("status", "resumeAt");

-- CreateIndex
CREATE UNIQUE INDEX "Branding_tenantId_key" ON "Branding"("tenantId");

-- CreateIndex
CREATE INDEX "Branding_tenantId_idx" ON "Branding"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "FlowTemplate_slug_key" ON "FlowTemplate"("slug");

-- CreateIndex
CREATE INDEX "FlowTemplate_industry_idx" ON "FlowTemplate"("industry");

-- CreateIndex
CREATE INDEX "FlowTemplate_isPublic_idx" ON "FlowTemplate"("isPublic");

-- CreateIndex
CREATE UNIQUE INDEX "DemoTenant_tenantId_key" ON "DemoTenant"("tenantId");

-- CreateIndex
CREATE INDEX "DemoTenant_createdByPartnerId_idx" ON "DemoTenant"("createdByPartnerId");

-- CreateIndex
CREATE INDEX "DemoTenant_expiresAt_idx" ON "DemoTenant"("expiresAt");

-- CreateIndex
CREATE INDEX "DemoTenant_tenantId_idx" ON "DemoTenant"("tenantId");

-- CreateIndex
CREATE INDEX "ComplianceCheck_tenantId_scope_createdAt_idx" ON "ComplianceCheck"("tenantId", "scope", "createdAt");

-- CreateIndex
CREATE INDEX "ComplianceCheck_tenantId_verdict_idx" ON "ComplianceCheck"("tenantId", "verdict");

-- CreateIndex
CREATE INDEX "ComplianceCheck_tenantId_contentHash_idx" ON "ComplianceCheck"("tenantId", "contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "ComplianceEscalation_tenantId_key" ON "ComplianceEscalation"("tenantId");

-- CreateIndex
CREATE INDEX "ComplianceEscalation_stage_idx" ON "ComplianceEscalation"("stage");

-- CreateIndex
CREATE INDEX "ComplianceEscalation_pendingSuspendConfirmation_idx" ON "ComplianceEscalation"("pendingSuspendConfirmation");

-- CreateIndex
CREATE UNIQUE INDEX "AnalyticsReportSchedule_scheduleKey_key" ON "AnalyticsReportSchedule"("scheduleKey");

-- CreateIndex
CREATE INDEX "AnalyticsReportSchedule_enabled_nextRunAt_idx" ON "AnalyticsReportSchedule"("enabled", "nextRunAt");

-- CreateIndex
CREATE INDEX "AnalyticsReportSchedule_scope_tenantId_idx" ON "AnalyticsReportSchedule"("scope", "tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "UserDevice_fcmToken_key" ON "UserDevice"("fcmToken");

-- CreateIndex
CREATE INDEX "UserDevice_userId_idx" ON "UserDevice"("userId");

-- CreateIndex
CREATE INDEX "UserDevice_tenantId_idx" ON "UserDevice"("tenantId");

-- CreateIndex
CREATE INDEX "SupportTicket_tenantId_status_idx" ON "SupportTicket"("tenantId", "status");

-- CreateIndex
CREATE INDEX "SupportTicket_status_priority_idx" ON "SupportTicket"("status", "priority");

-- CreateIndex
CREATE INDEX "SupportTicket_updatedAt_idx" ON "SupportTicket"("updatedAt");

-- CreateIndex
CREATE INDEX "SupportTicketMessage_ticketId_createdAt_idx" ON "SupportTicketMessage"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "DripSequence_tenantId_status_idx" ON "DripSequence"("tenantId", "status");

-- CreateIndex
CREATE INDEX "DripSequence_trigger_status_idx" ON "DripSequence"("trigger", "status");

-- CreateIndex
CREATE INDEX "DripEnrollment_tenantId_status_idx" ON "DripEnrollment"("tenantId", "status");

-- CreateIndex
CREATE INDEX "DripEnrollment_status_nextStepAt_idx" ON "DripEnrollment"("status", "nextStepAt");

-- CreateIndex
CREATE UNIQUE INDEX "DripEnrollment_sequenceId_contactId_key" ON "DripEnrollment"("sequenceId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "MetaAdsConnection_tenantId_key" ON "MetaAdsConnection"("tenantId");

-- CreateIndex
CREATE INDEX "MetaAdsLeadForm_tenantId_isActive_idx" ON "MetaAdsLeadForm"("tenantId", "isActive");

-- CreateIndex
CREATE INDEX "MetaAdsLeadForm_isActive_lastFetchedAt_idx" ON "MetaAdsLeadForm"("isActive", "lastFetchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MetaAdsLeadForm_tenantId_formId_key" ON "MetaAdsLeadForm"("tenantId", "formId");

-- CreateIndex
CREATE INDEX "MetaAdsAudience_tenantId_status_idx" ON "MetaAdsAudience"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MetaAdsAudience_tenantId_name_key" ON "MetaAdsAudience"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "GoogleAdsConnection_tenantId_key" ON "GoogleAdsConnection"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "AdsOAuthState_stateHash_key" ON "AdsOAuthState"("stateHash");

-- CreateIndex
CREATE INDEX "AdsOAuthState_tenantId_provider_createdAt_idx" ON "AdsOAuthState"("tenantId", "provider", "createdAt");

-- CreateIndex
CREATE INDEX "AdsOAuthState_expiresAt_consumedAt_idx" ON "AdsOAuthState"("expiresAt", "consumedAt");

-- CreateIndex
CREATE INDEX "CustomerHealthScore_tenantId_assessedAt_idx" ON "CustomerHealthScore"("tenantId", "assessedAt" DESC);

-- CreateIndex
CREATE INDEX "CustomerHealthScore_tier_assessedAt_idx" ON "CustomerHealthScore"("tier", "assessedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "CustomerHealthScore_tenantId_dayKey_key" ON "CustomerHealthScore"("tenantId", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformActionItem_dedupeKey_key" ON "PlatformActionItem"("dedupeKey");

-- CreateIndex
CREATE INDEX "PlatformActionItem_status_severity_createdAt_idx" ON "PlatformActionItem"("status", "severity", "createdAt");

-- CreateIndex
CREATE INDEX "PlatformActionItem_targetTenantId_status_idx" ON "PlatformActionItem"("targetTenantId", "status");

-- CreateIndex
CREATE INDEX "PlatformActionItem_code_createdAt_idx" ON "PlatformActionItem"("code", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Proposal_shareToken_key" ON "Proposal"("shareToken");

-- CreateIndex
CREATE INDEX "Proposal_partnerTenantId_createdAt_idx" ON "Proposal"("partnerTenantId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Proposal_partnerTenantId_status_idx" ON "Proposal"("partnerTenantId", "status");

-- CreateIndex
CREATE INDEX "ContactRetentionScore_tenantId_tier_score_idx" ON "ContactRetentionScore"("tenantId", "tier", "score");

-- CreateIndex
CREATE INDEX "ContactRetentionScore_tenantId_assessedAt_idx" ON "ContactRetentionScore"("tenantId", "assessedAt" DESC);

-- CreateIndex
CREATE INDEX "ContactRetentionScore_contactId_assessedAt_idx" ON "ContactRetentionScore"("contactId", "assessedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "ContactRetentionScore_tenantId_contactId_dayKey_key" ON "ContactRetentionScore"("tenantId", "contactId", "dayKey");

-- CreateIndex
CREATE UNIQUE INDEX "RetentionConfig_tenantId_key" ON "RetentionConfig"("tenantId");

-- CreateIndex
CREATE INDEX "RetentionConfig_mode_idx" ON "RetentionConfig"("mode");

-- CreateIndex
CREATE INDEX "DomainHealthSample_domainId_observedAt_idx" ON "DomainHealthSample"("domainId", "observedAt" DESC);

-- CreateIndex
CREATE INDEX "DomainHealthSample_tenantId_observedAt_idx" ON "DomainHealthSample"("tenantId", "observedAt" DESC);

-- CreateIndex
CREATE INDEX "DomainHealthSample_partnerTenantId_outcome_observedAt_idx" ON "DomainHealthSample"("partnerTenantId", "outcome", "observedAt" DESC);

-- CreateIndex
CREATE INDEX "SecretVaultEntry_scope_tenantId_idx" ON "SecretVaultEntry"("scope", "tenantId");

-- CreateIndex
CREATE INDEX "SecretVaultEntry_scope_tenantId_provider_idx" ON "SecretVaultEntry"("scope", "tenantId", "provider");

-- CreateIndex
CREATE INDEX "SecretVaultEntry_tenantId_status_idx" ON "SecretVaultEntry"("tenantId", "status");

-- CreateIndex
CREATE INDEX "AiProviderConfig_scope_tenantId_idx" ON "AiProviderConfig"("scope", "tenantId");

-- CreateIndex
CREATE INDEX "AiProviderConfig_scope_tenantId_kind_status_priority_idx" ON "AiProviderConfig"("scope", "tenantId", "kind", "status", "priority");

-- CreateIndex
CREATE INDEX "AiProviderConfig_secretId_idx" ON "AiProviderConfig"("secretId");

-- CreateIndex
CREATE INDEX "LandingPage_tenantId_status_idx" ON "LandingPage"("tenantId", "status");

-- CreateIndex
CREATE INDEX "LandingPage_tenantId_updatedAt_idx" ON "LandingPage"("tenantId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LandingPage_tenantId_slug_key" ON "LandingPage"("tenantId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "BrandKit_tenantId_key" ON "BrandKit"("tenantId");

-- CreateIndex
CREATE INDEX "Integration_tenantId_status_idx" ON "Integration"("tenantId", "status");

-- CreateIndex
CREATE INDEX "Integration_tenantId_provider_idx" ON "Integration"("tenantId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationOAuthState_stateHash_key" ON "IntegrationOAuthState"("stateHash");

-- CreateIndex
CREATE INDEX "IntegrationOAuthState_tenantId_provider_createdAt_idx" ON "IntegrationOAuthState"("tenantId", "provider", "createdAt");

-- CreateIndex
CREATE INDEX "IntegrationOAuthState_expiresAt_consumedAt_idx" ON "IntegrationOAuthState"("expiresAt", "consumedAt");

-- CreateIndex
CREATE INDEX "IntegrationSyncRun_tenantId_startedAt_idx" ON "IntegrationSyncRun"("tenantId", "startedAt");

-- CreateIndex
CREATE INDEX "IntegrationSyncRun_integrationId_startedAt_idx" ON "IntegrationSyncRun"("integrationId", "startedAt");

-- CreateIndex
CREATE INDEX "IntegrationSyncRun_status_startedAt_idx" ON "IntegrationSyncRun"("status", "startedAt");

-- CreateIndex
CREATE INDEX "IntegrationObjectLink_tenantId_objectType_updatedAt_idx" ON "IntegrationObjectLink"("tenantId", "objectType", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationObjectLink_integrationId_objectType_localId_key" ON "IntegrationObjectLink"("integrationId", "objectType", "localId");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationObjectLink_integrationId_objectType_remoteId_key" ON "IntegrationObjectLink"("integrationId", "objectType", "remoteId");

-- CreateIndex
CREATE UNIQUE INDEX "CallLog_providerCallId_key" ON "CallLog"("providerCallId");

-- CreateIndex
CREATE INDEX "CallLog_tenantId_startedAt_idx" ON "CallLog"("tenantId", "startedAt");

-- CreateIndex
CREATE INDEX "CallLog_tenantId_contactId_idx" ON "CallLog"("tenantId", "contactId");

-- CreateIndex
CREATE INDEX "CallLog_tenantId_direction_idx" ON "CallLog"("tenantId", "direction");

-- CreateIndex
CREATE INDEX "CallLog_tenantId_status_createdAt_idx" ON "CallLog"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CallLog_tenantId_idempotencyKey_key" ON "CallLog"("tenantId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "VirtualNumber_tenantId_status_idx" ON "VirtualNumber"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "VirtualNumber_tenantId_phoneNumber_key" ON "VirtualNumber"("tenantId", "phoneNumber");

-- CreateIndex
CREATE UNIQUE INDEX "AiPromptTemplate_key_key" ON "AiPromptTemplate"("key");

-- CreateIndex
CREATE INDEX "AiPromptTemplate_category_isActive_idx" ON "AiPromptTemplate"("category", "isActive");

-- CreateIndex
CREATE INDEX "CmsContent_type_status_sortOrder_idx" ON "CmsContent"("type", "status", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CmsContent_type_slug_locale_key" ON "CmsContent"("type", "slug", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "ManagedServicePackage_key_key" ON "ManagedServicePackage"("key");

-- CreateIndex
CREATE INDEX "ManagedServicePackage_isActive_sortOrder_idx" ON "ManagedServicePackage"("isActive", "sortOrder");

-- CreateIndex
CREATE INDEX "ManagedServiceEngagement_tenantId_status_idx" ON "ManagedServiceEngagement"("tenantId", "status");

-- CreateIndex
CREATE INDEX "ManagedServiceEngagement_packageId_idx" ON "ManagedServiceEngagement"("packageId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditRule_action_key" ON "CreditRule"("action");

-- CreateIndex
CREATE INDEX "CreditRule_isActive_idx" ON "CreditRule"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "PlanPricingDefault_scope_planName_key" ON "PlanPricingDefault"("scope", "planName");

-- CreateIndex
CREATE UNIQUE INDEX "AiTemplateCategory_key_key" ON "AiTemplateCategory"("key");

-- CreateIndex
CREATE INDEX "AiTemplateCategory_enabled_sortOrder_idx" ON "AiTemplateCategory"("enabled", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "AiWorkloadRoute_workload_key" ON "AiWorkloadRoute"("workload");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentGatewaySetting_gateway_key" ON "PaymentGatewaySetting"("gateway");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentNotificationTemplate_event_key" ON "PaymentNotificationTemplate"("event");

-- CreateIndex
CREATE INDEX "PartnerCommission_partnerTenantId_status_idx" ON "PartnerCommission"("partnerTenantId", "status");

-- CreateIndex
CREATE INDEX "PartnerCommission_customerTenantId_idx" ON "PartnerCommission"("customerTenantId");

-- CreateIndex
CREATE INDEX "PartnerCommission_settlementId_idx" ON "PartnerCommission"("settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerCommission_sourceType_sourceId_key" ON "PartnerCommission"("sourceType", "sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerTaxProfile_partnerTenantId_key" ON "PartnerTaxProfile"("partnerTenantId");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSettlement_idempotencyKey_key" ON "PartnerSettlement"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSettlement_taxDocumentNumber_key" ON "PartnerSettlement"("taxDocumentNumber");

-- CreateIndex
CREATE INDEX "PartnerSettlement_partnerTenantId_status_periodEnd_idx" ON "PartnerSettlement"("partnerTenantId", "status", "periodEnd");

-- CreateIndex
CREATE INDEX "PartnerSettlement_status_periodEnd_idx" ON "PartnerSettlement"("status", "periodEnd");

-- CreateIndex
CREATE INDEX "PartnerCoupon_tenantId_status_createdAt_idx" ON "PartnerCoupon"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerCoupon_tenantId_code_key" ON "PartnerCoupon"("tenantId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerCouponRedemption_paymentOrderId_key" ON "PartnerCouponRedemption"("paymentOrderId");

-- CreateIndex
CREATE INDEX "PartnerCouponRedemption_couponId_status_idx" ON "PartnerCouponRedemption"("couponId", "status");

-- CreateIndex
CREATE INDEX "PartnerCouponRedemption_customerTenantId_couponId_status_idx" ON "PartnerCouponRedemption"("customerTenantId", "couponId", "status");

-- CreateIndex
CREATE INDEX "PartnerCouponRedemption_partnerTenantId_createdAt_idx" ON "PartnerCouponRedemption"("partnerTenantId", "createdAt");

-- CreateIndex
CREATE INDEX "AiVisibilityQuery_tenantId_isActive_idx" ON "AiVisibilityQuery"("tenantId", "isActive");

-- CreateIndex
CREATE INDEX "AiVisibilityCheck_queryId_checkedAt_idx" ON "AiVisibilityCheck"("queryId", "checkedAt");

-- CreateIndex
CREATE INDEX "AiVisibilityCheck_tenantId_checkedAt_idx" ON "AiVisibilityCheck"("tenantId", "checkedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CsatResponse_conversationId_key" ON "CsatResponse"("conversationId");

-- CreateIndex
CREATE INDEX "CsatResponse_tenantId_createdAt_idx" ON "CsatResponse"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "CsatResponse_tenantId_agentId_createdAt_idx" ON "CsatResponse"("tenantId", "agentId", "createdAt");

-- CreateIndex
CREATE INDEX "HelpArticle_tenantId_status_idx" ON "HelpArticle"("tenantId", "status");

-- CreateIndex
CREATE INDEX "HelpArticle_tenantId_category_idx" ON "HelpArticle"("tenantId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "HelpArticle_tenantId_locale_slug_key" ON "HelpArticle"("tenantId", "locale", "slug");

-- CreateIndex
CREATE INDEX "HelpCategory_tenantId_locale_idx" ON "HelpCategory"("tenantId", "locale");

-- CreateIndex
CREATE UNIQUE INDEX "HelpCategory_tenantId_locale_slug_key" ON "HelpCategory"("tenantId", "locale", "slug");

-- CreateIndex
CREATE INDEX "Label_tenantId_idx" ON "Label"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Label_tenantId_name_key" ON "Label"("tenantId", "name");

-- CreateIndex
CREATE INDEX "CustomAttribute_tenantId_appliesTo_idx" ON "CustomAttribute"("tenantId", "appliesTo");

-- CreateIndex
CREATE UNIQUE INDEX "CustomAttribute_tenantId_appliesTo_key_key" ON "CustomAttribute"("tenantId", "appliesTo", "key");

-- CreateIndex
CREATE INDEX "Macro_tenantId_idx" ON "Macro"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "Macro_tenantId_name_key" ON "Macro"("tenantId", "name");

-- CreateIndex
CREATE INDEX "AutomationRule_tenantId_eventType_idx" ON "AutomationRule"("tenantId", "eventType");

-- CreateIndex
CREATE UNIQUE INDEX "AutomationRule_tenantId_name_key" ON "AutomationRule"("tenantId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessHours_tenantId_key" ON "BusinessHours"("tenantId");

-- CreateIndex
CREATE INDEX "QrCode_tenantId_idx" ON "QrCode"("tenantId");

-- CreateIndex
CREATE INDEX "ContactGroup_tenantId_idx" ON "ContactGroup"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ContactGroup_tenantId_name_key" ON "ContactGroup"("tenantId", "name");

-- CreateIndex
CREATE INDEX "ContactGroupMember_groupId_idx" ON "ContactGroupMember"("groupId");

-- CreateIndex
CREATE INDEX "ContactGroupMember_contactId_idx" ON "ContactGroupMember"("contactId");

-- CreateIndex
CREATE INDEX "ContactGroupMember_tenantId_idx" ON "ContactGroupMember"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ContactGroupMember_groupId_contactId_key" ON "ContactGroupMember"("groupId", "contactId");

-- CreateIndex
CREATE INDEX "WhatsAppForm_tenantId_idx" ON "WhatsAppForm"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppFormResponse_flowToken_key" ON "WhatsAppFormResponse"("flowToken");

-- CreateIndex
CREATE INDEX "WhatsAppFormResponse_tenantId_formId_submittedAt_idx" ON "WhatsAppFormResponse"("tenantId", "formId", "submittedAt");

-- CreateIndex
CREATE INDEX "WhatsAppFormResponse_tenantId_contactId_idx" ON "WhatsAppFormResponse"("tenantId", "contactId");

-- CreateIndex
CREATE INDEX "WhatsAppFormResponse_tenantId_conversationId_idx" ON "WhatsAppFormResponse"("tenantId", "conversationId");

-- CreateIndex
CREATE INDEX "Segment_tenantId_idx" ON "Segment"("tenantId");

-- CreateIndex
CREATE INDEX "ChatWidget_tenantId_idx" ON "ChatWidget"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "SmsConfig_tenantId_key" ON "SmsConfig"("tenantId");

-- CreateIndex
CREATE INDEX "SmsMessage_tenantId_createdAt_idx" ON "SmsMessage"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentTask_tenantId_status_idx" ON "AgentTask"("tenantId", "status");

-- CreateIndex
CREATE INDEX "AgentTask_assigneeId_idx" ON "AgentTask"("assigneeId");

-- CreateIndex
CREATE UNIQUE INDEX "InstagramAccount_tenantId_key" ON "InstagramAccount"("tenantId");

-- CreateIndex
CREATE INDEX "InstagramAutoReply_tenantId_idx" ON "InstagramAutoReply"("tenantId");

-- CreateIndex
CREATE INDEX "CallAssistant_tenantId_status_idx" ON "CallAssistant"("tenantId", "status");

-- CreateIndex
CREATE INDEX "SocialAccount_tenantId_idx" ON "SocialAccount"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "SocialAccount_tenantId_platform_handle_key" ON "SocialAccount"("tenantId", "platform", "handle");

-- CreateIndex
CREATE INDEX "SocialPost_tenantId_status_scheduledAt_idx" ON "SocialPost"("tenantId", "status", "scheduledAt");

-- CreateIndex
CREATE INDEX "CallFlow_tenantId_isActive_idx" ON "CallFlow"("tenantId", "isActive");

-- CreateIndex
CREATE INDEX "CommerceCatalog_tenantId_idx" ON "CommerceCatalog"("tenantId");

-- CreateIndex
CREATE INDEX "CatalogProduct_tenantId_catalogId_idx" ON "CatalogProduct"("tenantId", "catalogId");

-- CreateIndex
CREATE UNIQUE INDEX "CatalogProduct_catalogId_retailerId_key" ON "CatalogProduct"("catalogId", "retailerId");

-- CreateIndex
CREATE INDEX "Order_tenantId_status_idx" ON "Order"("tenantId", "status");

-- CreateIndex
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");

-- CreateIndex
CREATE INDEX "SecuritySignal_lastSeenAt_idx" ON "SecuritySignal"("lastSeenAt");

-- CreateIndex
CREATE INDEX "SecuritySignal_kind_lastSeenAt_idx" ON "SecuritySignal"("kind", "lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "SecuritySignal_kind_fingerprint_route_bucketStart_key" ON "SecuritySignal"("kind", "fingerprint", "route", "bucketStart");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_tenantId_idx" ON "Notification"("tenantId");

-- CreateIndex
CREATE INDEX "Notification_createdAt_idx" ON "Notification"("createdAt");

-- AddForeignKey
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_parentTenantId_fkey" FOREIGN KEY ("parentTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WabaNumber" ADD CONSTRAINT "WabaNumber_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductAddOn" ADD CONSTRAINT "ProductAddOn_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerProductAccess" ADD CONSTRAINT "PartnerProductAccess_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerProductAccess" ADD CONSTRAINT "PartnerProductAccess_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerProductAccess" ADD CONSTRAINT "CustomerProductAccess_customerTenantId_fkey" FOREIGN KEY ("customerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerProductAccess" ADD CONSTRAINT "CustomerProductAccess_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerProductAccess" ADD CONSTRAINT "CustomerProductAccess_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderHealthSample" ADD CONSTRAINT "ProviderHealthSample_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderIncident" ADD CONSTRAINT "ProviderIncident_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderIncident" ADD CONSTRAINT "ProviderIncident_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "ProviderRoute"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderRoute" ADD CONSTRAINT "ProviderRoute_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageEvent" ADD CONSTRAINT "UsageEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerCurrencySetting" ADD CONSTRAINT "CustomerCurrencySetting_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCurrencySetting" ADD CONSTRAINT "PartnerCurrencySetting_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalTranslation" ADD CONSTRAINT "PortalTranslation_translationKeyId_fkey" FOREIGN KEY ("translationKeyId") REFERENCES "TranslationKey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortalTranslation" ADD CONSTRAINT "PortalTranslation_languageCode_fkey" FOREIGN KEY ("languageCode") REFERENCES "Language"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerLanguageSetting" ADD CONSTRAINT "CustomerLanguageSetting_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerLanguageSetting" ADD CONSTRAINT "PartnerLanguageSetting_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TranslationJob" ADD CONSTRAINT "TranslationJob_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TranslationJob" ADD CONSTRAINT "TranslationJob_targetLanguageCode_fkey" FOREIGN KEY ("targetLanguageCode") REFERENCES "Language"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Domain" ADD CONSTRAINT "Domain_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Domain" ADD CONSTRAINT "Domain_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteLabelInfrastructureConfig" ADD CONSTRAINT "WhiteLabelInfrastructureConfig_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteLabelRemediationRun" ADD CONSTRAINT "WhiteLabelRemediationRun_configId_fkey" FOREIGN KEY ("configId") REFERENCES "WhiteLabelInfrastructureConfig"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteLabelRemediationRun" ADD CONSTRAINT "WhiteLabelRemediationRun_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhiteLabelRemediationRun" ADD CONSTRAINT "WhiteLabelRemediationRun_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TwoFactorRecoveryCode" ADD CONSTRAINT "TwoFactorRecoveryCode_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_assignedTeamId_fkey" FOREIGN KEY ("assignedTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppNotificationPreference" ADD CONSTRAINT "WhatsAppNotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppNotificationPreference" ADD CONSTRAINT "WhatsAppNotificationPreference_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformStaffPolicy" ADD CONSTRAINT "PlatformStaffPolicy_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformOperationRun" ADD CONSTRAINT "PlatformOperationRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppNotificationDelivery" ADD CONSTRAINT "WhatsAppNotificationDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppNotificationDelivery" ADD CONSTRAINT "WhatsAppNotificationDelivery_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserFeatureOverride" ADD CONSTRAINT "UserFeatureOverride_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OAuthAccount" ADD CONSTRAINT "OAuthAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NpsResponse" ADD CONSTRAINT "NpsResponse_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NpsResponse" ADD CONSTRAINT "NpsResponse_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpTask" ADD CONSTRAINT "FollowUpTask_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpTask" ADD CONSTRAINT "FollowUpTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpTask" ADD CONSTRAINT "FollowUpTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpTask" ADD CONSTRAINT "FollowUpTask_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FollowUpTask" ADD CONSTRAINT "FollowUpTask_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumberMigration" ADD CONSTRAINT "NumberMigration_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_wabaNumberId_fkey" FOREIGN KEY ("wabaNumberId") REFERENCES "WabaNumber"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WhatsAppTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES "Message"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "WhatsAppTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatbotFlow" ADD CONSTRAINT "ChatbotFlow_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Webhook" ADD CONSTRAINT "Webhook_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentWebhookLog" ADD CONSTRAINT "PaymentWebhookLog_paymentOrderId_fkey" FOREIGN KEY ("paymentOrderId") REFERENCES "PaymentOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditLine" ADD CONSTRAINT "CreditLine_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RechargeRequest" ADD CONSTRAINT "RechargeRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletRiskAssessment" ADD CONSTRAINT "WalletRiskAssessment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletRiskAssessment" ADD CONSTRAINT "WalletRiskAssessment_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletTransaction" ADD CONSTRAINT "WalletTransaction_counterpartyWalletId_fkey" FOREIGN KEY ("counterpartyWalletId") REFERENCES "Wallet"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletCurrencyLedger" ADD CONSTRAINT "WalletCurrencyLedger_walletTransactionId_fkey" FOREIGN KEY ("walletTransactionId") REFERENCES "WalletTransaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletCurrencyLedger" ADD CONSTRAINT "WalletCurrencyLedger_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletCurrencyLedger" ADD CONSTRAINT "WalletCurrencyLedger_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceCurrency" ADD CONSTRAINT "InvoiceCurrency_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceCurrency" ADD CONSTRAINT "InvoiceCurrency_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiKey" ADD CONSTRAINT "ApiKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiRequestLog" ADD CONSTRAINT "ApiRequestLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApiRequestLog" ADD CONSTRAINT "ApiRequestLog_apiKeyId_fkey" FOREIGN KEY ("apiKeyId") REFERENCES "ApiKey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsage" ADD CONSTRAINT "AiUsage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KnowledgeBaseEntry" ADD CONSTRAINT "KnowledgeBaseEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAgent" ADD CONSTRAINT "AiAgent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CannedReply" ADD CONSTRAINT "CannedReply_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationNote" ADD CONSTRAINT "ConversationNote_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Service" ADD CONSTRAINT "Service_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_reviewRequestCampaignId_fkey" FOREIGN KEY ("reviewRequestCampaignId") REFERENCES "Campaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlowRun" ADD CONSTRAINT "FlowRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Branding" ADD CONSTRAINT "Branding_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoTenant" ADD CONSTRAINT "DemoTenant_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoTenant" ADD CONSTRAINT "DemoTenant_createdByPartnerId_fkey" FOREIGN KEY ("createdByPartnerId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceCheck" ADD CONSTRAINT "ComplianceCheck_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceEscalation" ADD CONSTRAINT "ComplianceEscalation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsReportSchedule" ADD CONSTRAINT "AnalyticsReportSchedule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportTicketMessage" ADD CONSTRAINT "SupportTicketMessage_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "SupportTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripSequence" ADD CONSTRAINT "DripSequence_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripEnrollment" ADD CONSTRAINT "DripEnrollment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripEnrollment" ADD CONSTRAINT "DripEnrollment_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "DripSequence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DripEnrollment" ADD CONSTRAINT "DripEnrollment_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaAdsConnection" ADD CONSTRAINT "MetaAdsConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaAdsLeadForm" ADD CONSTRAINT "MetaAdsLeadForm_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaAdsAudience" ADD CONSTRAINT "MetaAdsAudience_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoogleAdsConnection" ADD CONSTRAINT "GoogleAdsConnection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdsOAuthState" ADD CONSTRAINT "AdsOAuthState_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerHealthScore" ADD CONSTRAINT "CustomerHealthScore_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformActionItem" ADD CONSTRAINT "PlatformActionItem_targetTenantId_fkey" FOREIGN KEY ("targetTenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Proposal" ADD CONSTRAINT "Proposal_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactRetentionScore" ADD CONSTRAINT "ContactRetentionScore_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactRetentionScore" ADD CONSTRAINT "ContactRetentionScore_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetentionConfig" ADD CONSTRAINT "RetentionConfig_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetentionConfig" ADD CONSTRAINT "RetentionConfig_winbackSequenceId_fkey" FOREIGN KEY ("winbackSequenceId") REFERENCES "DripSequence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DomainHealthSample" ADD CONSTRAINT "DomainHealthSample_domainId_fkey" FOREIGN KEY ("domainId") REFERENCES "Domain"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecretVaultEntry" ADD CONSTRAINT "SecretVaultEntry_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiProviderConfig" ADD CONSTRAINT "AiProviderConfig_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LandingPage" ADD CONSTRAINT "LandingPage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Integration" ADD CONSTRAINT "Integration_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationOAuthState" ADD CONSTRAINT "IntegrationOAuthState_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationSyncRun" ADD CONSTRAINT "IntegrationSyncRun_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationSyncRun" ADD CONSTRAINT "IntegrationSyncRun_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationObjectLink" ADD CONSTRAINT "IntegrationObjectLink_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationObjectLink" ADD CONSTRAINT "IntegrationObjectLink_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CallLog" ADD CONSTRAINT "CallLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualNumber" ADD CONSTRAINT "VirtualNumber_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedServiceEngagement" ADD CONSTRAINT "ManagedServiceEngagement_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManagedServiceEngagement" ADD CONSTRAINT "ManagedServiceEngagement_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "ManagedServicePackage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCommission" ADD CONSTRAINT "PartnerCommission_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "PartnerSettlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerTaxProfile" ADD CONSTRAINT "PartnerTaxProfile_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSettlement" ADD CONSTRAINT "PartnerSettlement_partnerTenantId_fkey" FOREIGN KEY ("partnerTenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCoupon" ADD CONSTRAINT "PartnerCoupon_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerCouponRedemption" ADD CONSTRAINT "PartnerCouponRedemption_paymentOrderId_fkey" FOREIGN KEY ("paymentOrderId") REFERENCES "PaymentOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiVisibilityQuery" ADD CONSTRAINT "AiVisibilityQuery_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiVisibilityCheck" ADD CONSTRAINT "AiVisibilityCheck_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiVisibilityCheck" ADD CONSTRAINT "AiVisibilityCheck_queryId_fkey" FOREIGN KEY ("queryId") REFERENCES "AiVisibilityQuery"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
