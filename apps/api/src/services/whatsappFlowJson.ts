import type { FormQuestion, FormScreen } from "./whatsappForm.service";

// =====================================================================
// Maps a WhatsApp Form (Google-Form-style questions) → Meta WhatsApp Flow JSON
// (the payload the Flows API consumes). Each question maps to a component.
// A Footer advances to the next screen or returns every answer on submission.
// Ref: Meta "Flow JSON" — SingleColumnLayout + components.
// =====================================================================

const SCREEN_TITLE_MAX = 30;
// Meta stops accepting new forms on older versions; see the Flows changelog.
export const FLOW_JSON_VERSION = "7.3";
export const MAX_SCREEN_COMPONENTS = 50;
const OPTION_TITLE_MAX = 30;
const LABEL_MAX: Partial<Record<FormQuestion["type"], number>> = {
  DATE: 40, MULTIPLE_CHOICE: 30, CHECKBOXES: 30,
};
const HINT_TYPES: FormQuestion["type"][] = ["SHORT_ANSWER", "EMAIL", "NUMBER", "PHONE", "PASSWORD", "PARAGRAPH", "DATE"];

function shorten(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`;
}

/** Pure: a Meta-safe component name from a question id (identifier chars only). */
export function fieldName(id: string): string {
  return `q_${id}`.replace(/[^A-Za-z0-9_]/g, "_");
}

function dataSource(options?: string[]): { id: string; title: string; description?: string }[] {
  return (options ?? []).map((o, i) => ({
    id: String(i), title: shorten(o, OPTION_TITLE_MAX), ...(o.length > OPTION_TITLE_MAX && { description: o }),
  }));
}

/** The question as Meta components. One too long for Meta's label is shown in full above its field. */
function componentsFor(q: FormQuestion): Record<string, unknown>[] {
  const component = componentFor(q);
  if (!component) return [];
  return typeof component.name === "string" && q.label.length > (LABEL_MAX[q.type] ?? 20)
    ? [{ type: "TextBody", text: q.label }, component]
    : [component];
}

function componentFor(q: FormQuestion): Record<string, unknown> | null {
  const base = {
    name: fieldName(q.id), label: shorten(q.label || q.type, LABEL_MAX[q.type] ?? 20), required: q.required,
    ...(q.placeholder && HINT_TYPES.includes(q.type) && { "helper-text": q.placeholder }),
  };
  switch (q.type) {
    case "SHORT_ANSWER":
      return { type: "TextInput", "input-type": "text", ...base };
    case "EMAIL":
      return { type: "TextInput", "input-type": "email", ...base };
    case "NUMBER":
      return { type: "TextInput", "input-type": "number", ...base };
    case "PHONE":
      return { type: "TextInput", "input-type": "phone", ...base };
    case "PASSWORD":
      return { type: "TextInput", "input-type": "password", ...base };
    case "PARAGRAPH":
      return { type: "TextArea", ...base };
    case "DATE":
      return { type: "DatePicker", ...base };
    case "CAPTION":
      // Display-only: no name → not collected in the submit payload.
      return { type: "TextCaption", text: q.label || "" };
    case "MULTIPLE_CHOICE":
      return { type: "RadioButtonsGroup", ...base, "data-source": dataSource(q.options) };
    case "CHECKBOXES":
      return { type: "CheckboxGroup", ...base, "data-source": dataSource(q.options) };
    case "DROPDOWN":
      return { type: "Dropdown", ...base, "data-source": dataSource(q.options) };
    default:
      return null;
  }
}

export interface FlowJson {
  version: string;
  screens: Array<{
    id: string;
    title: string;
    terminal?: boolean;
    success?: boolean;
    data: Record<string, unknown>;
    layout: { type: "SingleColumnLayout"; children: Record<string, unknown>[] };
  }>;
}

/** Pure: build Meta Flow JSON for a form. */
export function buildFlowJson(form: {
  name: string;
  description?: string | null;
  questions: FormQuestion[];
  screens?: FormScreen[];
}): FlowJson {
  if (form.screens?.length) {
    return buildScreenFlow(form.screens, form.description);
  }
  const children: Record<string, unknown>[] = [];
  if (form.description?.trim()) {
    children.push({ type: "TextBody", text: form.description.trim() });
  }
  // Build components once; only input components (those with a `name`) are
  // collected back in the submit payload — display-only ones (TextCaption) are not.
  const payload: Record<string, string> = {};
  for (const q of form.questions) {
    for (const c of componentsFor(q)) {
      children.push(c);
      if (typeof c.name === "string") payload[c.name] = `\${form.${c.name}}`;
    }
  }
  children.push({
    type: "Footer",
    label: "Submit",
    "on-click-action": { name: "complete", payload },
  });

  return {
    version: FLOW_JSON_VERSION,
    screens: [
      {
        id: "FORM",
        title: (form.name || "Form").slice(0, SCREEN_TITLE_MAX),
        terminal: true,
        data: {},
        layout: { type: "SingleColumnLayout", children },
      },
    ],
  };
}

function buildScreenFlow(screens: FormScreen[], description?: string | null): FlowJson {
  // Each Next carries previous screen data together with the current inputs.
  // The terminal screen returns the same flat keys as legacy form replies.
  const priorFields: Record<string, unknown> = {};
  return {
    version: FLOW_JSON_VERSION,
    screens: screens.map((screen, index) => {
      const data = { ...priorFields };
      const payload = Object.fromEntries(Object.keys(data).map((key) => [key, `\${data.${key}}`]));
      const children: Record<string, unknown>[] = [];
      if (index === 0 && description?.trim()) {
        children.push({ type: "TextBody", text: description.trim() });
      }
      for (const question of screen.questions) {
        const components = componentsFor(question);
        children.push(...components);
        const component = components.at(-1);
        if (typeof component?.name !== "string") continue;
        const key = component.name;
        payload[key] = `\${form.${key}}`;
        priorFields[key] = question.type === "CHECKBOXES"
          ? { type: "array", items: { type: "string" }, __example__: [] }
          : { type: "string", __example__: "" };
      }
      const next = screens[index + 1];
      children.push({
        type: "Footer",
        label: screen.buttonLabel || (next ? "Continue" : "Submit"),
        "on-click-action": next
          ? { name: "navigate", next: { type: "screen", name: next.id }, payload }
          : { name: "complete", payload },
      });
      return {
        id: screen.id,
        title: (screen.title || "Form").slice(0, SCREEN_TITLE_MAX),
        ...(next ? {} : { terminal: true, success: true }),
        data,
        layout: { type: "SingleColumnLayout", children: [{ type: "Form", name: "form", children }] },
      };
    }),
  };
}

/** Pure: the name of the first screen that holds more than Meta shows, if any. */
export function overfullScreen(flow: FlowJson): string | null {
  const count = (children: Record<string, unknown>[]): number => children.reduce(
    (total, child) => total + 1 + (Array.isArray(child.children) ? count(child.children as Record<string, unknown>[]) : 0), 0);
  return flow.screens.find((screen) => count(screen.layout.children) > MAX_SCREEN_COMPONENTS)?.title ?? null;
}
