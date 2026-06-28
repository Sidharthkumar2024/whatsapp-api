import { describe, expect, it } from "vitest";
import { audienceUsersBody } from "./metaAudiencePayload";

describe("audienceUsersBody", () => {
  it("wraps hashes in the PHONE customer-file schema as a stringified payload", () => {
    const body = audienceUsersBody(["aaa", "bbb"]);
    expect(JSON.parse(body.payload)).toEqual({
      schema: ["PHONE"],
      data: [["aaa"], ["bbb"]],
    });
  });

  it("handles an empty batch", () => {
    expect(JSON.parse(audienceUsersBody([]).payload)).toEqual({ schema: ["PHONE"], data: [] });
  });
});
