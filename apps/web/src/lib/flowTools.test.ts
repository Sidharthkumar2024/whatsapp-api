import { describe, expect, it } from "vitest";
import { checkFlow, outgoingTargets, tidyLayout, type ToolNode } from "./flowTools";

const n = (id: string, type: string, extra: Partial<ToolNode> = {}): ToolNode => ({ id, type, config: {}, ...extra });

describe("tidyLayout", () => {
  it("lays steps out in columns by distance from the start", () => {
    const nodes = [
      n("s", "START", { isEntry: true, next: "a" }),
      n("a", "BUSINESS_HOURS_CHECK", { branches: { open: "b", closed: "c" } }),
      n("b", "MESSAGE"),
      n("c", "MESSAGE"),
      n("orphan", "MESSAGE"),
    ];
    const pos = tidyLayout(nodes, []);
    expect(pos.s).toEqual({ x: 80, y: 80 });
    expect(pos.a.x).toBe(380);
    expect(pos.b.x).toBe(680);
    expect(pos.c).toEqual({ x: 680, y: 220 });
    expect(pos.orphan.x).toBe(980);
  });

  it("leaves room under a step that has several answers", () => {
    const nodes = [
      n("s", "START", { isEntry: true, branches: { a: "ask", b: "later" } }),
      n("ask", "BUTTONS", { branches: { one: "s", two: "s", three: "s", four: "s" } }),
      n("later", "MESSAGE"),
    ];
    const pos = tidyLayout(nodes, []);
    expect(pos.later.y - pos.ask.y).toBe(140 + 3 * 34);
  });

  it("does not push go-to targets to the right", () => {
    const nodes = [n("s", "START", { isEntry: true, next: "g" }), n("g", "GO_TO_STEP", { config: { targetNodeId: "s" } })];
    expect(tidyLayout(nodes, []).s.x).toBe(80);
    expect(outgoingTargets(nodes[1], [])).toEqual(["s"]);
  });
});

describe("checkFlow", () => {
  it("reports missing settings, broken links and unconnected outputs", () => {
    const nodes = [
      n("s", "START", { isEntry: true, next: "q" }),
      n("q", "ASK_QUESTION", { config: { question: "Email?", saveAs: "" }, branches: { gave_up: "gone" } }),
      n("lonely", "MESSAGE", { config: { text: "hi" } }),
    ];
    const problems = checkFlow(nodes, []);
    expect(problems.filter((p) => p.severity === "error").map((p) => p.message)).toEqual([
      "Name the variable that stores the answer.",
      "Leads to a step that no longer exists (gone).",
    ]);
    expect(problems.some((p) => p.nodeId === "q" && /"answered" output/.test(p.message))).toBe(true);
    expect(problems.some((p) => p.nodeId === "lonely" && /never runs/.test(p.message))).toBe(true);
  });

  it("accepts a complete flow", () => {
    const nodes = [
      n("s", "START", { isEntry: true, next: "m" }),
      n("m", "MESSAGE", { config: { text: "Hello" }, next: "e" }),
      n("e", "END"),
    ];
    expect(checkFlow(nodes, [])).toEqual([]);
  });

  it("follows wired edges for reachability", () => {
    const nodes = [n("s", "START", { isEntry: true }), n("m", "MESSAGE", { config: { text: "x" } })];
    expect(checkFlow(nodes, [{ from: "s", to: "m" }])).toEqual([]);
  });

  it("flags missing media and invalid coordinates as errors without treating zero coordinates as missing", () => {
    const nodes = [
      n("s", "START", { isEntry: true, next: "image" }),
      n("image", "IMAGE", { config: { mediaUrl: "" }, next: "location" }),
      n("location", "LOCATION", { config: { latitude: null, longitude: 181 }, next: "zero" }),
      n("zero", "LOCATION", { config: { latitude: 0, longitude: "0" } }),
    ];
    expect(checkFlow(nodes, []).map(({ nodeId }) => nodeId)).toEqual(["image", "location"]);
  });
});
