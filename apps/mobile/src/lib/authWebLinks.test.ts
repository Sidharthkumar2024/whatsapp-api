import { resolveAuthWebLinks } from "./authWebLinks";

const hosted = {
  signup: "https://signup.nexadly.com/signup",
  resetPassword: "https://login.nexadly.com/reset-password",
};

describe("mobile account links", () => {
  it("opens the approved Nexadly web paths in a release build", () => {
    expect(resolveAuthWebLinks("https://api.nexadly.com", false)).toEqual(hosted);
    expect(resolveAuthWebLinks("http://localhost:3001", false)).toEqual(hosted);
  });

  it("keeps legacy Nextedly API deployments in their own host family", () => {
    expect(resolveAuthWebLinks("https://api.nextedly.com/", false)).toEqual({
      signup: "https://signup.nextedly.com/signup",
      resetPassword: "https://login.nextedly.com/reset-password",
    });
  });

  it.each(["localhost", "127.0.0.1", "10.0.2.2"])("uses the local web profile for %s in development", (host) => {
    expect(resolveAuthWebLinks(`http://${host}:3001`, true)).toEqual({
      signup: `http://${host}:3000/signup`,
      resetPassword: `http://${host}:3000/reset-password`,
    });
  });

  it.each([
    "https://external.example",
    "http://localhost:3001@external.example",
    "http://localhost:3001/?token=never-forward",
    "http://localhost:3001/reset-password",
  ])("does not derive a browser destination from %s", (apiBase) => {
    expect(resolveAuthWebLinks(apiBase, true)).toEqual(hosted);
  });
});
