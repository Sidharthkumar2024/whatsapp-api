// Shared types across NexaFlow AI platform

export { emailDesignSchema, emailBlockSchema, renderEmailDesign, emailDesignText, emailPreviewDocument, mergeEmailText, escapeEmailHtml, safeEmailUrl, emailMediaTenant, emailDesignBelongsToTenant, type EmailDesign, type EmailBlock, type EmailMergeValues } from "./emailDesign.js";

export { NEXADLY_ORIGINS, NEXTEDLY_ORIGINS, nextedlyWebHost, platformOriginsFor, platformWebHost, type NextedlyWebHost, type PlatformOrigins } from "./nextedlyOrigins.js";

// ============================================================================
// USER & AUTH TYPES
// ============================================================================

export enum UserRole {
  SUPER_ADMIN = "SUPER_ADMIN",
  WHITE_LABEL_ADMIN = "WHITE_LABEL_ADMIN",
  BUSINESS_ADMIN = "BUSINESS_ADMIN",
  TEAM_LEAD = "TEAM_LEAD",
  AGENT = "AGENT",
}

export enum UserStatus {
  ACTIVE = "ACTIVE",
  PENDING_EMAIL_VERIFICATION = "PENDING_EMAIL_VERIFICATION",
  SUSPENDED = "SUSPENDED",
  DELETED = "DELETED",
}

export enum PlatformRole {
  OWNER = "OWNER",
  OPERATIONS = "OPERATIONS",
  FINANCE = "FINANCE",
  SUPPORT = "SUPPORT",
  AUDITOR = "AUDITOR",
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  tenantId?: string;
  emailVerified?: Date;
  twoFactorEnabled: boolean;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuthSession {
  user: User;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

// ============================================================================
// TENANT TYPES
// ============================================================================

export enum TenantType {
  DIRECT = "DIRECT",
  WHITE_LABEL = "WHITE_LABEL",
  BUSINESS = "BUSINESS",
}

export enum TenantStatus {
  ACTIVE = "ACTIVE",
  SUSPENDED = "SUSPENDED",
  DELETED = "DELETED",
}

export enum DomainPortalType {
  PARTNER = "PARTNER",
  CUSTOMER = "CUSTOMER",
  DEMO = "DEMO",
  API = "API",
  TRACKING = "TRACKING",
}

export enum DomainDnsStatus {
  PENDING = "PENDING",
  CNAME_FOUND = "CNAME_FOUND",
  TXT_VERIFIED = "TXT_VERIFIED",
  FAILED = "FAILED",
}

export enum DomainSslStatus {
  PENDING = "PENDING",
  ACTIVE = "ACTIVE",
  FAILED = "FAILED",
}

export enum DomainStatus {
  PENDING_DNS = "PENDING_DNS",
  DNS_FOUND = "DNS_FOUND",
  TXT_VERIFIED = "TXT_VERIFIED",
  SSL_PENDING = "SSL_PENDING",
  SSL_ACTIVE = "SSL_ACTIVE",
  LIVE = "LIVE",
  FAILED = "FAILED",
  SUSPENDED = "SUSPENDED",
}

export interface Tenant {
  id: string;
  name: string;
  type: TenantType;
  status: TenantStatus;
  domain?: string;
  parentTenantId?: string;
  logoUrl?: string;
  brandColors?: Record<string, string>;
  customCss?: string;
  wabaId?: string;
  wabaPhoneNumber?: string;
  wabaDisplayPhoneNumber?: string;
  wabaQualityRating?: string;
  wabaMessagingLimitTier?: string;
  wabaAccountStatus?: string;
  wabaLastSyncedAt?: Date;
  wabaLastSyncError?: string;
  messageQuotaPerMonth: number;
  contactLimit: number;
  agentLimit: number;
  aiCreditsPerMonth: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface Domain {
  id: string;
  tenantId: string;
  partnerTenantId?: string | null;
  domain: string;
  portalType: DomainPortalType;
  verificationToken: string;
  cnameHost: string;
  cnameValue: string;
  txtHost: string;
  txtValue: string;
  dnsStatus: DomainDnsStatus;
  sslStatus: DomainSslStatus;
  status: DomainStatus;
  isPrimary: boolean;
  lastCheckedAt?: Date | null;
  lastError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export enum WalletStatus {
  ACTIVE = "ACTIVE",
  SUSPENDED = "SUSPENDED",
}

export enum WalletBillingMode {
  PREPAID = "PREPAID",
  POSTPAID = "POSTPAID",
}

export enum WalletType {
  WHATSAPP_USAGE = "WHATSAPP_USAGE",
  AI_CREDIT = "AI_CREDIT",
  PARTNER_CREDIT = "PARTNER_CREDIT",
}

export enum WalletTransactionType {
  CREDIT_ALLOCATION = "CREDIT_ALLOCATION",
  CREDIT_REVERSAL = "CREDIT_REVERSAL",
  MANUAL_ADJUSTMENT = "MANUAL_ADJUSTMENT",
  TRANSFER_IN = "TRANSFER_IN",
  TRANSFER_OUT = "TRANSFER_OUT",
  MESSAGE_DEBIT = "MESSAGE_DEBIT",
  AI_DEBIT = "AI_DEBIT",
  WORKFLOW_DEBIT = "WORKFLOW_DEBIT",
  EXPIRY = "EXPIRY",
  AUTO_RECHARGE = "AUTO_RECHARGE",
  /** Yearly wholesale price of a partner's customer account. */
  PARTNER_ACCOUNT_FEE = "PARTNER_ACCOUNT_FEE",
  PARTNER_TIER_FEE = "PARTNER_TIER_FEE",
  /** Customer refer-and-earn payout (ADR-080). */
  REFERRAL_PAYOUT = "REFERRAL_PAYOUT",
}

export enum WalletTransactionDirection {
  CREDIT = "CREDIT",
  DEBIT = "DEBIT",
}

export enum WhatsAppProviderKey {
  META = "META",
  GUPSHUP = "GUPSHUP",
  DIALOG_360 = "DIALOG_360",
  TWILIO = "TWILIO",
  HAPTIK = "HAPTIK",
}

export enum WhatsAppUsageCategory {
  MARKETING = "MARKETING",
  UTILITY = "UTILITY",
  AUTHENTICATION = "AUTHENTICATION",
  SERVICE = "SERVICE",
}

export enum UsageEventKind {
  WHATSAPP_MESSAGE = "WHATSAPP_MESSAGE",
  AI_CALL = "AI_CALL",
}

export enum UsageEventStatus {
  QUOTED = "QUOTED",
  AUTHORIZED = "AUTHORIZED",
  DEBITED = "DEBITED",
  BLOCKED = "BLOCKED",
  FAILED = "FAILED",
}

export interface Wallet {
  id: string;
  tenantId: string;
  type: WalletType;
  status: WalletStatus;
  billingMode: WalletBillingMode;
  balanceCredits: number;
  reservedCredits: number;
  creditLimit: number;
  lowBalanceThreshold: number;
  autoRechargeEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface WalletTransaction {
  id: string;
  walletId: string;
  tenantId: string;
  actorUserId?: string | null;
  type: WalletTransactionType;
  direction: WalletTransactionDirection;
  amountCredits: number;
  balanceAfterCredits: number;
  reason: string;
  referenceType?: string | null;
  referenceId?: string | null;
  counterpartyWalletId?: string | null;
  metadata?: Record<string, unknown> | null;
  createdAt: Date;
}

// ============================================================================
// CONTACT & LEAD TYPES
// ============================================================================

export interface Contact {
  id: string;
  tenantId: string;
  phoneNumber: string;
  name: string;
  email?: string;
  tags: string[];
  customFields?: Record<string, any>;
  optedOut: boolean;
  aiScore?: number;
  lastInteractionAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export enum LeadStatus {
  NEW = "NEW",
  QUALIFIED = "QUALIFIED",
  NEGOTIATION = "NEGOTIATION",
  PROPOSAL_SENT = "PROPOSAL_SENT",
  NEGOTIATION_FAILED = "NEGOTIATION_FAILED",
  CLOSED_WON = "CLOSED_WON",
  CLOSED_LOST = "CLOSED_LOST",
}

export enum LeadFollowUpStatus {
  RECOMMENDED = "RECOMMENDED",
  SCHEDULED = "SCHEDULED",
  SENT = "SENT",
  DISMISSED = "DISMISSED",
  FAILED = "FAILED",
}

export interface Lead {
  id: string;
  tenantId: string;
  contactId: string;
  contact?: Contact;
  title: string;
  description?: string;
  status: LeadStatus;
  value?: number;
  probability?: number; // AI probability of close (0-1)
  assigneeId?: string;
  teamId?: string;
  followUpStatus?: LeadFollowUpStatus;
  followUpPriority?: "low" | "medium" | "high" | string;
  followUpMessage?: string;
  followUpReason?: string;
  followUpDueAt?: Date;
  followUpRecommendedAt?: Date;
  followUpSentAt?: Date;
  followUpLastError?: string;
  closedAt?: Date;
  closedWonAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// ============================================================================
// CONVERSATION & MESSAGE TYPES
// ============================================================================

export enum MessageDirection {
  INBOUND = "INBOUND",
  OUTBOUND = "OUTBOUND",
}

export enum MessageStatus {
  PENDING = "PENDING",
  SENT = "SENT",
  DELIVERED = "DELIVERED",
  READ = "READ",
  FAILED = "FAILED",
}

export interface Message {
  id: string;
  conversationId: string;
  campaignId?: string;
  direction: MessageDirection;
  status: MessageStatus;
  content: string;
  mediaUrl?: string;
  mediaType?: "image" | "video" | "audio" | "document";
  metaMessageId?: string;
  aiGenerated: boolean;
  readAt?: Date;
  deliveredAt?: Date;
  failureReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Conversation {
  id: string;
  tenantId: string;
  contactId: string;
  contact?: Contact;
  agentId?: string;
  teamId?: string;
  lastMessageAt?: Date;
  isActive: boolean;
  messages?: Message[];
  createdAt: Date;
  updatedAt: Date;
}

// ============================================================================
// CAMPAIGN TYPES
// ============================================================================

export enum CampaignType {
  BROADCAST = "BROADCAST",
  REVIEW_REQUEST = "REVIEW_REQUEST",
  SCHEDULED = "SCHEDULED",
  TRIGGERED = "TRIGGERED",
  A_B_TEST = "A_B_TEST",
}

export enum CampaignStatus {
  DRAFT = "DRAFT",
  SCHEDULED = "SCHEDULED",
  RUNNING = "RUNNING",
  PAUSED = "PAUSED",
  COMPLETED = "COMPLETED",
  FAILED = "FAILED",
}

export interface Campaign {
  id: string;
  tenantId: string;
  name: string;
  description?: string;
  type: CampaignType;
  status: CampaignStatus;
  templateId: string;
  scheduledFor?: Date;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  clickCount: number;
  conversionCount: number;
  startedAt?: Date;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// ============================================================================
// TEMPLATE TYPES
// ============================================================================

export enum TemplateStatus {
  DRAFT = "DRAFT",
  SUBMITTED = "SUBMITTED",
  APPROVED = "APPROVED",
  REJECTED = "REJECTED",
  FLAGGED = "FLAGGED",
}

export enum ComplianceScope {
  CAMPAIGN = "CAMPAIGN",
  DRIP_STEP = "DRIP_STEP",
  TEMPLATE = "TEMPLATE",
  REPLY = "REPLY",
}

export enum ComplianceVerdict {
  PASS = "PASS",
  REVIEW = "REVIEW",
  BLOCK = "BLOCK",
}

export enum ComplianceMode {
  MANUAL = "MANUAL",
  ASSISTED = "ASSISTED",
  AUTOPILOT = "AUTOPILOT",
}

export interface WhatsAppTemplate {
  id: string;
  tenantId: string;
  name: string;
  metaTemplateId?: string;
  category: "MARKETING" | "OTP" | "ACCOUNT_UPDATE";
  language: string;
  headerText?: string;
  bodyText: string;
  footerText?: string;
  status: TemplateStatus;
  variants: string[];
  aiScoreApprovalChance?: number;
  messageCount: number;
  successRate?: number;
  createdAt: Date;
  updatedAt: Date;
}

// ============================================================================
// BILLING TYPES
// ============================================================================

export enum PlanName {
  STARTER = "STARTER",
  SOLO = "SOLO",
  GROWTH = "GROWTH",
  PRO = "PRO",
  PRO_PLUS = "PRO_PLUS",
  ENTERPRISE = "ENTERPRISE",
  CUSTOM = "CUSTOM",
}

export interface Plan {
  id: string;
  name: PlanName;
  displayName: string;
  description?: string;
  priceInPaisa: number; // Price in smallest currency unit
  messageQuota: number;
  contactLimit: number;
  agentLimit: number;
  aiCreditsPerMonth: number;
  chatbotEnabled: boolean;
  adsIntegrationEnabled: boolean;
  creativeStudioEnabled: boolean;
  apiAccessEnabled: boolean;
}

export enum SubscriptionStatus {
  ACTIVE = "ACTIVE",
  PAST_DUE = "PAST_DUE",
  CANCELLED = "CANCELLED",
  EXPIRED = "EXPIRED",
}

export interface Subscription {
  id: string;
  tenantId: string;
  planId: string;
  plan?: Plan;
  status: SubscriptionStatus;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  cancelledAt?: Date;
  razorpaySubscriptionId?: string;
  stripeSubscriptionId?: string;
}

// ============================================================================
// API RESPONSE TYPES
// ============================================================================

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface PaginationParams {
  page?: number;
  limit?: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

// ============================================================================
// ERROR TYPES
// ============================================================================

export class ApiError extends Error {
  constructor(
    public code: string,
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export const ErrorCodes = {
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  BAD_REQUEST: "BAD_REQUEST",
  CONFLICT: "CONFLICT",
  TOO_MANY_REQUESTS: "TOO_MANY_REQUESTS",
  INTERNAL_SERVER_ERROR: "INTERNAL_SERVER_ERROR",
  MULTI_TENANT_VIOLATION: "MULTI_TENANT_VIOLATION",
  TOKEN_EXPIRED: "TOKEN_EXPIRED",
  TOKEN_REVOKED: "TOKEN_REVOKED",
  QUOTA_EXCEEDED: "QUOTA_EXCEEDED",
  COMPLIANCE_BLOCKED: "COMPLIANCE_BLOCKED",
  EMAIL_NOT_VERIFIED: "EMAIL_NOT_VERIFIED",
  EMAIL_DELIVERY_UNAVAILABLE: "EMAIL_DELIVERY_UNAVAILABLE",
  INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
  IMPERSONATION_BLOCKED: "IMPERSONATION_BLOCKED",
  TWO_FACTOR_REQUIRED: "TWO_FACTOR_REQUIRED",
  // Public API (ADR-088)
  WINDOW_CLOSED: "WINDOW_CLOSED",
  OPTED_OUT: "OPTED_OUT",
  NUMBER_NOT_ALLOWED: "NUMBER_NOT_ALLOWED",
  NUMBER_NOT_FOUND: "NUMBER_NOT_FOUND",
} as const;

/**
 * Error codes the public API (`/api/public/v1`) can return, with when each
 * happens (ADR-088). The API reference page and the OpenAPI file both read
 * this list, so it is the one place to document a new code.
 */
export const PUBLIC_API_ERRORS: ReadonlyArray<{ status: number; code: string; meaning: string }> = [
  { status: 400, code: "BAD_REQUEST", meaning: "A field is missing or invalid. The message names the field." },
  { status: 401, code: "UNAUTHORIZED", meaning: "The API key is missing, wrong, or expired." },
  { status: 402, code: "QUOTA_EXCEEDED", meaning: "The wallet balance or plan limit doesn't cover this send." },
  { status: 403, code: "FORBIDDEN", meaning: "The account is paused, or its plan has no API access." },
  { status: 403, code: "OPTED_OUT", meaning: "The contact has opted out of messages." },
  { status: 403, code: "NUMBER_NOT_ALLOWED", meaning: "This key only sends from another WhatsApp number, or its number was removed." },
  { status: 404, code: "NOT_FOUND", meaning: "The record doesn't exist in this account." },
  { status: 404, code: "NUMBER_NOT_FOUND", meaning: "The wabaNumberId isn't a WhatsApp number in this account." },
  { status: 409, code: "WINDOW_CLOSED", meaning: "The contact hasn't messaged this number in the last 24 hours. Send an approved template instead." },
  { status: 409, code: "COMPLIANCE_BLOCKED", meaning: "The content was blocked by the account's compliance rules." },
  { status: 409, code: "CONFLICT", meaning: "The record already exists or changed. Read it again and retry." },
  { status: 429, code: "TOO_MANY_REQUESTS", meaning: "Too many requests. Wait the seconds in Retry-After." },
  { status: 500, code: "INTERNAL_SERVER_ERROR", meaning: "Something failed on our side. Retry later." },
];

/** Requests per minute for a new API key unless another limit is chosen (ADR-088). */
export const DEFAULT_API_KEY_RATE_LIMIT = 120;

// ============================================================================
// PERMISSIONS / RBAC
// ============================================================================

export const Permissions = {
  // Platform-wide (SuperAdmin only)
  PLATFORM_MANAGE: "platform:manage",
  PLATFORM_STAFF_MANAGE: "platform_staff:manage",
  TENANT_CREATE: "tenant:create",
  TENANT_DELETE: "tenant:delete",
  TENANT_IMPERSONATE: "tenant:impersonate",

  // Reseller
  CLIENT_CREATE: "client:create",
  CLIENT_DELETE: "client:delete",
  WHITELABEL_CONFIG: "whitelabel:config",

  // Business
  CAMPAIGN_CREATE: "campaign:create",
  CAMPAIGN_SEND: "campaign:send",
  CAMPAIGN_DELETE: "campaign:delete",
  CONTACT_CREATE: "contact:create",
  CONTACT_DELETE: "contact:delete",
  CONTACT_IMPORT: "contact:import",
  TEMPLATE_SUBMIT: "template:submit",
  FLOW_PUBLISH: "flow:publish",
  TEAM_MANAGE: "team:manage",
  WORKFORCE_MANAGE: "workforce:manage",
  BILLING_VIEW: "billing:view",
  BILLING_MANAGE: "billing:manage",
  WALLET_VIEW: "wallet:view",
  WALLET_MANAGE: "wallet:manage",
  WABA_CONFIGURE: "waba:configure",
  API_KEYS_MANAGE: "api_keys:manage",
  SECRET_VAULT_MANAGE: "secret_vault:manage",
  AI_PROVIDER_MANAGE: "ai_provider:manage",
  LANDING_PAGE_MANAGE: "landing_page:manage",
  INTEGRATION_MANAGE: "integration:manage",
  CALL_MANAGE: "call:manage",
  WHATSAPP_CALL_ANSWER: "whatsapp_call:answer",
  SOCIAL_MANAGE: "social:manage",
  COMMERCE_MANAGE: "commerce:manage",
  PROVIDER_ROUTE_MANAGE: "provider_route:manage",
  COMPLIANCE_REVIEW: "compliance:review",
  KNOWLEDGE_BASE_MANAGE: "knowledge_base:manage",
  AI_AGENT_MANAGE: "ai_agent:manage",
  SUPPORT_TICKET_VIEW: "support_ticket:view",
  SUPPORT_TICKET_MANAGE: "support_ticket:manage",
  DRIP_SEQUENCE_MANAGE: "drip_sequence:manage",
  META_ADS_VIEW: "meta_ads:view",
  META_ADS_MANAGE: "meta_ads:manage",
  GOOGLE_ADS_VIEW: "google_ads:view",
  GOOGLE_ADS_MANAGE: "google_ads:manage",

  // Agent
  CONVERSATION_READ: "conversation:read",
  CONVERSATION_REPLY: "conversation:reply",
  LEAD_UPDATE: "lead:update",
  CONTACT_READ: "contact:read",
} as const;

export type Permission = (typeof Permissions)[keyof typeof Permissions];

export const RolePermissions: Record<UserRole, Permission[]> = {
  [UserRole.SUPER_ADMIN]: Object.values(Permissions),
  [UserRole.WHITE_LABEL_ADMIN]: [
    Permissions.CLIENT_CREATE,
    Permissions.CLIENT_DELETE,
    Permissions.WHITELABEL_CONFIG,
    Permissions.TEAM_MANAGE,
    Permissions.BILLING_VIEW,
    Permissions.BILLING_MANAGE,
    Permissions.WALLET_VIEW,
    Permissions.WALLET_MANAGE,
    Permissions.CONTACT_READ,
    Permissions.SECRET_VAULT_MANAGE,
    Permissions.AI_PROVIDER_MANAGE,
    Permissions.SUPPORT_TICKET_VIEW,
    Permissions.SUPPORT_TICKET_MANAGE,
  ],
  [UserRole.BUSINESS_ADMIN]: [
    Permissions.CAMPAIGN_CREATE,
    Permissions.CAMPAIGN_SEND,
    Permissions.CAMPAIGN_DELETE,
    Permissions.CONTACT_CREATE,
    Permissions.CONTACT_DELETE,
    Permissions.CONTACT_IMPORT,
    Permissions.CONTACT_READ,
    Permissions.TEMPLATE_SUBMIT,
    Permissions.FLOW_PUBLISH,
    Permissions.TEAM_MANAGE,
    Permissions.WORKFORCE_MANAGE,
    Permissions.BILLING_VIEW,
    Permissions.WALLET_VIEW,
    Permissions.WABA_CONFIGURE,
    Permissions.API_KEYS_MANAGE,
    Permissions.SECRET_VAULT_MANAGE,
    Permissions.AI_PROVIDER_MANAGE,
    Permissions.LANDING_PAGE_MANAGE,
    Permissions.INTEGRATION_MANAGE,
    Permissions.CALL_MANAGE,
    Permissions.SOCIAL_MANAGE,
    Permissions.COMMERCE_MANAGE,
    Permissions.COMPLIANCE_REVIEW,
    Permissions.KNOWLEDGE_BASE_MANAGE,
    Permissions.AI_AGENT_MANAGE,
    Permissions.CONVERSATION_READ,
    Permissions.CONVERSATION_REPLY,
    Permissions.WHATSAPP_CALL_ANSWER,
    Permissions.LEAD_UPDATE,
    Permissions.SUPPORT_TICKET_VIEW,
    Permissions.SUPPORT_TICKET_MANAGE,
    Permissions.DRIP_SEQUENCE_MANAGE,
    Permissions.META_ADS_VIEW,
    Permissions.META_ADS_MANAGE,
    Permissions.GOOGLE_ADS_VIEW,
    Permissions.GOOGLE_ADS_MANAGE,
  ],
  [UserRole.TEAM_LEAD]: [
    Permissions.WORKFORCE_MANAGE,
    Permissions.CAMPAIGN_CREATE,
    Permissions.CAMPAIGN_SEND,
    Permissions.CONTACT_CREATE,
    Permissions.CONTACT_IMPORT,
    Permissions.CONTACT_READ,
    Permissions.COMPLIANCE_REVIEW,
    Permissions.KNOWLEDGE_BASE_MANAGE,
    Permissions.AI_AGENT_MANAGE,
    Permissions.CONVERSATION_READ,
    Permissions.CONVERSATION_REPLY,
    Permissions.WHATSAPP_CALL_ANSWER,
    Permissions.LEAD_UPDATE,
    Permissions.META_ADS_VIEW,
    Permissions.GOOGLE_ADS_VIEW,
  ],
  [UserRole.AGENT]: [
    Permissions.CONVERSATION_READ,
    Permissions.CONVERSATION_REPLY,
    Permissions.WHATSAPP_CALL_ANSWER,
    Permissions.LEAD_UPDATE,
    Permissions.CONTACT_READ,
  ],
};

// ============================================================================
// AUTH REQUEST/RESPONSE PAYLOADS
// ============================================================================

export interface LoginPayload {
  email: string;
  password: string;
  tenantSlug?: string;
}

export interface SignupPayload {
  email: string;
  password: string;
  name: string;
  companyName: string;
  selectedPlanName?: string;
}

export interface RequestPasswordResetPayload {
  email: string;
}

export interface ResetPasswordPayload {
  token: string;
  newPassword: string;
}

export interface VerifyEmailPayload {
  token: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface AuthUserPublic {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: UserStatus;
  tenantId: string | null;
  /** Partner-org sub-role. Null outside a WHITE_LABEL tenant; legacy null
   * partner members are interpreted as OWNER by the API. */
  partnerRole?: "OWNER" | "ADMIN" | "STAFF" | null;
  /** Least-privilege platform-operator role. Null outside SUPER_ADMIN;
   * pre-migration null SUPER_ADMIN rows are interpreted as OWNER. */
  platformRole?:
    | "OWNER"
    | "OPERATIONS"
    | "FINANCE"
    | "SUPPORT"
    | "AUDITOR"
    | null;
  emailVerified: boolean;
}

// ============================================================================
// WHATSAPP / META CLOUD API PAYLOADS
// ============================================================================

export interface MetaWebhookEntry {
  id: string;
  time?: number;
  changes: Array<{
    value: {
      // Present for message/status events; absent for WABA-level events
      // (e.g. template status updates), so both are optional.
      messaging_product?: "whatsapp";
      metadata?: { display_phone_number: string; phone_number_id: string };
      // A customer with a username may come without a phone (ADR-129).
      contacts?: Array<{ profile?: { name?: string; username?: string }; wa_id?: string; user_id?: string }>;
      messages?: Array<{
        from?: string;
        from_user_id?: string;
        system?: { type?: string; user_id?: string; previous_user_id?: string };
        id: string;
        timestamp: string;
        text?: { body: string };
        type: string;
        // Interactive replies (reply buttons / list selections). The `id` is
        // the stable payload a flow branches on; `title` is the shown label.
        interactive?: {
          type: string;
          button_reply?: { id: string; title: string };
          list_reply?: { id: string; title: string };
          // WhatsApp Flow (form) submission. `response_json` is a JSON string:
          // { "flow_token": "...", "q_<questionId>": <string | string[]>, ... }
          call_permission_reply?: { response?: string; is_permanent?: boolean; expiration_timestamp?: string | number; response_source?: string }; nfm_reply?: { name?: string; body?: string; response_json?: string };
        };
        // Legacy quick-reply button (template button taps).
        button?: { payload?: string; text?: string };
        // Reply-to context: present when the user quoted an earlier message.
        // `id` is the provider message id of the quoted message.
        context?: { from?: string; id?: string };
        // Click-to-WhatsApp ad attribution (Phase 2b). Present when the
        // user opened the conversation from a CTWA ad or FB post.
        referral?: {
          source_url?: string;
          source_id?: string;
          source_type?: string; // "ad" | "post"
          headline?: string;
          body?: string;
          media_type?: string;
          ctwa_clid?: string;
        };
      }>;
      statuses?: Array<{
        id: string;
        status: "sent" | "delivered" | "read" | "failed";
        timestamp: string;
        recipient_id: string;
        biz_opaque_callback_data?: string;
        errors?: Array<{
          code?: number;
          title?: string;
          message?: string;
          error_data?: { details?: string };
        }>;
      }>;
      // Template status updates (field === "message_template_status_update").
      message_template_id?: string | number;
      message_template_name?: string;
      message_template_language?: string;
      event?: string;
      reason?: string | null;
    };
    field: "messages" | "message_template_status_update" | "calls" | "account_update";
  }>;
}

export interface MetaWebhookBody {
  object: "whatsapp_business_account";
  entry: MetaWebhookEntry[];
}

// ============================================================================
// AI COPY GENERATION
// ============================================================================

export type AiTone =
  "professional" | "friendly" | "casual" | "urgent" | "playful";

export interface GenerateCopyPayload {
  prompt: string;
  channel:
    | "whatsapp"
    | "facebook_ad"
    | "google_ad"
    | "email"
    | "sms"
    | "instagram_caption";
  tone?: AiTone;
  variantCount?: number;
  brandName?: string;
  audienceDescription?: string;
}

export interface GeneratedCopyVariant {
  id: string;
  text: string;
  estimatedCtr?: number;
}

// WhatsApp interactive-message limits + validators (Meta policy).
export * from "./whatsappLimits";

export * from "./supportGuides";

export {
  COMMERCE_STARTER_PROVIDERS,
  COMMERCE_STARTER_PROVIDER_NAMES,
  getCommerceStarterCatalog,
  type CommerceStarterProvider,
  type CommerceStarterKind,
  type CommerceStarter,
  type CommerceTemplateStarter,
  type CommerceChatbotStarter,
  type CommerceChatbotTrigger,
  type CommerceFormStarter,
} from "./commerceStarters.js";

export * from "./whatsappCallingPolicy.js";
export * from "./whatsappCallingHistory.js";
export { smsSegments, isGsm7Text } from "./smsEncoding.js";
