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

  it("reports conditional, dynamic and invalid fields and preserves distinct response keys", () => {
    const { screens, skipped } = flowJsonToForm({ screens: [{ id: "FORM", title: "${data.title}", layout: { children: [
      { type: "TextInput", name: "full-name", label: "Full name" },
      { type: "TextInput", name: "full_name", label: "Second name" },
      { type: "TextInput", name: "hidden", label: "Hidden", visible: false },
      { type: "TextInput", name: "bad", label: "Unsupported", "input-type": "constructor" },
      { type: "Form", visible: "${data.show}", children: [{ type: "TextInput", label: "Private field" }] },
      { type: "TextCaption", text: "${data.caption}" },
      { type: "Dropdown", label: "City", "data-source": [{ title: "Mumbai" }, { title: "mumbai" }, { title: "${data.other}" }] },
      { type: "CheckboxGroup", label: "Days", "data-source": [{ title: "Monday" }, { title: "Tuesday" }, { title: "Wednesday", enabled: false }] },
      { type: "Footer", label: "${data.button}" },
    ] } }] });
    expect(screens).toEqual([{ id: "FORM", title: "Step 1", questions: [
      { id: "full_name", label: "Full name", type: "SHORT_ANSWER", required: false },
      { id: "full_name_2", label: "Second name", type: "SHORT_ANSWER", required: false },
      { id: "field", label: "Days", type: "CHECKBOXES", required: false, options: ["Monday", "Tuesday"] },
    ] }]);
    expect(skipped).toEqual([
      "TextInput (hidden or conditional)", "TextInput (unsupported input type)", "Form (hidden or conditional)", "TextCaption (dynamic text)",
      "City (fewer than two usable options)", "Days (some options omitted)", "Dynamic button label", "Dynamic screen title",
    ]);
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
    expect(await listMetaFlows(cfg)).toEqual({ flows: [{ id: "123456", name: "Lead form", status: "PUBLISHED", categories: ["LEAD_GENERATION"] }], nextCursor: null });
    expect(String(spy.mock.calls[0][0])).toContain("/111/flows?");
  });
  it("rebuilds the next request on the configured WABA and exposes only an opaque cursor", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ data: [], paging: { next: "https://elsewhere.example/?access_token=secret", cursors: { after: "x+y/=" } } }))
      .mockResolvedValueOnce(ok({ data: [{ id: "123457" }], paging: { cursors: { after: "last" } } }));
    const first = await listMetaFlows(cfg);
    expect(first).toEqual({ flows: [], nextCursor: "x+y/=" });
    expect(await listMetaFlows(cfg, first.nextCursor!)).toEqual({ flows: [{ id: "123457", name: "Untitled flow", status: "UNKNOWN", categories: [] }], nextCursor: null });
    const next = new URL(String(spy.mock.calls[1][0]));
    expect(next.pathname).toMatch(/\/111\/flows$/);
    expect(next.searchParams.get("after")).toBe("x+y/=");
    expect(next.searchParams.has("access_token")).toBe(false);
  });
  it("rejects incomplete lists instead of showing an empty or repeating page", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ data: [], paging: { next: "https://graph.facebook.com/next", cursors: { after: "same" } } }))
      .mockResolvedValueOnce(ok({}));
    await expect(listMetaFlows(cfg, "same")).rejects.toThrow(/incomplete flow list/);
    await expect(listMetaFlows(cfg)).rejects.toThrow(/did not return a flow list/);
  });
  it.each([{ id: "222" }, undefined])("does not fetch assets without matching WABA ownership (%j)", async (waba) => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(ok({ id: "123456", name: "Other business", whatsapp_business_account: waba }));
    await expect(fetchMetaFlowJson(cfg, "123456")).rejects.toMatchObject({ statusCode: 404 });
    expect(String(spy.mock.calls[0][0])).toContain("whatsapp_business_account");
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it("downloads Flow JSON only from Meta's CDN", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ id: "123456", name: "Lead form", whatsapp_business_account: { id: "111" } }))
      .mockResolvedValueOnce(ok({ data: [{ asset_type: "FLOW_JSON", download_url: "https://evil.example/flow.json" }] }));
    await expect(fetchMetaFlowJson(cfg, "123456")).rejects.toThrow(/unexpected host/);
    expect(spy).toHaveBeenCalledTimes(2);
  });
  it("reads the JSON from a Meta CDN link", async () => {
    const spy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ id: "123456", name: "Lead form", whatsapp_business_account: { id: "111" } }))
      .mockResolvedValueOnce(ok({ data: [{ asset_type: "FLOW_JSON", download_url: "https://mmg.whatsapp.net/flow.json?sig=1" }] }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ version: "6.0", screens: [] }), { status: 200 }));
    expect(await fetchMetaFlowJson(cfg, "123456")).toEqual({ name: "Lead form", json: { version: "6.0", screens: [] } });
    expect(spy.mock.calls[2][1]).toMatchObject({ redirect: "error" });
    expect(spy.mock.calls[2][1]?.headers).toBeUndefined();
  });
  it("cancels an oversized Flow JSON stream before reading another chunk", async () => {
    const cancel = vi.fn();
    const pull = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => controller.enqueue(new Uint8Array(1_000_001)));
    const body = new ReadableStream({ pull, cancel }, { highWaterMark: 0 });
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(ok({ id: "123456", whatsapp_business_account: { id: "111" } }))
      .mockResolvedValueOnce(ok({ data: [{ asset_type: "FLOW_JSON", download_url: "https://mmg.whatsapp.net/flow.json" }] }))
      .mockResolvedValueOnce(new Response(body));
    await expect(fetchMetaFlowJson(cfg, "123456")).rejects.toThrow(/too large/);
    expect(pull).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledTimes(1);
  });
  it("passes on Meta's error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Invalid token" } }), { status: 401 }));
    await expect(listMetaFlows(cfg)).rejects.toThrow("WhatsApp: Invalid token");
  });
});
