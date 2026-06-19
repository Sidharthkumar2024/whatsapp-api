-- Email-OTP as an alternative second factor alongside TOTP.
CREATE TYPE "TwoFactorMethod" AS ENUM ('TOTP', 'EMAIL');

ALTER TABLE "User" ADD COLUMN "twoFactorMethod" "TwoFactorMethod" NOT NULL DEFAULT 'TOTP';
ALTER TABLE "User" ADD COLUMN "emailOtpCodeHash" TEXT;
ALTER TABLE "User" ADD COLUMN "emailOtpExpiresAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "emailOtpAttempts" INTEGER NOT NULL DEFAULT 0;
