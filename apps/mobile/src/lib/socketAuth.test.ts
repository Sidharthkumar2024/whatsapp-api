import { isSocketAuthFailure } from "./socketAuth";

describe("socket authentication failures", () => {
  it.each([
    "Access token has expired.",
    "JWT is invalid",
    "Authentication failed: token expired",
    "Unauthorized: token required",
  ])("recognizes refreshable auth errors: %s", (message) => {
    expect(isSocketAuthFailure(message)).toBe(true);
  });

  it.each(["websocket error", "transport close", "network timeout"])(
    "does not refresh for transport errors: %s",
    (message) => {
      expect(isSocketAuthFailure(message)).toBe(false);
    },
  );
});
