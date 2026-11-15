BEGIN;

-- Retain the previous migration and carry its credentials forward before
-- removing the obsolete storage. Abort if ownership cannot be established.
LOCK TABLE "Passkey", "UserPasskey" IN ACCESS EXCLUSIVE MODE;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM "Passkey" p
    LEFT JOIN "User" u ON u."id" = p."userId"
    WHERE u."tenantId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot migrate a legacy passkey without a workspace owner';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "Passkey" p
    JOIN "User" u ON u."id" = p."userId"
    JOIN "UserPasskey" current ON
      (current."rpId" = p."rpId" AND current."credentialId" = p."credentialId")
      OR current."id" = p."id"
    WHERE current."userId" <> p."userId"
      OR current."tenantId" <> u."tenantId"
      OR current."rpId" <> p."rpId"
      OR current."credentialId" <> p."credentialId"
      OR current."publicKey" <> p."publicKey"
  ) THEN
    RAISE EXCEPTION 'Cannot migrate a legacy passkey with conflicting ownership or credential data';
  END IF;
END $$;

INSERT INTO "UserPasskey" (
  "id", "userId", "tenantId", "rpId", "credentialId", "publicKey",
  "counter", "transports", "name", "createdAt", "lastUsedAt"
)
SELECT
  p."id", p."userId", u."tenantId", p."rpId", p."credentialId", p."publicKey",
  p."counter", p."transports", p."name", p."createdAt", p."lastUsedAt"
FROM "Passkey" p
JOIN "User" u ON u."id" = p."userId"
ON CONFLICT ("rpId", "credentialId") DO UPDATE
SET "counter" = GREATEST("UserPasskey"."counter", EXCLUDED."counter"),
    "lastUsedAt" = GREATEST("UserPasskey"."lastUsedAt", EXCLUDED."lastUsedAt");

DROP TABLE "Passkey";
COMMIT;
