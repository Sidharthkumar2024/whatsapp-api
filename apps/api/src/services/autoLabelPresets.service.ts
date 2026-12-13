import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

/** Incoming-message rules only. Installing a preset never sends a message. */
export const AUTO_LABEL_PRESETS = [
  { key: "new-enquiry", label: "New enquiry", color: "#15803d", description: "Label a new WhatsApp conversation when its first customer message arrives.", keywords: [] },
  { key: "pricing-enquiry", label: "Pricing enquiry", color: "#7c3aed", description: "Label incoming WhatsApp messages containing price, quote or कीमत.", keywords: ["price", "quote", "कीमत"] },
  { key: "order-enquiry", label: "Order enquiry", color: "#2563eb", description: "Label incoming WhatsApp messages containing order or ऑर्डर.", keywords: ["order", "ऑर्डर"] },
  { key: "support-enquiry", label: "Support request", color: "#b45309", description: "Label incoming WhatsApp messages containing support, help or मदद.", keywords: ["support", "help", "मदद"] },
] as const;

function rulesFor(preset: (typeof AUTO_LABEL_PRESETS)[number]) {
  const words: readonly string[] = preset.keywords.length ? preset.keywords : [""];
  return words.map((keyword) => ({
    name: `Auto-label: ${preset.label}${keyword ? ` · ${keyword}` : ""}`,
    description: preset.description,
    eventType: keyword ? "MESSAGE_CREATED" : "CONVERSATION_CREATED",
    conditions: [
      { field: "channel", operator: "EQUALS", value: "whatsapp" },
      ...(keyword ? [{ field: "body", operator: "CONTAINS", value: keyword }] : []),
    ],
    actions: [{ type: "ADD_LABEL", value: preset.label }],
  }));
}

export function autoLabelPresetCatalog() {
  return AUTO_LABEL_PRESETS.map((preset) => ({ ...preset, ruleNames: rulesFor(preset).map((rule) => rule.name) }));
}

function sameJson(left: unknown, right: unknown): boolean {
  function stable(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stable(item)]));
    return value;
  }
  return JSON.stringify(stable(left)) === JSON.stringify(stable(right));
}

export async function installAutoLabelPreset(tenantId: string, userId: string, key: string) {
  const preset = AUTO_LABEL_PRESETS.find((item) => item.key === key);
  if (!preset) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Automatic label preset not found.");
  const definitions = rulesFor(preset);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const [existingLabel, existingRules] = await Promise.all([
          tx.label.findUnique({ where: { tenantId_name: { tenantId, name: preset.label } } }),
          tx.automationRule.findMany({ where: { tenantId, name: { in: definitions.map((rule) => rule.name) } } }),
        ]);
        // A customer may edit these rules after installing. Never replace their
        // conditions/actions or reactivate a rule they deliberately paused.
        for (const rule of existingRules) {
          const expected = definitions.find((item) => item.name === rule.name)!;
          if (rule.eventType !== expected.eventType || !sameJson(rule.conditions, expected.conditions) || !sameJson(rule.actions, expected.actions)) {
            throw new ApiError(ErrorCodes.CONFLICT, 409, `“${rule.name}” was customized. Manage it in the saved rules below.`);
          }
        }
        const label = existingLabel ?? await tx.label.create({ data: { tenantId, name: preset.label, color: preset.color, description: preset.description } });
        const rules: Array<{ id: string; name: string; active: boolean }> = existingRules.map(({ id, name, active }) => ({ id, name, active }));
        let createdRules = 0;
        for (const rule of definitions) {
          if (existingRules.some((saved) => saved.name === rule.name)) continue;
          const created = await tx.automationRule.create({ data: {
            tenantId, ...rule, conditions: rule.conditions as Prisma.InputJsonValue,
            actions: rule.actions as Prisma.InputJsonValue, active: true,
          }, select: { id: true, name: true, active: true } });
          rules.push(created);
          createdRules++;
        }
        if (!existingLabel || createdRules) await tx.auditLog.create({ data: {
          tenantId, userId, action: "CREATE", resource: "AutomaticLabelPreset", resourceId: `${tenantId}:${key}`,
          newValues: JSON.stringify({ preset: key, tenantId, label: label.name, createdRules, labelCreated: !existingLabel }),
          userAgent: "automatic-label-preset-installer",
        } });
        return { key, label: { id: label.id, name: label.name, color: label.color }, createdRules, labelCreated: !existingLabel, rules };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2034"].includes(error.code)) {
        if (attempt < 2) continue;
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Labels or rules changed. Refresh and try again.");
      }
      throw error;
    }
  }
  throw new ApiError(ErrorCodes.CONFLICT, 409, "Unable to install automatic labels. Refresh and try again.");
}
