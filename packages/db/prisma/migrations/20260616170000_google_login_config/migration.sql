-- SuperAdmin-managed "Sign in with Google" (SSO) credentials.
CREATE TABLE "GoogleLoginConfig" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL DEFAULT '',
    "clientSecretCipher" TEXT,
    "clientSecretLast4" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "allowedDomains" TEXT NOT NULL DEFAULT '',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GoogleLoginConfig_pkey" PRIMARY KEY ("id")
);
