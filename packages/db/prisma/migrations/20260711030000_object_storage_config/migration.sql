-- SuperAdmin-managed S3/R2 object storage config (single platform row). The
-- secret access key is envelope-encrypted at rest. Additive; no data touched.
CREATE TABLE "ObjectStorageConfig" (
    "id" TEXT NOT NULL,
    "bucket" TEXT NOT NULL DEFAULT '',
    "region" TEXT NOT NULL DEFAULT '',
    "endpoint" TEXT,
    "publicBaseUrl" TEXT NOT NULL DEFAULT '',
    "forcePathStyle" BOOLEAN NOT NULL DEFAULT false,
    "accessKeyId" TEXT NOT NULL DEFAULT '',
    "secretAccessKeyCipher" TEXT,
    "secretAccessKeyLast4" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ObjectStorageConfig_pkey" PRIMARY KEY ("id")
);
