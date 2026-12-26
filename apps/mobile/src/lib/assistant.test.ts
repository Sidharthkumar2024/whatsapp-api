import { assistantConversationId, assistantDial, parseAssistantAnswer } from "./assistant";

it("reads figures, bars and next questions, and accepts an older server without them", () => {
  const full = parseAssistantAnswer({ intent: "campaign_results", reply: "Here", groups: [], metrics: [{ label: "Chats", value: 4 }], chart: { title: "Broadcasts", rows: [{ label: "Diwali", href: "/campaigns/1/report", values: [{ label: "Sent", value: 10 }] }] }, next: ["How is today going?", 5] });
  expect(full?.metrics).toEqual([{ label: "Chats", value: 4 }]);
  expect(full?.chart?.rows[0].values[0].value).toBe(10);
  expect(full?.next).toEqual(["How is today going?"]);
  expect(parseAssistantAnswer({ intent: "help", reply: "Hi", groups: [] })).toEqual({ intent: "help", reply: "Hi", groups: [], metrics: [], chart: null, next: [] });
  expect(parseAssistantAnswer({ reply: "" })).toBeNull();
});

it("opens only a plain chat id and dials only a real number", () => {
  expect(assistantConversationId("/inbox?conversation=abc-1")).toBe("abc-1");
  expect(assistantConversationId("/inbox?conversation=..%2F..%2Flogin")).toBeNull();
  expect(assistantConversationId("/inbox?contact=abc")).toBeNull();
  expect(assistantDial("+91 98000 00001")).toBe("+919800000001");
  expect(assistantDial("+91 ••••• 0001")).toBeNull();
  expect(assistantDial("@asha")).toBeNull();
});
