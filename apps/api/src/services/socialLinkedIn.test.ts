import { afterEach, describe, expect, it, vi } from "vitest";
import { publishToLinkedIn } from "./socialLinkedIn";

const account = { id: "linkedin-account", token: "fixture-token", authorUrn: "urn:li:organization:815" };
const post = { commentary: "News from our team", due: true };

afterEach(() => vi.unstubAllGlobals());

describe("publishToLinkedIn", () => {
  it.each(["urn:li:organization:815", "urn:li:person:oaE_12"])("publishes text to the authorized author %s", async authorUrn => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:ugcPost:123" } }));
    vi.stubGlobal("fetch", request);
    await expect(publishToLinkedIn({ ...account, authorUrn }, post)).resolves.toEqual({ accountId: account.id, ok: true, providerPostId: "urn:li:ugcPost:123" });
    expect(request).toHaveBeenCalledTimes(1);
    const [[url, options]] = request.mock.calls;
    expect(url).toBe("https://api.linkedin.com/rest/posts");
    expect(options).toMatchObject({ method: "POST", redirect: "error", headers: { Authorization: "Bearer fixture-token", "Linkedin-Version": "202611", "X-Restli-Protocol-Version": "2.0.0" } });
    expect(JSON.parse(options.body)).toEqual({
      author: authorUrn,
      commentary: post.commentary,
      visibility: "PUBLIC",
      lifecycleState: "PUBLISHED",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      isReshareDisabledByAuthor: false,
    });
  });

  it("blocks bad author, invalid text, and premature dispatch", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    await expect(publishToLinkedIn({ ...account, authorUrn: "other-account" }, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    await expect(publishToLinkedIn(account, { ...post, commentary: "a".repeat(3001) })).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    await expect(publishToLinkedIn(account, { ...post, due: false })).resolves.toMatchObject({ ok: false, outcomeUncertain: false });
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps reserved punctuation literal in plain text", async () => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:123" } }));
    vi.stubGlobal("fetch", request);
    await publishToLinkedIn(account, { ...post, commentary: "@[Company](urn:li:organization:456) #launch" });
    expect(JSON.parse(request.mock.calls[0][1].body).commentary).toBe("\\@\\[Company\\]\\(urn:li:organization:456\\) \\#launch");
  });

  it("returns a safe rejection message after a typed provider denial", async () => {
    const request = vi.fn().mockResolvedValue(Response.json({ status: 403, message: "sensitive provider details" }, { status: 403 }));
    vi.stubGlobal("fetch", request);
    const result = await publishToLinkedIn(account, post);
    expect(result).toMatchObject({ ok: false, outcomeUncertain: false });
    expect(result.error).not.toContain("sensitive");
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    () => new Response(null, { status: 201 }),
    () => new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:organization:123" } }),
    () => Response.json({ status: 408 }, { status: 408 }),
    () => Response.json({ status: 503 }, { status: 503 }),
  ])("never retries an unconfirmed post", async reply => {
    const request = vi.fn().mockResolvedValue(reply());
    vi.stubGlobal("fetch", request);
    await expect(publishToLinkedIn(account, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("requires a provider check after a lost response", async () => {
    const request = vi.fn().mockRejectedValue(new Error("connection reset"));
    vi.stubGlobal("fetch", request);
    await expect(publishToLinkedIn(account, post)).resolves.toMatchObject({ ok: false, outcomeUncertain: true });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
