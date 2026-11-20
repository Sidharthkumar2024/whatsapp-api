const decode = jest.requireActual("./decodeUriComponent.cjs") as (value: string) => string;
jest.mock("decode-uri-component", () => jest.requireActual("./decodeUriComponent.cjs"));
describe("Metro query decoder boundary", () => {
  it.each([["caf%C3%A9", "café"], ["%E0%A4%A8%E0%A4%AE", "नम"], ["a%2Bb", "a+b"], ["a+b", "a+b"], ["%26%3D%3F", "&=?"]])("decodes valid component %s", (input, output) => expect(decode(input)).toBe(output));
  it.each(["%zz", "%FE%FF", "%E0%A4%A", "%", "name%20ok%zz"])("preserves malformed component predictably: %s", input => expect(decode(input)).toBe(input));
  it("bounds hostile distinct-run and recursive-fallback inputs without recovery scans", () => {
    const long = "%C0%AFx".repeat(32_000) + "%zz"; expect(decode(long)).toBe(long);
    const malformed = "%C0%AF".repeat(2000); expect(decode(malformed)).toBe(malformed);
  });
  it("preserves query-string's real CommonJS parser contract and plus handling", () => {
    const query = jest.requireActual<{ parse(value: string): Record<string, string> }>("query-string");
    expect(query.parse("name=caf%C3%A9&space=a+b&literal=a%2Bb&bad=%zz")).toEqual({ name: "café", space: "a b", literal: "a+b", bad: "%zz" });
  });
});
