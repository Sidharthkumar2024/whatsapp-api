import { expect, it } from "vitest";
import { z } from "zod";
import { queryBoolean } from "./queryBoolean";

it("reads false as false and keeps a missing value missing", () => {
  const schema = z.object({ on: queryBoolean().optional() });
  expect(schema.parse({ on: "false" }).on).toBe(false);
  expect(schema.parse({ on: "0" }).on).toBe(false);
  expect(schema.parse({ on: "true" }).on).toBe(true);
  expect(schema.parse({}).on).toBeUndefined();
  expect(z.object({ on: queryBoolean().default(true) }).parse({}).on).toBe(true);
});
