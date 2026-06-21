import { describe, expect, it } from "vitest";
import { toSafeConnectedAccount } from "./connectedAccounts.service";

describe("toSafeConnectedAccount", () => {
  it("maps fields and ISO-formats linkedAt", () => {
    const safe = toSafeConnectedAccount({
      id: "a1",
      provider: "google",
      email: "x@acme.com",
      name: "X",
      createdAt: new Date("2026-06-20T10:00:00.000Z"),
    });
    expect(safe).toEqual({
      id: "a1",
      provider: "google",
      email: "x@acme.com",
      name: "X",
      linkedAt: "2026-06-20T10:00:00.000Z",
    });
  });

  it("passes through null email/name", () => {
    const safe = toSafeConnectedAccount({
      id: "a2",
      provider: "google",
      email: null,
      name: null,
      createdAt: new Date(0),
    });
    expect(safe.email).toBeNull();
    expect(safe.name).toBeNull();
    expect(safe.linkedAt).toBe("1970-01-01T00:00:00.000Z");
  });
});
