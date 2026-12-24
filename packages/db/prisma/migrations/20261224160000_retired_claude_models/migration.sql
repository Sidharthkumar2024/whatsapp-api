-- Anthropic has retired the Claude 3 models AI agents could pick (ADR-135). Move saved agents to current ones.
UPDATE "AiAgent" SET "model" = 'claude-haiku-5-5' WHERE "provider" = 'anthropic' AND "model" LIKE 'claude-3%haiku%';
UPDATE "AiAgent" SET "model" = 'claude-sonnet-5-6' WHERE "provider" = 'anthropic' AND "model" LIKE 'claude-3%';
