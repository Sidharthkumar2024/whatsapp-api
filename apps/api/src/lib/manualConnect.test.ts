import { afterEach, describe, expect, it, vi } from "vitest";
import { assertManualConnectAllowed } from "./manualConnect";

describe("typed provider credentials", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("are refused unless an operator reopens them", () => {
    for (const value of ["", "false", "1", "yes"]) {
      vi.stubEnv("MANUAL_CREDENTIAL_CONNECT_ENABLED", value);
      expect(() => assertManualConnectAllowed()).toThrow("Use Connect now and sign in with Meta");
    }
    vi.stubEnv("MANUAL_CREDENTIAL_CONNECT_ENABLED", "true");
    expect(() => assertManualConnectAllowed("Google")).not.toThrow();
  });
});
