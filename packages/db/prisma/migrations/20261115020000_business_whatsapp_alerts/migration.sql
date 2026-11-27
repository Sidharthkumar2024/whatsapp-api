ALTER TYPE "WhatsAppNotificationEventType" ADD VALUE 'NEW_CUSTOMER';
ALTER TYPE "WhatsAppNotificationEventType" ADD VALUE 'APPOINTMENT_BOOKED';
ALTER TYPE "WhatsAppNotificationEventType" ADD VALUE 'APPOINTMENT_REMINDER';
ALTER TYPE "WhatsAppNotificationEventType" ADD VALUE 'SHOPIFY_ORDER';
ALTER TYPE "WhatsAppNotificationEventType" ADD VALUE 'WOOCOMMERCE_ORDER';
ALTER TYPE "WhatsAppNotificationEventType" ADD VALUE 'SHIPROCKET_SHIPMENT';

ALTER TABLE "WhatsAppNotificationPreference"
  ADD COLUMN "newCustomer" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "appointmentBooked" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "appointmentReminder" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "shopifyOrder" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "wooCommerceOrder" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "shiprocketShipment" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "PlatformSetting"
  ADD COLUMN "newCustomerTemplateId" TEXT,
  ADD COLUMN "appointmentBookedTemplateId" TEXT,
  ADD COLUMN "appointmentReminderTemplateId" TEXT,
  ADD COLUMN "shopifyOrderTemplateId" TEXT,
  ADD COLUMN "wooCommerceOrderTemplateId" TEXT,
  ADD COLUMN "shiprocketShipmentTemplateId" TEXT;
