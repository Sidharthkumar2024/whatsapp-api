DROP TRIGGER IF EXISTS "Conversation_apply_custom_attribute_defaults" ON "Conversation";
DROP TRIGGER IF EXISTS "Contact_apply_custom_attribute_defaults" ON "Contact";
DROP FUNCTION IF EXISTS "applyCustomAttributeDefaults"();

ALTER TABLE "Conversation"
  DROP COLUMN IF EXISTS "customFields";

ALTER TABLE "CustomAttribute"
  DROP COLUMN IF EXISTS "defaultValue";
