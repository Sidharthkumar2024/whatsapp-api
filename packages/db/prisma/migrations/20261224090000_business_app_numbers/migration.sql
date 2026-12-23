-- Numbers that stay in the WhatsApp Business app while connected here (ADR-126).
ALTER TABLE "WabaNumber"
  ADD COLUMN "onBusinessApp" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "appConnectedAt" TIMESTAMP(3),
  ADD COLUMN "appDisconnectedAt" TIMESTAMP(3),
  ADD COLUMN "appContactsRequestedAt" TIMESTAMP(3),
  ADD COLUMN "appHistoryRequestedAt" TIMESTAMP(3),
  ADD COLUMN "appContactsAdded" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "appHistoryProgress" INTEGER,
  ADD COLUMN "appHistoryDeclined" BOOLEAN NOT NULL DEFAULT false;

-- Written on the phone, not in this inbox.
ALTER TABLE "Message" ADD COLUMN "sentFromApp" BOOLEAN NOT NULL DEFAULT false;
