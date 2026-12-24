-- Features a customer turned off for their own workspace (ADR-131).
ALTER TABLE "Tenant" ADD COLUMN "customerFeaturesOff" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
