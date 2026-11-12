export const QUICK_REPLY_VARIABLES = ["name", "first_name", "phone", "agent_name"] as const;

interface QuickReplyContext {
  contactName?: string | null;
  contactPhone?: string | null;
  agentName?: string | null;
}

export function renderQuickReply(text: string, context: QuickReplyContext): string {
  const name = context.contactName?.trim();
  const values: Record<(typeof QUICK_REPLY_VARIABLES)[number], string | undefined> = {
    name,
    first_name: name?.split(/\s+/, 1)[0],
    phone: context.contactPhone?.trim(),
    agent_name: context.agentName?.trim(),
  };

  return text.replace(/(?<!\{)\{\{\s*(name|first_name|phone|agent_name)\s*\}\}(?!\})/g,
    (token, key: keyof typeof values) => values[key] || token);
}
