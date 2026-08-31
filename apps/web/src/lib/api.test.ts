import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiClientError } from "./api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("web API response envelope", () => {
  it.each([
    [null, null],
    [false, false],
    [0, 0],
    ["", ""],
  ])("accepts a successful response with falsy data %#", async (data, expected) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true, data }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    await expect(api.get("/api/v1/test")).resolves.toBe(expected);
  });

  it("still rejects a success envelope that omits data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    await expect(api.get("/api/v1/test")).rejects.toBeInstanceOf(ApiClientError);
  });
});
