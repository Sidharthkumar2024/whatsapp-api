import { retainSelectedCall } from "./callHistory";

const selected = { id: "selected-old-call", status: "CONNECTED", claimedByMe: true };
const history = Array.from({ length: 60 }, (_value, index) => ({ id: `newer-${index}`, status: "ENDED", claimedByMe: false }));

it("retains the owned ongoing call omitted by both bounded history windows", async () => {
  const load = jest.fn().mockResolvedValue(selected);
  const rows = await retainSelectedCall(history, selected.id, load);
  expect(load).toHaveBeenCalledWith(selected.id);
  expect(rows).toHaveLength(61);
  expect(rows.find(call => call.id === selected.id)).toEqual(selected);
  expect(history).toHaveLength(60);
});
it("fails closed when direct access was revoked or the call disappeared", async () => {
  for (const status of [403, 404]) {
    const rows = await retainSelectedCall(history, selected.id, jest.fn().mockRejectedValue({ status }));
    expect(rows.some(call => call.id === selected.id)).toBe(false);
  }
});
it("does not retain terminal, unowned or mismatched direct results", async () => {
  for (const call of [{ ...selected, status: "ENDED" }, { ...selected, claimedByMe: false }, { ...selected, id: "different-call" }]) {
    expect(await retainSelectedCall(history, selected.id, async () => call)).toBe(history);
  }
});
it("fails closed when the same-account request rejects after an identity switch", async () => {
  expect(await retainSelectedCall(history, selected.id, jest.fn().mockRejectedValue(new Error("Call account changed.")))).toBe(history);
});
it("does not request or duplicate a selected call already returned by the list", async () => {
  const load = jest.fn();
  expect(await retainSelectedCall([selected], selected.id, load)).toEqual([selected]);
  expect(await retainSelectedCall(history, undefined, load)).toBe(history);
  expect(load).not.toHaveBeenCalled();
});
