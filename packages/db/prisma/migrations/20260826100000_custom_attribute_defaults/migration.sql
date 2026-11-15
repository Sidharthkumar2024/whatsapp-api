ALTER TABLE "CustomAttribute"
  ADD COLUMN "defaultValue" JSONB;

ALTER TABLE "Conversation"
  ADD COLUMN "customFields" TEXT;

-- Apply tenant-defined defaults at the database boundary so every creation
-- path (API, inbound webhook, integrations, imports and createMany) observes
-- the same behavior. Explicit record values win over defaults.
CREATE OR REPLACE FUNCTION "applyCustomAttributeDefaults"()
RETURNS TRIGGER AS $$
DECLARE
  defaults JSONB;
  explicit_values JSONB;
  merged_values JSONB;
BEGIN
  SELECT COALESCE(jsonb_object_agg("key", "defaultValue"), '{}'::jsonb)
    INTO defaults
    FROM "CustomAttribute"
   WHERE "tenantId" = NEW."tenantId"
     AND "appliesTo" = TG_ARGV[0]
     AND "defaultValue" IS NOT NULL;

  explicit_values := COALESCE(NULLIF(NEW."customFields", '')::jsonb, '{}'::jsonb);
  merged_values := defaults || explicit_values;

  IF merged_values <> '{}'::jsonb THEN
    NEW."customFields" := merged_values::text;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Contact_apply_custom_attribute_defaults"
BEFORE INSERT ON "Contact"
FOR EACH ROW
EXECUTE FUNCTION "applyCustomAttributeDefaults"('CONTACT');

CREATE TRIGGER "Conversation_apply_custom_attribute_defaults"
BEFORE INSERT ON "Conversation"
FOR EACH ROW
EXECUTE FUNCTION "applyCustomAttributeDefaults"('CONVERSATION');
