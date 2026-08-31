import { describe, expect, it } from "vitest";
import {
  authExperienceSlug,
  portalContentOrFallback,
  type PublicPortalContent,
} from "./portalExperience";

const fallback: PublicPortalContent = {
  title: "Fallback title",
  excerpt: "Fallback excerpt",
  body: "Fallback body",
  publishedAt: null,
};

describe("authExperienceSlug", () => {
  it.each([
    ["/login", "auth-login"],
    ["/login?next=/inbox", "auth-login"],
    ["/login/2fa", "auth-otp"],
    ["/signup", "auth-signup"],
    ["/reset-password", "auth-reset-password"],
    ["/verify-email", "auth-otp"],
  ])("maps %s to %s", (pathname, expected) => {
    expect(authExperienceSlug(pathname)).toBe(expected);
  });
});

describe("portalContentOrFallback", () => {
  it("uses published copy while preserving safe fallbacks for blank fields", () => {
    expect(
      portalContentOrFallback(
        {
          title: "  Custom title  ",
          excerpt: " ",
          body: null,
          publishedAt: "2026-08-30T00:00:00.000Z",
        },
        fallback,
      ),
    ).toEqual({
      title: "Custom title",
      excerpt: "Fallback excerpt",
      body: "Fallback body",
      publishedAt: "2026-08-30T00:00:00.000Z",
    });
  });
});
