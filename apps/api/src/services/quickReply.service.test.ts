import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const m = vi.hoisted(() => ({ reply: vi.fn(), convo: vi.fn(), number: vi.fn(), text: vi.fn(), interactive: vi.fn(), location: vi.fn(), used: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: { cannedReply: { findFirst: m.reply, updateMany: m.used }, conversation: { findFirst: m.convo }, wabaNumber: { findFirst: m.number } },
}));
vi.mock("./conversationSend.service", () => ({
  sendConversationReply: m.text, sendConversationInteractive: m.interactive, sendConversationLocation: m.location,
}));

import { fillVars, legacyFields, parseQuickReplyCsv, sendQuickReply, stepsOf, stepsSchema, toCsv, type Step } from "./quickReply.service";

describe("Nexadly own-test quick-reply drafts", () => {
  const bundle = JSON.parse(readFileSync(new URL("../../../../outputs/nexadly-test-assets-2026-12-11/drafts.json", import.meta.url), "utf8")) as {
    quickReplies: Array<{ shortcut: string; mode: string; wabaNumberIds: string[]; steps: unknown }>;
  };
  it.each(bundle.quickReplies)("keeps $shortcut editable and scoped to the saved test sender", (reply) => {
    expect(reply.mode).toBe("EDIT");
    expect(reply.wabaNumberIds).toEqual(["cmxhuxgko000i14pbzvyg55zt"]);
    const messages = stepsSchema.parse(reply.steps);
    expect(messages).toHaveLength(1);
    const message = messages[0];
    expect(message.type).toBe("text");
    if (message.type !== "text") throw new Error("Expected an editable text quick reply");
    expect(fillVars(message.text, { name: "Test Owner" })).toContain("Hi Test,");
    expect(fillVars(message.text, {})).not.toContain("{{");
    expect(m.text).not.toHaveBeenCalled();
    expect(m.interactive).not.toHaveBeenCalled();
  });
});

const steps: Step[] = [
  { type: "text", text: "Hi {{first_name}}, we're open 10–7." },
  { type: "image", url: "https://cdn.example.test/menu.png", caption: "Menu for {{name}}" },
  { type: "buttons", text: "Want to book?", buttons: ["Book now", "Call me"] },
  { type: "list", text: "Pick a service", buttonLabel: "Services", rows: [{ title: "Haircut", description: "30 min" }, { title: "Spa" }] },
  { type: "contact", name: "Front desk", phone: "+91 98100 00000" },
];

describe("steps", () => {
  it("accepts up to five messages and rejects bad ones", () => {
    expect(stepsSchema.safeParse(steps).success).toBe(true);
    expect(stepsSchema.safeParse([...steps, steps[0]]).success).toBe(false);
    expect(stepsSchema.safeParse([{ type: "image", url: "http://insecure.test/a.png" }]).success).toBe(false);
    expect(stepsSchema.safeParse([{ type: "buttons", text: "x", buttons: ["a", "b", "c", "d"] }]).success).toBe(false);
    expect(stepsSchema.safeParse([{ type: "buttons", text: "x", buttons: ["This label is far too long"] }]).success).toBe(false);
  });

  it("falls back to the older text fields and mirrors text into them", () => {
    expect(stepsOf({ steps: null, body: "Hello", additionalMessages: ["Second"] })).toEqual([{ type: "text", text: "Hello" }, { type: "text", text: "Second" }]);
    expect(legacyFields(steps, "Hours")).toEqual({
      body: "Hi {{first_name}}, we're open 10–7.", additionalMessages: ["Menu for {{name}}", "Want to book?", "Pick a service"],
    });
    expect(legacyFields([{ type: "contact", name: "A", phone: "+911234567" }], "Card").body).toBe("Card");
  });

  it("fills variables and drops ones it can't fill", () => {
    expect(fillVars("Hi {{first_name}} ({{phone}}) — {{agent_name}}", { name: "Asha Rao", phone: "+91981", agentName: "Priya" })).toBe("Hi Asha (+91981) — Priya");
    expect(fillVars("Hi {{first_name}}!", { name: "+91981", phone: "+91981" })).toBe("Hi !");
  });
});

describe("CSV", () => {
  const reply = { shortcut: "/hours", title: "Hours", mode: "SEND", wabaNumberIds: ["n1"], steps, body: "", additionalMessages: [] };

  it("round-trips every message type", () => {
    const csv = toCsv([reply], new Map([["n1", "+919810000001"]]));
    const { replies, errors } = parseQuickReplyCsv(csv);
    expect(errors).toEqual([]);
    expect(replies).toEqual([{ shortcut: "/hours", title: "Hours", mode: "SEND", numbers: ["+919810000001"], steps }]);
  });

  it("preserves button headers and footers and location addresses in a CSV round trip", () => {
    const richSteps: Step[] = [
      { type: "buttons", text: "Can we help?", buttons: ["Yes"], header: "Support, Inc.", footer: "Mon–Fri" },
      { type: "location", latitude: 18.95, longitude: 72.82, name: "Shop", address: "45 Main Street, Mumbai" },
      { type: "location_request", text: "Please share your location, {{first_name}}." },
    ];
    const csv = toCsv([{ ...reply, wabaNumberIds: [], steps: richSteps }], new Map());
    const { replies, errors } = parseQuickReplyCsv(csv);
    expect(errors).toEqual([]);
    expect(replies[0].steps).toEqual(richSteps);
  });

  it("neutralises spreadsheet formulas on export", () => {
    const csv = toCsv([{ ...reply, steps: [{ type: "text", text: "=HYPERLINK(1)" }] }], new Map());
    expect(csv.split("\n")[1]).toContain("'=HYPERLINK(1)");
    expect(parseQuickReplyCsv(csv).replies[0].steps).toEqual([{ type: "text", text: "=HYPERLINK(1)" }]);
  });

  it("reports problems by line and saves nothing for them", () => {
    const { replies, errors } = parseQuickReplyCsv("shortcut,type,text,buttons\nhours,text,Hi,\n/ok,text,Fine,\n/btn,buttons,Pick,");
    expect(errors.map((e) => e.line)).toEqual([2, 4]);
    expect(replies.map((r) => r.shortcut)).toEqual(["/ok"]);
    expect(parseQuickReplyCsv("title,text\nA,B").errors[0].message).toMatch(/shortcut/);
  });
});

describe("sendQuickReply", () => {
  const args = { tenantId: "t1", replyId: "r1", conversationId: "c1", actorUserId: "u1", actorName: "Priya", scope: { agentId: "u1" } };
  beforeEach(() => {
    vi.clearAllMocks();
    m.reply.mockResolvedValue({ id: "r1", steps, body: "", additionalMessages: [], wabaNumberIds: [] });
    m.convo.mockResolvedValue({ id: "c1", wabaNumberId: "n1", contact: { name: "Asha Rao", phoneNumber: "+919810000001" } });
    let n = 0;
    const ok = async () => ({ message: { id: `m${++n}` } });
    m.text.mockImplementation(ok); m.interactive.mockImplementation(ok); m.location.mockImplementation(ok);
    m.used.mockResolvedValue({ count: 1 });
  });

  it("counts a use once something went out, inside the tenant", async () => {
    await sendQuickReply(args);
    expect(m.used).toHaveBeenCalledTimes(1);
    expect(m.used.mock.calls[0][0]).toMatchObject({ where: { id: "r1", tenantId: "t1" }, data: { useCount: { increment: 1 } } });
    m.text.mockRejectedValueOnce(new Error("window closed"));
    m.used.mockClear();
    expect(await sendQuickReply(args)).toMatchObject({ sent: 0 });
    expect(m.used).not.toHaveBeenCalled();
  });

  it("still reports the send when counting fails", async () => {
    m.used.mockRejectedValue(new Error("db down"));
    expect(await sendQuickReply(args)).toMatchObject({ sent: 5, error: null });
  });

  it("sends every message in order with variables filled, in the agent's own chats only", async () => {
    const r = await sendQuickReply(args);
    expect(r).toMatchObject({ sent: 5, total: 5, error: null });
    expect(m.convo.mock.calls[0][0].where).toEqual({ id: "c1", tenantId: "t1", agentId: "u1" });
    expect(m.text.mock.calls[0][0]).toMatchObject({ body: "Hi Asha, we're open 10–7.", actorUserId: "u1" });
    expect(m.text.mock.calls[1][0]).toMatchObject({ body: "Menu for Asha Rao", mediaUrl: "https://cdn.example.test/menu.png", mediaType: "image" });
    expect(m.interactive.mock.calls.map((c) => c[0].message.kind)).toEqual(["buttons", "list", "contact"]);
  });

  it("stops at the first failure and says how far it got", async () => {
    m.interactive.mockRejectedValueOnce(new Error("WhatsApp reply window is closed."));
    expect(await sendQuickReply(args)).toMatchObject({ sent: 2, total: 5, error: "WhatsApp reply window is closed." });
    expect(m.interactive).toHaveBeenCalledTimes(1);
  });

  it("refuses a reply that isn't set for this chat's number", async () => {
    m.reply.mockResolvedValue({ id: "r1", steps, body: "", additionalMessages: [], wabaNumberIds: ["other"] });
    await expect(sendQuickReply(args)).rejects.toMatchObject({ statusCode: 400 });
    expect(m.text).not.toHaveBeenCalled();
  });

  it("renders and sends a location request through the scoped interactive path", async () => {
    m.reply.mockResolvedValue({ id: "r1", steps: [{ type: "location_request", text: "Share your location, {{first_name}}." }], body: "", additionalMessages: [], wabaNumberIds: ["n1"] });
    expect(await sendQuickReply(args)).toMatchObject({ sent: 1, total: 1, error: null });
    expect(m.interactive).toHaveBeenCalledWith({ tenantId: "t1", conversationId: "c1", actorUserId: "u1", isHumanInboxReply: true, message: { kind: "location_request", body: "Share your location, Asha." } });
    m.convo.mockResolvedValueOnce(null);
    await expect(sendQuickReply(args)).rejects.toMatchObject({ statusCode: 404 });
    expect(m.interactive).toHaveBeenCalledTimes(1);
  });
});
