-- Autopilot approval queue: posts AI-drafted on a cadence land here for one-tap
-- operator approval before scheduling. Additive enum value; no data touched.
ALTER TYPE "GmbPostStatus" ADD VALUE IF NOT EXISTS 'PENDING_APPROVAL' AFTER 'DRAFT';
