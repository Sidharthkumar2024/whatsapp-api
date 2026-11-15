-- Additive: per-business Razorpay payment-link webhook (ADR-083).
ALTER TYPE "IntegrationProvider" ADD VALUE IF NOT EXISTS 'RAZORPAY';
