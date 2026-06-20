import { describe, expect, it } from "vitest";
import { toInboxRows } from "./reportsInbox.service";

describe("toInboxRows", () => {
  it("maps a conversation aggregate to a single inbox row", () => {
    expect(
      toInboxRows({ conversations: 5, avgFirstResponseSeconds: 36, resolutionCount: 2 }, "WA"),
    ).toEqual([{ inboxName: "WA", conversations: 5, avgFirstResponseSeconds: 36, resolutionCount: 2 }]);
  });
  it("defaults the inbox name and passes a null avg through", () => {
    const [row] = toInboxRows({ conversations: 0, avgFirstResponseSeconds: null, resolutionCount: 0 });
    expect(row.inboxName).toBe("WhatsApp Cloud Inbox");
    expect(row.avgFirstResponseSeconds).toBeNull();
  });
});
