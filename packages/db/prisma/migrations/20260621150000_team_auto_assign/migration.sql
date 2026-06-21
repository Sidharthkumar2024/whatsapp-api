-- Team auto-assign toggle (Settings → Teams).
ALTER TABLE "Team" ADD COLUMN "allowAutoAssign" BOOLEAN NOT NULL DEFAULT true;
