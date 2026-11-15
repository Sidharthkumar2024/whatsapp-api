-- Add the Shiprocket tracking connector without changing existing Integration rows.
ALTER TYPE "IntegrationProvider" ADD VALUE IF NOT EXISTS 'SHIPROCKET';
