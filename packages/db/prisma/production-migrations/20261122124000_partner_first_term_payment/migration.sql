-- Legacy partners keep their original tier grace policy.
ALTER TABLE "Tenant" ADD COLUMN "partnerFirstTermPaymentRequired" BOOLEAN NOT NULL DEFAULT false;
