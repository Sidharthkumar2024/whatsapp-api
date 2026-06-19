-- 2FA email-OTP template fields on the platform SMTP config.
ALTER TABLE "SmtpConfig" ADD COLUMN "otpSubject" TEXT NOT NULL DEFAULT 'Your NexaFlow verification code';
ALTER TABLE "SmtpConfig" ADD COLUMN "otpTemplate" TEXT NOT NULL DEFAULT 'Your verification code is {{code}}. It expires in {{minutes}} minutes. If you did not request this, ignore this email.';
