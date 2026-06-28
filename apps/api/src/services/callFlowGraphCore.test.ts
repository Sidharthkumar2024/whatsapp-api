import { describe, expect, it } from "vitest";
import {
  buildStarterCallFlow,
  entryNode,
  resolveNext,
  validateCallGraph,
  type CallNode,
} from "./callFlowGraphCore";

describe("validateCallGraph", () => {
  it("accepts the starter flow", () => {
    const { nodes } = buildStarterCallFlow();
    expect(validateCallGraph(nodes)).toEqual({ valid: true, errors: [] });
  });

  it("rejects an empty graph", () => {
    expect(validateCallGraph([]).valid).toBe(false);
  });

  it("flags a dangling next target", () => {
    const nodes: CallNode[] = [
      { id: "a", type: "GREETING", isEntry: true, next: "ghost" },
    ];
    const r = validateCallGraph(nodes);
    expect(r.valid).toBe(false);
    expect(r.errors.join(" ")).toMatch(/ghost/);
  });

  it("flags a menu with no options and a dangling option target", () => {
    expect(validateCallGraph([{ id: "m", type: "MENU", isEntry: true }]).valid).toBe(false);
    const r = validateCallGraph([
      { id: "m", type: "MENU", isEntry: true, options: [{ digit: "1", to: "nope" }] },
    ]);
    expect(r.errors.join(" ")).toMatch(/nope/);
  });

  it("flags duplicate ids and unknown types", () => {
    const r = validateCallGraph([
      { id: "a", type: "GREETING", isEntry: true },
      { id: "a", type: "WAT" },
    ]);
    expect(r.errors.join(" ")).toMatch(/Duplicate node id: a/);
    expect(r.errors.join(" ")).toMatch(/unknown type: WAT/);
  });
});

describe("entryNode", () => {
  it("prefers isEntry, falls back to the first node", () => {
    expect(entryNode([{ id: "a", type: "GREETING" }, { id: "b", type: "MENU", isEntry: true }])!.id).toBe("b");
    expect(entryNode([{ id: "a", type: "GREETING" }])!.id).toBe("a");
    expect(entryNode([])).toBeNull();
  });
});

describe("resolveNext", () => {
  it("routes a MENU by DTMF digit", () => {
    const menu: CallNode = {
      id: "m",
      type: "MENU",
      options: [
        { digit: "1", to: "sales" },
        { digit: "2", to: "vm" },
      ],
    };
    expect(resolveNext(menu, "1")).toBe("sales");
    expect(resolveNext(menu, "9")).toBeNull();
    expect(resolveNext(menu)).toBeNull();
  });

  it("follows `next` for non-menu nodes", () => {
    expect(resolveNext({ id: "g", type: "GREETING", next: "m" })).toBe("m");
    expect(resolveNext({ id: "h", type: "HANGUP" })).toBeNull();
  });
});
