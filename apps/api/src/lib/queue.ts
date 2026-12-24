import { Queue, Worker, JobsOptions, type QueueOptions, type RedisOptions } from "bullmq";
import type { BusinessNotificationEvent } from "../services/whatsappNotification.service";

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";

// BullMQ requires `maxRetriesPerRequest: null` on the underlying ioredis
// client. We pass the URL + flag and let BullMQ own the connection lifecycle.
export function getQueueConnection(): RedisOptions {
  return { url: REDIS_URL, maxRetriesPerRequest: null };
}

export const QueueNames = {
  CAMPAIGN_DISPATCH: "campaign-dispatch",
  APPOINTMENT_DISPATCH: "appointment-dispatch",
  BUSINESS_WHATSAPP_ALERTS: "business-whatsapp-alerts",
  FLOW_DISPATCH: "flow-dispatch",
  SLA_DISPATCH: "sla-dispatch",
  WEBHOOK_DELIVERY: "webhook-delivery",
  LEAD_FOLLOWUP_DISPATCH: "lead-followup-dispatch",
  WABA_TOKEN_EXPIRY: "waba-token-expiry",
  KNOWLEDGE_BASE_EMBEDDING: "knowledge-base-embedding",
  WALLET_RECONCILIATION: "wallet-reconciliation",
  WALLET_AUTO_RECHARGE: "wallet-auto-recharge",
  DRIP_DISPATCH: "drip-dispatch",
  LEAD_AUTOSCORE: "lead-autoscore",
  META_LEAD_SYNC: "meta-lead-sync",
  WALLET_RISK: "wallet-risk",
  PLATFORM_MONITOR: "platform-monitor",
  DOMAIN_HEALTH: "domain-health",
  ANALYTICS_REPORTS: "analytics-reports",
  TEMPLATE_STATUS_SYNC: "template-status-sync",
  SHEET_ROW_SEND: "sheet-row-send",
  LEAD_SOURCES: "lead-sources",
  INTEGRATION_SYNC: "integration-sync",
  SOCIAL_PUBLISH: "social-publish",
  SEARCH_INDEX: "search-index",
  DEMO_EXPIRY: "demo-expiry",
  AI_VISIBILITY: "ai-visibility",
  COMPLIANCE_ESCALATION: "compliance-escalation",
  FLOW_TIME_TRIGGERS: "flow-time-triggers",
  AUTO_REMINDERS: "auto-reminders",
  NATIVE_AI_REPLIES: "native-ai-replies",
  COMMENT_AUTOMATION: "comment-automation",
  SOCIAL_COMMENT_AUTOMATION: "social-comment-automation",
  YOUTUBE_LIVE_CHAT: "youtube-live-chat",
  TELEGRAM_WORK: "telegram-work",
  SMS_SCHEDULES: "sms-schedules",
  EMAIL_MARKETING: "email-marketing",
} as const;

export type QueueName = (typeof QueueNames)[keyof typeof QueueNames];

type CampaignDispatchData =
  | { campaignId: string; kind?: "retry" | "resume" }
  | { campaignId: string; kind: "scheduled"; scheduledFor: number };
interface CampaignScanData {
  kind: "scan-scheduled";
}
export type CampaignJobData = CampaignDispatchData | CampaignScanData;

interface AppointmentScanData {
  kind: "scan";
}
export type AppointmentJobData = AppointmentScanData;

export type BusinessWhatsAppAlertJobData = {
  tenantId: string;
  eventType: BusinessNotificationEvent;
  referenceId: string;
  details: string;
  recipientIds: string[];
  appointment?: { id: string; scheduledAt: string };
};

interface FlowScanData {
  kind: "scan";
}
export type FlowJobData = FlowScanData;

export type SlaJobData = { kind: "scan" };
export type LeadFollowUpJobData = { kind: "scan" };

interface WebhookDeliveryData {
  webhookLogId: string;
}
/** An event for a connected automation tool (Zapier, Make, Pabbly…). */
interface AutomationDeliveryData {
  automation: { tenantId: string; integrationId: string; event: string; id: string; occurredAt: string; data: Record<string, unknown> };
}
export type WebhookJobData = WebhookDeliveryData | AutomationDeliveryData;

export type WabaTokenExpiryJobData = { kind: "scan" };
export type TemplateStatusSyncJobData = { kind: "sweep" };
export type KnowledgeBaseEmbeddingJobData =
  | { tenantId: string; entryId: string }
  | { kind: "embed-stale"; tenantId: string; limit: number }
  | { kind: "resync-sources" };
export type WalletReconciliationJobData = { kind: "scan" };
export type ComplianceEscalationJobData = { kind: "scan" };
export type SearchIndexJobData = { kind: "sweep" };
export type DemoExpiryJobData = { kind: "sweep" };
export type AiVisibilityJobData = { kind: "sweep" };
export type SocialPublishJobData = { kind: "scan" };
export type DripJobData = { kind: "scan" };
export type LeadAutoScoreJobData = { kind: "scan" };
export type MetaLeadSyncJobData = { kind: "scan" };
export type WalletRiskJobData = { kind: "scan" } | { kind: "assess"; tenantId: string };
export type PlatformMonitorJobData =
  | { kind: "scan" }
  | { kind: "summary" };
export type WhiteLabelSetupEmailJob = { kind: "setup-email"; tenantId: string; domainId: string; ownerId: string };
export type DomainHealthJobData = { kind: "scan" } | { kind: "setup-retry" } | WhiteLabelSetupEmailJob;
export type AnalyticsReportJobData =
  | { kind: "scan" }
  | { kind: "send"; scheduleId: string };

const queueSingletons = new Map<string, Queue>();

export function makeBullJobId(...parts: Array<string | number>): string {
  return parts.map((part) => String(part).replace(/:/g, "_")).join("-");
}

function makeQueue<T>(name: string, options?: Pick<QueueOptions, "connection" | "skipWaitingForReady" | "skipVersionCheck">): Queue<T> {
  const existing = queueSingletons.get(name);
  if (existing) return existing as Queue<T>;
  const q = new Queue<T>(name, {
    connection: getQueueConnection(),
    ...options,
    defaultJobOptions: {
      // Keep last 1k completed for the /admin/queues view; drop older to
      // bound Redis memory.
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
      attempts: 3,
      backoff: { type: "exponential", delay: 5_000 },
    },
  });
  // Fail-fast producers handle command failures through their outbox sweep.
  if (options?.skipWaitingForReady) q.on("error", () => undefined);
  queueSingletons.set(name, q);
  return q;
}

export function getCampaignQueue(): Queue<CampaignJobData> {
  return makeQueue<CampaignJobData>(QueueNames.CAMPAIGN_DISPATCH);
}

export function getAppointmentQueue(): Queue<AppointmentJobData> {
  return makeQueue<AppointmentJobData>(QueueNames.APPOINTMENT_DISPATCH);
}

export function getBusinessWhatsAppAlertQueue(): Queue<BusinessWhatsAppAlertJobData> {
  return makeQueue<BusinessWhatsAppAlertJobData>(QueueNames.BUSINESS_WHATSAPP_ALERTS, {
    // The outbox handles retries, including calls made while Redis is starting.
    skipWaitingForReady: true,
    skipVersionCheck: true,
    connection: {
      ...getQueueConnection(),
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      commandTimeout: 2_000,
    },
  });
}

export function getReminderQueue(): Queue<{ kind: "scan" }> {
  return makeQueue<{ kind: "scan" }>(QueueNames.AUTO_REMINDERS);
}

export function getFlowTimeTriggerQueue(): Queue<{ kind: "scan" }> {
  return makeQueue<{ kind: "scan" }>(QueueNames.FLOW_TIME_TRIGGERS);
}

export function getFlowQueue(): Queue<FlowJobData> {
  return makeQueue<FlowJobData>(QueueNames.FLOW_DISPATCH);
}

export function getSlaQueue(): Queue<SlaJobData> {
  return makeQueue<SlaJobData>(QueueNames.SLA_DISPATCH);
}

export function getSocialPublishQueue(): Queue<SocialPublishJobData> {
  return makeQueue<SocialPublishJobData>(QueueNames.SOCIAL_PUBLISH);
}

export function getNativeAiReplyQueue(): Queue<{ kind: "scan" }> {
  return makeQueue<{ kind: "scan" }>(QueueNames.NATIVE_AI_REPLIES, {
    connection: { ...getQueueConnection(), maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000 },
  });
}

export function getCommentAutomationQueue(): Queue<{ kind: "scan" }> {
  return makeQueue<{ kind: "scan" }>(QueueNames.COMMENT_AUTOMATION, {
    connection: { ...getQueueConnection(), maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000 },
  });
}

export function getSocialCommentAutomationQueue(): Queue<{ kind: "scan" }> {
  return makeQueue<{ kind: "scan" }>(QueueNames.SOCIAL_COMMENT_AUTOMATION, {
    connection: { ...getQueueConnection(), maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000 },
  });
}

export function getYouTubeLiveChatQueue(): Queue<{ kind: "scan" }> {
  return makeQueue<{ kind: "scan" }>(QueueNames.YOUTUBE_LIVE_CHAT, {
    connection: { ...getQueueConnection(), maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000 },
  });
}

export function getTelegramWorkQueue(): Queue<{ kind: "scan" }> {
  return makeQueue<{ kind: "scan" }>(QueueNames.TELEGRAM_WORK, {
    connection: { ...getQueueConnection(), maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000 },
  });
}

export function getSmsScheduleQueue(): Queue<{ kind: "scan" }> {
  return makeQueue<{ kind: "scan" }>(QueueNames.SMS_SCHEDULES, {
    connection: { ...getQueueConnection(), maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000 },
  });
}

export function getEmailMarketingQueue(): Queue<{ kind: "scan" }> {
  return makeQueue<{ kind: "scan" }>(QueueNames.EMAIL_MARKETING, {
    connection: { ...getQueueConnection(), maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1000 },
  });
}

export function getWebhookQueue(): Queue<WebhookJobData> {
  return makeQueue<WebhookJobData>(QueueNames.WEBHOOK_DELIVERY);
}

export function getWabaTokenExpiryQueue(): Queue<WabaTokenExpiryJobData> {
  return makeQueue<WabaTokenExpiryJobData>(QueueNames.WABA_TOKEN_EXPIRY);
}


export function getTemplateStatusSyncQueue(): Queue<TemplateStatusSyncJobData> {
  return makeQueue<TemplateStatusSyncJobData>(QueueNames.TEMPLATE_STATUS_SYNC);
}

/** Lead sources: leftovers, reminders and IndiaMART fetches (ADR-107). */
export function getLeadSourceQueue(): Queue<{ kind: "sweep" }> {
  return makeQueue<{ kind: "sweep" }>(QueueNames.LEAD_SOURCES);
}

/** Google Sheets "send a template for each new row" sweep (ADR-084). */
export function getIntegrationSyncQueue(): Queue<{ kind: "sweep" }> {
  return makeQueue<{ kind: "sweep" }>(QueueNames.INTEGRATION_SYNC);
}

export function getSheetRowSendQueue(): Queue<{ kind: "sweep" }> {
  return makeQueue<{ kind: "sweep" }>(QueueNames.SHEET_ROW_SEND);
}

export function getSearchIndexQueue(): Queue<SearchIndexJobData> {
  return makeQueue<SearchIndexJobData>(QueueNames.SEARCH_INDEX);
}

export function getDemoExpiryQueue(): Queue<DemoExpiryJobData> {
  return makeQueue<DemoExpiryJobData>(QueueNames.DEMO_EXPIRY);
}

export function getAiVisibilityQueue(): Queue<AiVisibilityJobData> {
  return makeQueue<AiVisibilityJobData>(QueueNames.AI_VISIBILITY);
}

export function getLeadFollowUpQueue(): Queue<LeadFollowUpJobData> {
  return makeQueue<LeadFollowUpJobData>(QueueNames.LEAD_FOLLOWUP_DISPATCH);
}

export function getKnowledgeBaseEmbeddingQueue(): Queue<KnowledgeBaseEmbeddingJobData> {
  return makeQueue<KnowledgeBaseEmbeddingJobData>(
    QueueNames.KNOWLEDGE_BASE_EMBEDDING,
  );
}

export function getWalletReconciliationQueue(): Queue<WalletReconciliationJobData> {
  return makeQueue<WalletReconciliationJobData>(
    QueueNames.WALLET_RECONCILIATION,
  );
}

export function getWalletAutoRechargeQueue(): Queue<WalletReconciliationJobData> {
  return makeQueue<WalletReconciliationJobData>(QueueNames.WALLET_AUTO_RECHARGE);
}

export function getComplianceEscalationQueue(): Queue<ComplianceEscalationJobData> {
  return makeQueue<ComplianceEscalationJobData>(
    QueueNames.COMPLIANCE_ESCALATION,
  );
}

export function getDripQueue(): Queue<DripJobData> {
  return makeQueue<DripJobData>(QueueNames.DRIP_DISPATCH);
}

export function getLeadAutoScoreQueue(): Queue<LeadAutoScoreJobData> {
  return makeQueue<LeadAutoScoreJobData>(QueueNames.LEAD_AUTOSCORE);
}

export function getMetaLeadSyncQueue(): Queue<MetaLeadSyncJobData> {
  return makeQueue<MetaLeadSyncJobData>(QueueNames.META_LEAD_SYNC);
}

export function getWalletRiskQueue(): Queue<WalletRiskJobData> {
  return makeQueue<WalletRiskJobData>(QueueNames.WALLET_RISK);
}

export function getPlatformMonitorQueue(): Queue<PlatformMonitorJobData> {
  return makeQueue<PlatformMonitorJobData>(QueueNames.PLATFORM_MONITOR);
}

export function getDomainHealthQueue(): Queue<DomainHealthJobData> {
  return makeQueue<DomainHealthJobData>(QueueNames.DOMAIN_HEALTH);
}

export function getAnalyticsReportQueue(): Queue<AnalyticsReportJobData> {
  return makeQueue<AnalyticsReportJobData>(QueueNames.ANALYTICS_REPORTS);
}

// Test/shutdown helper. Closes the singleton + all registered workers.
const registeredWorkers = new Set<Worker>();

export function trackWorker(w: Worker): void {
  registeredWorkers.add(w);
}

export async function closeQueues(): Promise<void> {
  const workers = Array.from(registeredWorkers);
  registeredWorkers.clear();
  await Promise.allSettled(workers.map((w) => w.close()));
  const queues = Array.from(queueSingletons.values());
  queueSingletons.clear();
  await Promise.allSettled(queues.map((q) => q.close()));
}

export async function queueDepth(
  queue: Queue,
): Promise<{
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
}> {
  const counts = await queue.getJobCounts(
    "waiting",
    "active",
    "delayed",
    "failed",
    "completed",
  );
  return {
    waiting: counts.waiting ?? 0,
    active: counts.active ?? 0,
    delayed: counts.delayed ?? 0,
    failed: counts.failed ?? 0,
    completed: counts.completed ?? 0,
  };
}

export type { JobsOptions };
