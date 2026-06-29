import { describe, expect, it } from "vitest";
import { instagramMediaContainer } from "./socialInstagram";

describe("instagramMediaContainer", () => {
  it("uses the first http(s) media url + caption", () => {
    expect(
      instagramMediaContainer({ caption: "hi", mediaUrls: ["x", "https://cdn/i.jpg"] }),
    ).toEqual({ imageUrl: "https://cdn/i.jpg", caption: "hi" });
  });
  it("returns null when there's no media URL (IG can't post text-only)", () => {
    expect(instagramMediaContainer({ caption: "hi", mediaUrls: [] })).toBeNull();
    expect(instagramMediaContainer({ caption: "hi", mediaUrls: ["not-a-url"] })).toBeNull();
  });
});
