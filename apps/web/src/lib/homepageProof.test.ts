import { describe, expect, it } from "vitest";
import { readProof } from "../components/marketing/motion/proofContent";

const row = (data: unknown, extra = {}) => ({ slug: "a", title: "Asha", body: "Setup took one afternoon.", excerpt: null, data, ...extra });

describe("homepage proof", () => {
  it("reads a published review", () => {
    expect(readProof([row({ kind: "review", rating: 5, source: "SIDHITA studio", link: "https://example.com/r" })])).toEqual([
      { slug: "a", kind: "review", title: "Asha", text: "Setup took one afternoon.", source: "SIDHITA studio", link: "https://example.com/r", image: undefined, rating: 5 },
    ]);
  });
  it("drops records without a kind, a title or review text", () => {
    expect(readProof([row(null), row({ kind: "other" }), row({ kind: "review" }, { title: " " }), row({ kind: "review" }, { body: null })])).toEqual([]);
    expect(readProof(null)).toEqual([]);
  });
  it("ignores unsafe addresses and impossible ratings", () => {
    expect(readProof([row({ kind: "review", link: "javascript:alert(1)", image: "http://x.test/a.png", rating: 9 })])[0]).toMatchObject({ link: undefined, image: undefined, rating: undefined });
  });
});
