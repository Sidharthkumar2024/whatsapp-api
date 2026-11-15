import { describe, expect, it, vi } from "vitest";

vi.mock("@nexaflow/db", () => ({ prisma: {}, SubscriptionStatus: { ACTIVE: "ACTIVE" } }));
vi.mock("./email.service", () => ({ sendEmail: vi.fn() }));

import { normalizeHost, pausedMessage, SLEEP_AFTER_DAYS, sleepDecision, WARN_DAYS } from "./partnerDomainSleep.service";

const now = new Date("2026-11-12T00:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
const base = { requires: true, liveCount: 0, noLivePaidSince: null, warnedAt: null, asleepSince: null };

describe("sleepDecision", () => {
  it("does nothing for tiers without the rule, and wakes a sleeping domain if the rule no longer applies", () => {
    expect(sleepDecision({ ...base, requires: false }, now).event).toBe("none");
    expect(sleepDecision({ ...base, requires: false, asleepSince: ago(3) }, now)).toMatchObject({ event: "wake", asleepSince: null, noLivePaidSince: null });
  });

  it("starts the countdown the first time there is no live paid customer", () => {
    const d = sleepDecision(base, now);
    expect(d).toMatchObject({ event: "none", noLivePaidSince: now });
    expect(d.sleepsAt!.getTime() - now.getTime()).toBe(SLEEP_AFTER_DAYS * 86_400_000);
  });

  it("warns once in the last days, then sleeps on the day", () => {
    const since = ago(SLEEP_AFTER_DAYS - WARN_DAYS);
    expect(sleepDecision({ ...base, noLivePaidSince: since }, now)).toMatchObject({ event: "warn", warnedAt: now });
    expect(sleepDecision({ ...base, noLivePaidSince: since, warnedAt: ago(1) }, now).event).toBe("none");
    expect(sleepDecision({ ...base, noLivePaidSince: ago(SLEEP_AFTER_DAYS), warnedAt: ago(7) }, now)).toMatchObject({ event: "sleep", asleepSince: now });
    expect(sleepDecision({ ...base, noLivePaidSince: ago(80), asleepSince: ago(20) }, now)).toMatchObject({ event: "none", asleepSince: ago(20) });
  });

  it("clears everything and wakes once there is a live paid customer", () => {
    expect(sleepDecision({ ...base, liveCount: 1, noLivePaidSince: ago(30), warnedAt: ago(2) }, now)).toMatchObject({ event: "none", noLivePaidSince: null, warnedAt: null });
    expect(sleepDecision({ ...base, liveCount: 1, noLivePaidSince: ago(80), asleepSince: ago(20) }, now).event).toBe("wake");
  });
});

describe("normalizeHost", () => {
  it("strips scheme, path, port and trailing dot, and rejects junk", () => {
    expect(normalizeHost("https://App.Partner.com:443/login")).toBe("app.partner.com");
    expect(normalizeHost("app.partner.com.")).toBe("app.partner.com");
    expect(normalizeHost("bad host")).toBeNull();
    expect(normalizeHost("")).toBeNull();
  });
});

describe("pausedMessage", () => {
  it("names the brand and a contact when set", () => {
    expect(pausedMessage({ name: "Acme Ltd", branding: { brandName: "Acme Chat", supportEmail: "help@acme.test", supportPhone: null } }))
      .toBe("Acme Chat has paused this service for now. Your WhatsApp numbers, chatbots and campaigns are still running. Contact help@acme.test.");
    expect(pausedMessage({ name: "Acme Ltd", branding: null })).not.toContain("Contact");
  });
});
