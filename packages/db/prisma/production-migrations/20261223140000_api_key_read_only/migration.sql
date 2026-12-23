-- A key that may only read. Existing keys keep read and write.
ALTER TABLE "ApiKey" ADD COLUMN "readOnly" BOOLEAN NOT NULL DEFAULT false;
