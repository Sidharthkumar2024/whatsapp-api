import type { FormQuestion } from "./whatsappForm.service";

// =====================================================================
// Maps a WhatsApp Form (Google-Form-style questions) → Meta WhatsApp Flow JSON
// (the payload the Flows API consumes). Pure + unit-tested. Each question type
// maps to a Flow component; the screen ends with a Footer "complete" action
// whose payload echoes every field back to the business.
// Ref: Meta "Flow JSON" — SingleColumnLayout + components.
// =====================================================================

const SCREEN_TITLE_MAX = 30;

/** Pure: a Meta-safe component name from a question id (identifier chars only). */
export function fieldName(id: string): string {
  return `q_${id}`.replace(/[^A-Za-z0-9_]/g, "_");
}

function dataSource(options?: string[]): { id: string; title: string }[] {
  return (options ?? []).map((o, i) => ({ id: String(i), title: o }));
}

function componentFor(q: FormQuestion): Record<string, unknown> | null {
  const base = { name: fieldName(q.id), label: q.label || q.type, required: q.required };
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
    terminal: boolean;
    data: Record<string, unknown>;
    layout: { type: "SingleColumnLayout"; children: Record<string, unknown>[] };
  }>;
}

/** Pure: build Meta Flow JSON for a form. */
export function buildFlowJson(form: {
  name: string;
  description?: string | null;
  questions: FormQuestion[];
}): FlowJson {
  const children: Record<string, unknown>[] = [];
  if (form.description?.trim()) {
    children.push({ type: "TextBody", text: form.description.trim() });
  }
  // Build components once; only input components (those with a `name`) are
  // collected back in the submit payload — display-only ones (TextCaption) are not.
  const payload: Record<string, string> = {};
  for (const q of form.questions) {
    const c = componentFor(q);
    if (!c) continue;
    children.push(c);
    if (typeof c.name === "string") {
      payload[c.name] = `\${form.${c.name}}`;
    }
  }
  children.push({
    type: "Footer",
    label: "Submit",
    "on-click-action": { name: "complete", payload },
  });

  return {
    version: "5.0",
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
