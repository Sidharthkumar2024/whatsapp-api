import { describe, expect, it } from "vitest";
import { COMMERCE_STARTER_PROVIDERS, getCommerceStarterCatalog } from "@nexaflow/shared";
import { createFlowSchema, validateFlowDefinition, validateIncomingTrigger } from "./flow/flowValidation";
import { simulateFlow } from "./flow/simulator";
import { buildFlowJson } from "./whatsappFlowJson";
import { normalizeQuestions } from "./whatsappForm.service";
import { assertTemplateContentPolicy, buildMetaTemplatePayload, variableNumbers } from "./whatsappTemplate.service";

const catalog = COMMERCE_STARTER_PROVIDERS.flatMap(getCommerceStarterCatalog);
const templates = catalog.filter((entry) => entry.kind === "template");
const chatbots = catalog.filter((entry) => entry.kind === "chatbot");
const forms = catalog.filter((entry) => entry.kind === "form");

it("uses unique stable IDs and includes all three draft types per commerce connector", () => {
  expect(new Set(catalog.map((entry) => entry.id)).size).toBe(catalog.length);
  for (const provider of COMMERCE_STARTER_PROVIDERS) {
    const items = getCommerceStarterCatalog(provider);
    expect(new Set(items.map((item) => item.kind))).toEqual(new Set(["template", "chatbot", "form"]));
    expect(items.every((item) => item.provider === provider && item.id.startsWith(`${provider}-${item.kind}-`))).toBe(true);
  }
});

describe("commerce starter rendering", () => {
  it.each(templates)("builds the template draft $id with ordered examples", ({ draft }) => {
    assertTemplateContentPolicy(draft);
    expect(draft.name).toMatch(/^[a-z0-9_]+$/);
    expect(variableNumbers(draft.bodyText)).toHaveLength(draft.samples.body.length);
    const body = buildMetaTemplatePayload(draft).components.find((component) => component.type === "BODY");
    expect(body?.example).toEqual({ body_text: [draft.samples.body] });
  });

  it.each(chatbots)("validates the chatbot definition $id", ({ provider, draft }) => {
    const parsed = createFlowSchema.parse({ ...draft, definition: { nodes: draft.nodes } });
    expect(parsed).toMatchObject({ isActive: false, isPublished: false });
    validateIncomingTrigger(parsed.trigger, parsed.triggerKeywords, parsed.definition.nodes);
    validateFlowDefinition(parsed.definition, true);
    if (draft.trigger === "keyword") {
      expect(draft.triggerKeywords.length).toBeGreaterThan(0);
      const preview = simulateFlow({ nodes: JSON.stringify(draft.nodes), edges: null }, { triggerText: draft.triggerKeywords[0] });
      expect(preview.awaitingReply?.nodeId).toBe("reference");
      const reply = simulateFlow({ nodes: JSON.stringify(draft.nodes), edges: null }, { replies: [{ nodeId: "reference", kind: "text", text: "AWB80342" }] });
      expect(reply.savedAnswers?.reference).toBe("AWB80342");
      expect(reply.steps.map((step) => step.nodeId)).toContain("notify");
    }
    for (const node of draft.nodes) {
      if (node.type !== "SEND_TEMPLATE") continue;
      const template = templates.find((item) => item.provider === provider && item.draft.name === node.config.templateName);
      expect(template?.draft.language).toBe(node.config.languageCode);
      expect(node.config.bodyParams).toHaveLength(template?.draft.samples.body.length ?? -1);
      expect(["shopify_order_fulfilled", "cod_order_created", "shopify_payment_failed", "shiprocket_shipment_status"]).toContain(draft.trigger);
    }
  });

  it.each(forms)("renders all form draft fields for $id", ({ draft }) => {
    const questions = normalizeQuestions(draft.questions);
    expect(questions.map(({ label }) => label)).toEqual(draft.questions.map(({ label }) => label));
    const flow = buildFlowJson({ ...draft, questions });
    const footer = flow.screens[0].layout.children.find((component) => component.type === "Footer");
    expect(footer?.["on-click-action"]).toMatchObject({ name: "complete" });
    const action = footer?.["on-click-action"] as { payload?: object } | undefined;
    expect(Object.keys(action?.payload ?? {})).toHaveLength(draft.questions.length);
  });
});
