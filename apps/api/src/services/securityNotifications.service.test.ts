import { describe, expect, it } from "vitest";
import { buildSecurityAlertEmail } from "./securityNotifications.service";

describe("buildSecurityAlertEmail", () => {
  it("renders each event with subject + text + html", () => {
    for (const event of [
      "two_factor_enabled",
      "two_factor_disabled",
      "recovery_codes_regenerated",
    ] as const) {
      const m = buildSecurityAlertEmail(event, "Acme");
      expect(m.subject.length).toBeGreaterThan(0);
      expect(m.text).toContain("Acme");
      expect(m.text).not.toContain("{{appName}}");
      expect(m.html).toBe(`<p>${m.text}</p>`);
    }
  });

  it("defaults the app name to NexaFlow", () => {
    expect(buildSecurityAlertEmail("two_factor_enabled").text).toContain("NexaFlow");
  });

  it("uses distinct subjects per event", () => {
    const subjects = new Set([
      buildSecurityAlertEmail("two_factor_enabled").subject,
      buildSecurityAlertEmail("two_factor_disabled").subject,
      buildSecurityAlertEmail("recovery_codes_regenerated").subject,
    ]);
    expect(subjects.size).toBe(3);
  });
});
