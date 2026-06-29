import { describe, expect, it } from "vitest";
import { buildFacebookFeedBody } from "./socialFacebook";

describe("buildFacebookFeedBody", () => {
  it("uses the caption as the message", () => {
    expect(buildFacebookFeedBody({ caption: "Hello world", mediaUrls: [] })).toEqual({
      message: "Hello world",
    });
  });
  it("attaches the first http(s) media url as a link", () => {
    expect(
      buildFacebookFeedBody({ caption: "See this", mediaUrls: ["not-a-url", "https://x.com/p"] }),
    ).toEqual({ message: "See this", link: "https://x.com/p" });
  });
  it("ignores non-url media", () => {
    expect(buildFacebookFeedBody({ caption: "Hi", mediaUrls: ["media-id-123"] })).toEqual({
      message: "Hi",
    });
  });
});
