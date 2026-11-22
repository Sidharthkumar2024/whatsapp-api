import { afterEach, describe, expect, it, vi } from "vitest";
import { NEXADLY_ORIGINS, NEXTEDLY_ORIGINS } from "@nexaflow/shared";
import { getAllowedWebOrigins, getSplitWebOrigins, loginWebOrigin, partnerWebOrigin, signupWebOrigin, workspaceWebOrigin } from "./webOrigins";

afterEach(() => vi.unstubAllEnvs());

describe("platform web origins", () => {
  it.each([
    [NEXADLY_ORIGINS, NEXTEDLY_ORIGINS],
    [NEXTEDLY_ORIGINS, NEXADLY_ORIGINS],
  ])("adds only the selected official web family and explicit origins", (selected, foreign) => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    vi.stubEnv("API_URL", selected.api);
    vi.stubEnv("WEB_URL", selected.whatsapp);
    vi.stubEnv("WEB_ORIGINS", " https://workspace.example, http://localhost:3000, https://attacker.example/path ");
    expect(getSplitWebOrigins()).toEqual(selected);
    const partner = "partner" in selected ? selected.partner : undefined;
    expect(getAllowedWebOrigins()).toEqual([
      selected.whatsapp, "https://workspace.example", selected.home, selected.login, selected.signup, selected.inbox,
      ...(partner ? [partner] : []),
    ]);
    expect(getAllowedWebOrigins()).not.toContain(foreign.login);
    expect(loginWebOrigin()).toBe(selected.login);
    expect(signupWebOrigin()).toBe(selected.signup);
    expect(workspaceWebOrigin()).toBe(selected.whatsapp);
    expect(partnerWebOrigin()).toBe(partner ?? selected.whatsapp);
  });

  it.each(["https://whatsapp.nexadly.com", "https://api.nexadly.com.evil.example", "https://api.nexadly.com/path", "http://localhost:3001"])(
    "requires the exact configured API origin, falling back to generic web hosting for %s", (apiUrl) => {
      vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
      vi.stubEnv("API_URL", apiUrl);
      vi.stubEnv("WEB_URL", "https://workspace.example/");
      vi.stubEnv("WEB_ORIGINS", "");
      expect(getSplitWebOrigins()).toBeNull();
      expect(getAllowedWebOrigins()).toEqual(["https://workspace.example"]);
      expect(loginWebOrigin()).toBe("https://workspace.example");
      expect(signupWebOrigin()).toBe("https://workspace.example");
    },
  );
});
