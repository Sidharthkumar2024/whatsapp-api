import { describe, expect, it } from "vitest";
import { dispatchOne } from "./socialDispatch";

const post = { caption: "hi", mediaUrls: [] };

describe("dispatchOne", () => {
  it("fails clearly when the account has no token", async () => {
    const r = await dispatchOne(
      { id: "a", platform: "FACEBOOK", handle: "acme", hasToken: false },
      post,
    );
    expect(r).toEqual({ accountId: "a", ok: false, error: "no access token" });
  });

  it("fails with a 'not configured' message when no live publisher exists", async () => {
    // LINKEDIN has no publisher yet (FACEBOOK + INSTAGRAM are wired).
    const r = await dispatchOne(
      { id: "b", platform: "LINKEDIN", handle: "acme", hasToken: true },
      post,
    );
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/not configured/i);
    expect(r.accountId).toBe("b");
  });
});
