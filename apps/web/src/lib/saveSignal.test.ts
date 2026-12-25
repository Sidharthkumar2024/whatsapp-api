import { expect, it } from "vitest";
import { saveResultFor } from "./saveSignal";

it.each([
  ["Save preferences", "Saved successfully"],
  ["Save as draft", "Draft saved successfully"],
  ["  Update\n plan ", "Saved successfully"],
  ["Create campaign", "Created successfully"],
  ["Delete", "Deleted successfully"],
])("confirms %s", (label, text) => expect(saveResultFor(label)).toBe(text));

it.each(["Send now", "Test connection", "Preview", "Addresses", "Set up alert messages", ""])(
  "does not claim success for %s", (label) => expect(saveResultFor(label)).toBeNull(),
);
