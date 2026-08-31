import { shouldSkipAuthRefresh } from "./authRefresh";

describe("mobile auth refresh routing", () => {
  it.each([
    "/api/v1/auth/login",
    "/api/v1/auth/signup",
    "/api/v1/auth/refresh",
    "/api/v1/auth/logout?all=true",
  ])("does not recursively refresh %s", (url) => {
    expect(shouldSkipAuthRefresh(url)).toBe(true);
  });

  it.each([
    "/api/v1/auth/me",
    "/api/v1/auth/sessions",
    "/api/v1/conversations",
    undefined,
  ])("allows protected request refresh for %s", (url) => {
    expect(shouldSkipAuthRefresh(url)).toBe(false);
  });
});
