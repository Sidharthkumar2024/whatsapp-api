import { expect, it } from "vitest";
import { onConnected, reportConnected, saveResultFor } from "./saveSignal";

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

it("keeps a connection reported before the popup is ready, and shows it once", () => {
  const seen: string[] = [];
  reportConnected("Messenger");
  const stop = onConnected((account) => seen.push(account.name), true);
  expect(seen).toEqual(["Messenger"]);
  reportConnected("Instagram inbox");
  expect(seen).toEqual(["Messenger", "Instagram inbox"]);
  stop();
  const again: string[] = [];
  onConnected((account) => again.push(account.name), true)();
  expect(again).toEqual([]);
});
