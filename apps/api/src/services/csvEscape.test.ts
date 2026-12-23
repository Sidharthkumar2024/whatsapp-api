import { expect, it } from "vitest";
import { csvEscape } from "./analyticsExport.service";

it.each([
  ['=HYPERLINK("http://x")', `"'=HYPERLINK(""http://x"")"`], ["@SUM(A1)", "'@SUM(A1)"], ["-cmd|x", "'-cmd|x"], [" =1+1", "' =1+1"],
  ["+919810000001", "+919810000001"], ["-12.5", "-12.5"], ["Asha, Delhi", '"Asha, Delhi"'], ["", ""],
])("writes %s safely", (value, cell) => expect(csvEscape(value)).toBe(cell));
it("leaves numbers alone", () => expect(csvEscape(-4)).toBe("-4"));
