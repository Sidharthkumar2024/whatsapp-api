-- Paid WhatsApp user notifications and aggregated server-security signals.

CREATE TYPE "WhatsAppNotificationEventType" AS ENUM (
  'LOGIN_ALERT',
  'INBOUND_REPLY',
  'REPORT_READY'
);

CREATE TYPE "WhatsAppNotificationDeliveryStatus" AS ENUM (
  'PENDING',
  'SENDING',
  'SENT',
  'FAILED',
  'SKIPPED'
);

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

ALTER TABLE "PlatformSetting"
  ADD COLUMN "whatsappNotificationsEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "loginAlertTemplateId" TEXT,
  ADD COLUMN "inboundReplyTemplateId" TEXT,
  ADD COLUMN "reportReadyTemplateId" TEXT;

CREATE UNIQUE INDEX "WhatsAppNotificationPreference_userId_key"
  ON "WhatsAppNotificationPreference"("userId");
CREATE INDEX "WhatsAppNotificationPreference_tenantId_idx"
  ON "WhatsAppNotificationPreference"("tenantId");

CREATE UNIQUE INDEX "WhatsAppNotificationDelivery_metaMessageId_key"
  ON "WhatsAppNotificationDelivery"("metaMessageId");
CREATE UNIQUE INDEX "WhatsAppNotificationDelivery_userId_eventType_referenceId_key"
  ON "WhatsAppNotificationDelivery"("userId", "eventType", "referenceId");
CREATE INDEX "WhatsAppNotificationDelivery_tenantId_createdAt_idx"
  ON "WhatsAppNotificationDelivery"("tenantId", "createdAt");
CREATE INDEX "WhatsAppNotificationDelivery_status_createdAt_idx"
  ON "WhatsAppNotificationDelivery"("status", "createdAt");

CREATE UNIQUE INDEX "SecuritySignal_kind_fingerprint_route_bucketStart_key"
  ON "SecuritySignal"("kind", "fingerprint", "route", "bucketStart");
CREATE INDEX "SecuritySignal_lastSeenAt_idx" ON "SecuritySignal"("lastSeenAt");
CREATE INDEX "SecuritySignal_kind_lastSeenAt_idx" ON "SecuritySignal"("kind", "lastSeenAt");

ALTER TABLE "WhatsAppNotificationPreference"
  ADD CONSTRAINT "WhatsAppNotificationPreference_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppNotificationPreference"
  ADD CONSTRAINT "WhatsAppNotificationPreference_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppNotificationDelivery"
  ADD CONSTRAINT "WhatsAppNotificationDelivery_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppNotificationDelivery"
  ADD CONSTRAINT "WhatsAppNotificationDelivery_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
