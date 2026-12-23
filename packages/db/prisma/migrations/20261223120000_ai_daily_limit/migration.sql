-- Daily AI spending limit per business account, next to the monthly one.
ALTER TABLE "Tenant" ADD COLUMN "aiDailyCapCents" INTEGER, ADD COLUMN "aiDailyCapAlertedOn" TEXT;
