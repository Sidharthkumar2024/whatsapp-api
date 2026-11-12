import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchMetaFlowJson, flowJsonToForm, listMetaFlows } from "./whatsappFlowImport.service";
import { buildFlowJson } from "./whatsappFlowJson";
import type { FormScreen } from "./whatsappForm.service";

const cfg = { wabaId: "111", accessToken: "token" };
afterEach(() => vi.restoreAllMocks());

describe("flowJsonToForm", () => {
  it("round-trips a form NexaFlow built", () => {
    const screens: FormScreen[] = [
      { id: "DETAILS", title: "Your details", questions: [
        { id: "name", type: "SHORT_ANSWER", label: "Name", required: true },
        { id: "mail", type: "EMAIL", label: "Email", required: false },
      ] },
      { id: "WHEN", title: "When", buttonLabel: "Book", questions: [
        { id: "day", type: "DATE", label: "Day", required: true },
        { id: "slot", type: "DROPDOWN", label: "Time", required: false, options: ["Morning", "Evening"] },
        { id: "extras", type: "CHECKBOXES", label: "Extras", required: false, options: ["Parking", "Tea"] },
      ] },
    ];
    const { screens: out, skipped } = flowJsonToForm(buildFlowJson({ name: "Booking", questions: screens.flatMap((s) => s.questions), screens }));
    expect(skipped).toEqual([]);
    expect(out).toEqual([
      { id: "DETAILS", title: "Your details", buttonLabel: "Continue", questions: [
        { id: "name", type: "SHORT_ANSWER", label: "Name", required: true },
        { id: "mail", type: "EMAIL", label: "Email", required: false },
      ] },
      { id: "WHEN", title: "When", buttonLabel: "Book", questions: [
        { id: "day", type: "DATE", label: "Day", required: true },
        { id: "slot", type: "DROPDOWN", label: "Time", required: false, options: ["Morning", "Evening"] },
        { id: "extras", type: "CHECKBOXES", label: "Extras", required: false, options: ["Parking", "Tea"] },
      ] },
    ]);
  });

  it("imports a flow made elsewhere and lists what it left out", () => {
    const json = {
      version: "3.1",
      data_api_version: "3.0",
      screens: [
        { id: "welcome-screen", title: "Sign up for our newsletter please", layout: { type: "SingleColumnLayout", children: [
          { type: "TextHeading", text: "Join us" },
          { type: "Image", src: "abc" },
          { type: "Form", name: "f", children: [
            { type: "TextInput", name: "first_name", label: "First name", "input-type": "text", required: true },
            { type: "TextInput", name: "first_name", label: "Again", "input-type": "passcode" },
            { type: "RadioButtonsGroup", name: "plan", label: "Plan", "data-source": [{ id: "a", title: "Basic" }, { id: "b", title: "Pro" }] },
            { type: "Dropdown", name: "city", label: "City", "data-source": "${data.cities}" },
            { type: "OptIn", name: "tos", label: "I agree" },
            { type: "Footer", label: "Next", "on-click-action": { name: "navigate" } },
          ] },
        ] } },
        { id: "SUCCESS", title: "Thanks", terminal: true, layout: { type: "SingleColumnLayout", children: [
          { type: "TextBody", text: "We got it." },
          { type: "Footer", label: "Done" },
        ] } },
      ],
    };
    const { screens, skipped } = flowJsonToForm(json);
    expect(screens).toHaveLength(1);
    expect(screens[0]).toMatchObject({ id: "WELCOME_SCREEN", title: "Sign up for our newsletter ple", buttonLabel: "Next" });
    expect(screens[0].questions.map((q) => [q.id, q.type, q.label])).toEqual([
      ["text_0_0", "CAPTION", "Join us"],
      ["first_name", "SHORT_ANSWER", "First name"],
      ["first_name_2", "PASSWORD", "Again"],
      ["plan", "MULTIPLE_CHOICE", "Plan"],
    ]);
    expect(skipped).toEqual([
      "Data from your own server (screens are imported without it)",
      "Image",
      "City (options loaded from data)",
      "OptIn",
    ]);
  });

  it("refuses flows with nothing to edit", () => {
    expect(() => flowJsonToForm({})).toThrow(/no screens/);
    expect(() => flowJsonToForm({ screens: [{ id: "A", layout: { children: [{ type: "Image" }] } }] })).toThrow(/no fields/);
  });

  it("keeps at most 10 screens", () => {
    const screen = (i: number) => ({ id: `S${"ABCDEFGHIJKL"[i]}`, title: `Step ${i}`, layout: { children: [{ type: "TextInput", name: `f${i}`, label: "x" }] } });
    const { screens, skipped } = flowJsonToForm({ screens: Array.from({ length: 12 }, (_, i) => screen(i)) });
    expect(screens).toHaveLength(10);
    expect(skipped).toHaveLength(2);
  });
});

describe("Meta calls", () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  it("lists the account's flows", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(ok({ data: [{ id: "123456", name: "Lead form", status: "PUBLISHED", categories: ["LEAD_GENERATION"] }, { name: "no id" }] }));
    expect(await listMetaFlows(cfg)).toEqual([{ id: "123456", name: "Lead form", status: "PUBLISHED", categories: ["LEAD_GENERATION"] }]);
    expect(String(spy.mock.calls[0][0])).toContain("/111/flows?");
  });
  it("downloads Flow JSON only from Meta's CDN", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ id: "123456", name: "Lead form" }))
      .mockResolvedValueOnce(ok({ data: [{ asset_type: "FLOW_JSON", download_url: "https://evil.example/flow.json" }] }));
    await expect(fetchMetaFlowJson(cfg, "123456")).rejects.toThrow(/unexpected host/);
    expect(spy).toHaveBeenCalledTimes(2);
  });
  it("reads the JSON from a Meta CDN link", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ id: "123456", name: "Lead form" }))
      .mockResolvedValueOnce(ok({ data: [{ asset_type: "FLOW_JSON", download_url: "https://mmg.whatsapp.net/flow.json?sig=1" }] }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ version: "6.0", screens: [] }), { status: 200 }));
    expect(await fetchMetaFlowJson(cfg, "123456")).toEqual({ name: "Lead form", json: { version: "6.0", screens: [] } });
  });
  it("passes on Meta's error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Invalid token" } }), { status: 401 }));
    await expect(listMetaFlows(cfg)).rejects.toThrow("WhatsApp: Invalid token");
  });
});
