import { describe, expect, it } from "vitest";
import { buildFlowJson, fieldName, overfullScreen } from "./whatsappFlowJson";
import type { FormQuestion } from "./whatsappForm.service";

const q = (over: Partial<FormQuestion> & { id: string; type: FormQuestion["type"] }): FormQuestion => ({
  label: "Label",
  required: false,
  ...over,
});

describe("fieldName", () => {
  it("sanitizes ids to Meta-safe identifiers", () => {
    expect(fieldName("a1b2-c3d4-e5")).toBe("q_a1b2_c3d4_e5");
  });
});

describe("buildFlowJson", () => {
  it("produces a single terminal screen with SingleColumnLayout", () => {
    const flow = buildFlowJson({ name: "Lead", questions: [q({ id: "1", type: "SHORT_ANSWER" })] });
    expect(flow.version).toBe("7.3");
    expect(flow.screens).toHaveLength(1);
    expect(flow.screens[0].terminal).toBe(true);
    expect(flow.screens[0].layout.type).toBe("SingleColumnLayout");
  });

  it("truncates the screen title to 30 chars", () => {
    const flow = buildFlowJson({ name: "x".repeat(50), questions: [q({ id: "1", type: "NUMBER" })] });
    expect(flow.screens[0].title).toHaveLength(30);
  });

  it("prepends a TextBody for the description", () => {
    const flow = buildFlowJson({
      name: "Lead",
      description: "Tell us about you",
      questions: [q({ id: "1", type: "SHORT_ANSWER" })],
    });
    expect(flow.screens[0].layout.children[0]).toMatchObject({ type: "TextBody", text: "Tell us about you" });
  });

  it("shows long questions and options in full within Meta's limits", () => {
    const label = "What is your preferred date and time for the visit?";
    const option = "Weekday mornings between nine and twelve";
    const flow = buildFlowJson({ name: "Visit", questions: [
      q({ id: "1", type: "SHORT_ANSWER", label, placeholder: "For example, Monday 4 pm" }),
      q({ id: "2", type: "MULTIPLE_CHOICE", label: "Best time", options: [option, "Any"] }),
    ] });
    const [text, input, choice] = flow.screens[0].layout.children as Array<Record<string, any>>;
    expect(text).toEqual({ type: "TextBody", text: label });
    expect(input).toMatchObject({ type: "TextInput", name: "q_1", "helper-text": "For example, Monday 4 pm" });
    expect(input.label.length).toBeLessThanOrEqual(20);
    expect(choice["data-source"][0].title.length).toBeLessThanOrEqual(30);
    expect(choice["data-source"]).toMatchObject([{ id: "0", description: option }, { id: "1", title: "Any" }]);
    expect(overfullScreen(flow)).toBeNull();
    expect(overfullScreen(buildFlowJson({ name: "Long", questions: Array.from({ length: 30 }, (_, i) => q({ id: `${i}`, type: "NUMBER", label })) }))).toBe("Long");
  });

  it("maps each question type to the right component", () => {
    const flow = buildFlowJson({
      name: "All",
      questions: [
        q({ id: "a", type: "SHORT_ANSWER" }),
        q({ id: "b", type: "EMAIL" }),
        q({ id: "c", type: "NUMBER" }),
        q({ id: "d", type: "PARAGRAPH" }),
        q({ id: "e", type: "DATE" }),
        q({ id: "f", type: "DROPDOWN", options: ["A", "B"] }),
      ],
    });
    const kids = flow.screens[0].layout.children;
    expect(kids[0]).toMatchObject({ type: "TextInput", "input-type": "text", name: "q_a" });
    expect(kids[1]).toMatchObject({ type: "TextInput", "input-type": "email" });
    expect(kids[2]).toMatchObject({ type: "TextInput", "input-type": "number" });
    expect(kids[3]).toMatchObject({ type: "TextArea" });
    expect(kids[4]).toMatchObject({ type: "DatePicker" });
    expect(kids[5]).toMatchObject({
      type: "Dropdown",
      "data-source": [
        { id: "0", title: "A" },
        { id: "1", title: "B" },
      ],
    });
  });

  it("ends with a Footer 'complete' action echoing every field", () => {
    const flow = buildFlowJson({
      name: "Lead",
      questions: [q({ id: "1", type: "SHORT_ANSWER" }), q({ id: "2", type: "EMAIL" })],
    });
    const kids = flow.screens[0].layout.children;
    const footer = kids[kids.length - 1] as Record<string, unknown>;
    expect(footer.type).toBe("Footer");
    expect(footer["on-click-action"]).toMatchObject({
      name: "complete",
      payload: { q_1: "${form.q_1}", q_2: "${form.q_2}" },
    });
  });

  it("maps phone/password to TextInput and caption to a display-only TextCaption", () => {
    const flow = buildFlowJson({
      name: "Mix",
      questions: [
        q({ id: "p", type: "PHONE" }),
        q({ id: "pw", type: "PASSWORD" }),
        q({ id: "c", type: "CAPTION", label: "Fine print" }),
      ],
    });
    const kids = flow.screens[0].layout.children;
    expect(kids[0]).toMatchObject({ type: "TextInput", "input-type": "phone", name: "q_p" });
    expect(kids[1]).toMatchObject({ type: "TextInput", "input-type": "password" });
    expect(kids[2]).toMatchObject({ type: "TextCaption", text: "Fine print" });
    // caption has no name → excluded from the submit payload
    const footer = kids[kids.length - 1] as Record<string, unknown>;
    const payload = (footer["on-click-action"] as { payload: Record<string, string> }).payload;
    expect(payload).toHaveProperty("q_p");
    expect(payload).not.toHaveProperty("q_c");
  });

  it("carries earlier text and checkbox answers through navigation to the final submission", () => {
    const flow = buildFlowJson({
      name: "Booking",
      description: "Choose your appointment",
      questions: [],
      screens: [
        { id: "DETAILS", title: "Details", buttonLabel: "Next", questions: [q({ id: "name", type: "SHORT_ANSWER" })] },
        { id: "SERVICES", title: "Services", questions: [q({ id: "services", type: "CHECKBOXES", options: ["Cut", "Color"] })] },
        { id: "BOOKING", title: "Booking", buttonLabel: "Book now", questions: [
          q({ id: "date", type: "DATE" }), q({ id: "caption", type: "CAPTION" }),
        ] },
      ],
    });
    expect(flow.version).toBe("7.3");
    const [details, services, booking] = flow.screens;
    const children = (screen: typeof details) => screen.layout.children[0].children as Record<string, unknown>[];
    const navigate = (name: string, payload: Record<string, string>) => ({ name: "navigate", next: { type: "screen", name }, payload });
    expect(details.terminal).toBeUndefined();
    expect(children(details)[0]).toMatchObject({ type: "TextBody", text: "Choose your appointment" });
    expect(children(details).at(-1)).toMatchObject({ label: "Next", "on-click-action": navigate("SERVICES", { q_name: "${form.q_name}" }) });
    expect(children(services).at(-1)).toMatchObject({ label: "Continue", "on-click-action": navigate("BOOKING", {
      q_name: "${data.q_name}", q_services: "${form.q_services}",
    }) });
    expect(booking).toMatchObject({ terminal: true, success: true, data: { q_name: { type: "string" }, q_services: { type: "array", items: { type: "string" } } } });
    expect(children(booking).at(-1)).toEqual({ type: "Footer", label: "Book now", "on-click-action": {
      name: "complete", payload: { q_name: "${data.q_name}", q_services: "${data.q_services}", q_date: "${form.q_date}" },
    } });
  });
});
