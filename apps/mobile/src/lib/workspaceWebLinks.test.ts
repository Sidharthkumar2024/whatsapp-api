import { mobileWorkspaceDestinations, resolveWorkspaceOrigin } from "./workspaceWebLinks";
import { isMetaSocialPublicEnabled } from "./metaPublicAvailability";

jest.mock("./metaPublicAvailability", () => ({ isMetaSocialPublicEnabled: jest.fn(() => true) }));
beforeEach(() => jest.mocked(isMetaSocialPublicEnabled).mockReturnValue(true));

it("removes the deferred Instagram shortcut while retaining role restrictions and independent web tools", () => {
  jest.mocked(isMetaSocialPublicEnabled).mockReturnValue(false);
  const origin = "https://whatsapp.nexadly.com";
  expect(mobileWorkspaceDestinations("BUSINESS_ADMIN", origin).map(item => item.path)).toEqual(["/dashboard", "/sms", "/email-marketing", "/youtube", "/learn", "/docs"]);
  expect(mobileWorkspaceDestinations("TEAM_LEAD", origin).map(item => item.path)).toEqual(["/learn", "/docs"]);
  expect(mobileWorkspaceDestinations("AGENT", origin).map(item => item.path)).toEqual(["/learn", "/docs"]);
});

it("keeps release and legacy API families on their real workspace origins", () => {
  expect(resolveWorkspaceOrigin("https://api.nexadly.com", false)).toBe("https://whatsapp.nexadly.com");
  expect(resolveWorkspaceOrigin("https://api.nextedly.com/", false)).toBe("https://whatsapp.nextedly.com");
  expect(resolveWorkspaceOrigin("http://127.0.0.1:3001", false)).toBe("https://whatsapp.nexadly.com");
});
it("allows an explicit local development preview without weakening release destinations", () => {
  expect(resolveWorkspaceOrigin("http://10.0.2.2:3001", true)).toBe("http://10.0.2.2:3000");
  expect(resolveWorkspaceOrigin("http://10.0.2.2:3001", true, undefined, "http://10.0.2.2:3032")).toBe("http://10.0.2.2:3032");
  expect(resolveWorkspaceOrigin("https://api.nexadly.com", false, undefined, "http://10.0.2.2:3032")).toBe("https://whatsapp.nexadly.com");
});
it("preserves partner branding ahead of overrides and never forwards credentials or arbitrary API hosts", () => {
  const partner = "https://customers.partner.example";
  expect(resolveWorkspaceOrigin("https://api.nexadly.com", false, partner, "https://other.example")).toBe(partner);
  for (const input of ["https://user:password@example.test", "https://portal.example/path", "https://portal.example/?token=private", "javascript:alert(1)", "http://external.example"]) {
    expect(resolveWorkspaceOrigin("https://api.nexadly.com", false, input, input)).toBe("https://whatsapp.nexadly.com");
  }
  expect(resolveWorkspaceOrigin("https://api.nexadly.com@untrusted.example", true)).toBe("https://whatsapp.nexadly.com");
});
it("shows role-appropriate web tools and public help without passing a native session", () => {
  const origin = "https://whatsapp.nexadly.com";
  expect(mobileWorkspaceDestinations("AGENT", origin).map(item => item.path)).toEqual(["/learn", "/docs"]);
  expect(mobileWorkspaceDestinations("TEAM_LEAD", origin).map(item => item.path)).toEqual(["/instagram/chatbots", "/learn", "/docs"]);
  const admin = mobileWorkspaceDestinations("BUSINESS_ADMIN", origin);
  expect(admin.map(item => item.path)).toEqual(["/dashboard", "/sms", "/email-marketing", "/instagram/chatbots", "/youtube", "/learn", "/docs"]);
  for (const item of admin) { const url = new URL(item.url); expect(url.origin).toBe(origin); expect(url.search).toBe(""); expect(url.hash).toBe(""); expect(url.username).toBe(""); }
  expect(mobileWorkspaceDestinations("SUPER_ADMIN", origin)).toEqual([]);
});
