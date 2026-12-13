// Pixel-art engine for the landing page (v3). Pure: no DOM.
//
// A scene paints a square grid each frame. Positive values are white,
// negative values are the accent green; the size of the value is how bright
// the pixel is. The canvas eases what it shows toward each new frame, so
// moving things leave a soft trail and one scene morphs into the next.

export const GRID = 48;

export class Pixels {
  readonly size: number;
  readonly values: Float32Array;

  constructor(size = GRID) {
    this.size = size;
    this.values = new Float32Array(size * size);
  }

  clear() {
    this.values.fill(0);
  }

  /** One pixel. The brighter of the old and new value wins. */
  set(x: number, y: number, value: number) {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.size || yi >= this.size) return;
    const i = yi * this.size + xi;
    if (Math.abs(value) >= Math.abs(this.values[i])) this.values[i] = value;
  }

  /** Outline of a box; `fill` paints the inside too. */
  rect(x: number, y: number, w: number, h: number, edge: number, fill = 0) {
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const border = xx === 0 || yy === 0 || xx === w - 1 || yy === h - 1;
        if (border) this.set(x + xx, y + yy, edge);
        else if (fill) this.set(x + xx, y + yy, fill);
      }
    }
  }

  /** A box with its corners left out, so it reads as rounded. */
  round(x: number, y: number, w: number, h: number, edge: number, fill = 0) {
    for (let yy = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++) {
        const corner = (xx === 0 || xx === w - 1) && (yy === 0 || yy === h - 1);
        if (corner) continue;
        const border = xx === 0 || yy === 0 || xx === w - 1 || yy === h - 1;
        if (border) this.set(x + xx, y + yy, edge);
        else if (fill) this.set(x + xx, y + yy, fill);
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, value: number) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let s = 0; s <= steps; s++) this.set(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps, value);
  }

  /** Dotted line: every other pixel. */
  dotted(x0: number, y0: number, x1: number, y1: number, value: number) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let s = 0; s <= steps; s += 2) this.set(x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps, value);
  }

  /** Small picture from rows of text: "#" paints, anything else is empty. */
  bitmap(x: number, y: number, rows: readonly string[], value: number) {
    rows.forEach((row, yy) => {
      for (let xx = 0; xx < row.length; xx++) if (row[xx] === "#") this.set(x + xx, y + yy, value);
    });
  }

  /** Circle outline. */
  circle(cx: number, cy: number, r: number, value: number) {
    const steps = Math.max(12, Math.round(r * 7));
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2;
      this.set(cx + Math.cos(a) * r, cy + Math.sin(a) * r, value);
    }
  }
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const frac = (v: number) => v - Math.floor(v);
/** 0 → 1 → 0 over one period, smooth. */
export const pulse = (t: number, period: number, offset = 0) => 0.5 - 0.5 * Math.cos(((t + offset) / period) * Math.PI * 2);

/**
 * Ease what is shown toward the latest frame. `k` is the share of the gap
 * closed per 60 fps frame; `dtMs` keeps it the same at any frame rate.
 */
export function easeToward(shown: Float32Array, target: Float32Array, dtMs: number, k = 0.22) {
  const step = 1 - Math.pow(1 - k, Math.max(0, dtMs) / (1000 / 60));
  for (let i = 0; i < shown.length; i++) shown[i] += (target[i] - shown[i]) * step;
}
