import { describe, expect, it } from "vitest";
import { easeToward, GRID, Pixels } from "../components/marketing/v3/pixel/engine";
import { SCENES } from "../components/marketing/v3/pixel/scenes";

describe("pixel art engine", () => {
  it("keeps the brighter value and ignores pixels off the grid", () => {
    const p = new Pixels(4);
    p.set(1, 1, 0.4);
    p.set(1, 1, -0.9);
    p.set(1, 1, 0.2);
    p.set(-1, 9, 1);
    expect(p.values[5]).toBeCloseTo(-0.9);
    expect([...p.values].filter((v) => v !== 0)).toHaveLength(1);
  });

  it("eases toward the next frame at the same speed at any frame rate", () => {
    const a = new Float32Array([0]);
    const b = new Float32Array([0]);
    const target = new Float32Array([1]);
    easeToward(a, target, 1000 / 60);
    easeToward(a, target, 1000 / 60);
    easeToward(b, target, 2000 / 60);
    expect(a[0]).toBeCloseTo(b[0], 5);
    expect(a[0]).toBeGreaterThan(0.3);
    expect(a[0]).toBeLessThan(1);
  });

  it("every scene draws white and green pixels inside the grid at any moment", () => {
    for (const [name, paint] of Object.entries(SCENES)) {
      for (const t of [0, 0.7, 2.1, 4.4, 9.3]) {
        const p = new Pixels(GRID);
        paint(p, t);
        const values = [...p.values];
        expect(values.filter((v) => v > 0.3).length, `${name} white @${t}`).toBeGreaterThan(20);
        expect(values.some((v) => v < -0.3), `${name} green @${t}`).toBe(true);
        expect(values.every((v) => Number.isFinite(v) && Math.abs(v) <= 1), name).toBe(true);
      }
    }
  });
});
