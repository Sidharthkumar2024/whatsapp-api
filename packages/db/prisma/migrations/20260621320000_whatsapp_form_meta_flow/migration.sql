-- Store the Meta Flows API flow id once a form is published to WhatsApp.
ALTER TABLE "WhatsAppForm" ADD COLUMN "metaFlowId" TEXT;
