"use client";

// Animated dot-matrix illustrations for the landing page (v2). Each scene is
// drawn procedurally on a canvas: a grid of dots whose brightness changes over
// time. Runs at ~30 fps only while visible, and shows a still frame when the
// visitor prefers reduced motion. Purely decorative (aria-hidden); the caption
// beside it carries the meaning.

import { useEffect, useRef } from "react";

export type DotScene = "hub" | "chat" | "flow" | "bars" | "calendar" | "cart" | "kanban" | "posts";

type Field = Float32Array;
type Painter = (field: Field, cols: number, rows: number, t: number) => void;

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const set = (f: Field, cols: number, rows: number, x: number, y: number, v: number) => {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= cols || yi >= rows) return;
  const i = yi * cols + xi;
  if (v > f[i]) f[i] = v;
};
const rect = (f: Field, cols: number, rows: number, x: number, y: number, w: number, h: number, edge: number, fill = 0) => {
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const border = xx === 0 || yy === 0 || xx === w - 1 || yy === h - 1;
      set(f, cols, rows, x + xx, y + yy, border ? edge : fill);
    }
  }
};
const line = (f: Field, cols: number, rows: number, x0: number, y0: number, x1: number, y1: number, v: number) => {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  for (let s = 0; s <= steps; s++) set(f, cols, rows, x0 + ((x1 - x0) * s) / steps, y0 + ((y1 - y0) * s) / steps, v);
};
const frac = (v: number) => v - Math.floor(v);

/** Channels around a central inbox; messages travel in along the lines. */
const hub: Painter = (f, cols, rows, t) => {
  const cx = Math.floor(cols / 2);
  const cy = Math.floor(rows / 2);
  const pulse = 0.55 + 0.45 * Math.sin(t * 2.2);
  rect(f, cols, rows, cx - 3, cy - 3, 7, 7, pulse, 0.18);
  rect(f, cols, rows, cx - 1, cy - 1, 3, 3, 1, 1);
  const sats = [
    [3, 3], [cols - 4, 3], [3, rows - 4], [cols - 4, rows - 4], [cx, 1], [cx, rows - 2], [1, cy], [cols - 2, cy],
  ];
  sats.forEach(([sx, sy], i) => {
    line(f, cols, rows, sx, sy, cx, cy, 0.1);
    rect(f, cols, rows, sx - 1, sy - 1, 3, 3, 0.7 + 0.3 * Math.sin(t * 3 + i), 0.35);
    const p = frac(t * 0.45 + i / sats.length);
    set(f, cols, rows, sx + (cx - sx) * p, sy + (cy - sy) * p, 1);
    set(f, cols, rows, sx + (cx - sx) * Math.max(0, p - 0.06), sy + (cy - sy) * Math.max(0, p - 0.06), 0.5);
  });
};

/** A phone with a conversation: the newest reply pops in, the AI is typing. */
const chat: Painter = (f, cols, rows, t) => {
  const fx = Math.floor(cols * 0.18);
  const fy = 1;
  const fw = cols - fx * 2;
  const fh = rows - 2;
  rect(f, cols, rows, fx, fy, fw, fh, 0.55, 0);
  const mid = fx + Math.floor(fw / 2);
  for (let x = mid - 2; x <= mid + 2; x++) set(f, cols, rows, x, fy + 1, 0.4);
  const bw = Math.floor((fw - 4) * 0.72);
  const bh = 3;
  const msgs = [{ right: false, len: 0.9 }, { right: true, len: 0.7 }, { right: false, len: 0.8 }, { right: true, len: 0.62 }];
  const fresh = clamp((frac(t / 6) * 6) / 0.6);
  msgs.forEach((m, i) => {
    const y = fy + 3 + i * (bh + 2);
    if (y + bh >= fy + fh - 4) return;
    const w = Math.max(5, Math.round(bw * m.len));
    const x = m.right ? fx + fw - 2 - w : fx + 2;
    const a = i === msgs.length - 1 ? fresh : 1;
    rect(f, cols, rows, x, y, w, bh, (m.right ? 0.9 : 0.6) * a, m.right ? 0.25 * a : 0.12 * a);
    if (m.right && i === msgs.length - 1 && a >= 1) set(f, cols, rows, x + w - 2, y + 1, 1);
  });
  const ty = fy + fh - 4;
  rect(f, cols, rows, fx + 2, ty, 9, 3, 0.45, 0.1);
  for (let d = 0; d < 3; d++) set(f, cols, rows, fx + 4 + d * 2, ty + 1, 0.35 + 0.65 * clamp(Math.sin(t * 6 - d * 0.9)));
};

/** A chatbot: steps light up as a message passes through them. */
const flow: Painter = (f, cols, rows, t) => {
  const nodes = [
    [3, 3], [Math.floor(cols / 2) - 2, 3], [cols - 7, 3],
    [cols - 7, rows - 7], [Math.floor(cols / 2) - 2, rows - 7], [3, rows - 7],
  ];
  const p = frac(t / 6) * nodes.length;
  nodes.forEach(([x, y], i) => {
    const [nx, ny] = nodes[(i + 1) % nodes.length];
    line(f, cols, rows, x + 2, y + 2, nx + 2, ny + 2, 0.12);
    const lit = clamp(1 - Math.abs(p - i) * 1.4);
    rect(f, cols, rows, x, y, 5, 5, 0.45 + 0.55 * lit, 0.15 + 0.6 * lit);
  });
  const i = Math.floor(p);
  const [x0, y0] = nodes[i];
  const [x1, y1] = nodes[(i + 1) % nodes.length];
  const k = p - i;
  set(f, cols, rows, x0 + 2 + (x1 - x0) * k, y0 + 2 + (y1 - y0) * k, 1);
};

/** Campaign results: bars rise and settle, a trend dot runs along the top. */
const bars: Painter = (f, cols, rows, t) => {
  const n = Math.floor((cols - 4) / 3);
  for (let b = 0; b < n; b++) {
    const target = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(b * 0.9 + 1.3));
    const grow = 0.35 + 0.65 * clamp((frac(t / 6) * 6 - b * 0.15) / 0.8);
    const h = Math.round((rows - 4) * target * grow);
    for (let y = 0; y < h; y++) {
      const v = 0.3 + 0.7 * (y / Math.max(1, h));
      set(f, cols, rows, 2 + b * 3, rows - 2 - y, v);
      set(f, cols, rows, 3 + b * 3, rows - 2 - y, v);
    }
  }
  const x = frac(t / 4) * (cols - 4) + 2;
  set(f, cols, rows, x, 2 + 1.5 * Math.sin(x * 0.5), 1);
  for (let xx = 2; xx < cols - 2; xx++) set(f, cols, rows, xx, rows - 1, 0.25);
};

/** A month view: a free slot is picked and confirmed. */
const calendar: Painter = (f, cols, rows, t) => {
  const cell = Math.max(3, Math.floor(Math.min((cols - 2) / 7, (rows - 4) / 5)));
  const ox = Math.floor((cols - cell * 7) / 2);
  const oy = 3;
  for (let x = ox; x < ox + cell * 7; x++) set(f, cols, rows, x, 1, 0.5);
  const pick = Math.floor(t / 1.6) % 35;
  for (let d = 0; d < 35; d++) {
    const x = ox + (d % 7) * cell;
    const y = oy + Math.floor(d / 7) * cell;
    if (y + cell - 1 >= rows) continue;
    const busy = (d * 7) % 5 === 0;
    const on = d === pick;
    rect(f, cols, rows, x, y, cell - 1, cell - 1, on ? 1 : busy ? 0.35 : 0.14, on ? 0.75 : busy ? 0.25 : 0);
  }
};

/** A cart: items drop in one after another. */
const cart: Painter = (f, cols, rows, t) => {
  const bx = Math.floor(cols * 0.2);
  const by = Math.floor(rows * 0.45);
  const bw = Math.floor(cols * 0.6);
  const bh = Math.floor(rows * 0.3);
  line(f, cols, rows, bx - 3, by - 3, bx, by, 0.8);
  line(f, cols, rows, bx, by, bx + bw, by, 0.8);
  line(f, cols, rows, bx + 1, by + bh, bx + bw - 1, by + bh, 0.8);
  line(f, cols, rows, bx, by, bx + 1, by + bh, 0.8);
  line(f, cols, rows, bx + bw, by, bx + bw - 1, by + bh, 0.8);
  rect(f, cols, rows, bx + 2, by + bh + 2, 2, 2, 0.9, 0.9);
  rect(f, cols, rows, bx + bw - 4, by + bh + 2, 2, 2, 0.9, 0.9);
  const cycle = frac(t / 5) * 5;
  for (let i = 0; i < 4; i++) {
    const start = i * 1.1;
    if (cycle < start) continue;
    const fall = clamp((cycle - start) / 0.7);
    const x = bx + 3 + i * Math.floor((bw - 6) / 4);
    const y = 1 + (by + bh - 5) * fall;
    rect(f, cols, rows, x, y, 3, 3, 1, 0.7);
  }
};

/** A pipeline: deal cards move from stage to stage. */
const kanban: Painter = (f, cols, rows, t) => {
  const colW = Math.floor((cols - 4) / 3);
  for (let c = 0; c < 3; c++) {
    const x = 2 + c * colW;
    for (let xx = x; xx < x + colW - 2; xx++) set(f, cols, rows, xx, 1, 0.55);
    for (let k = 0; k < 3; k++) rect(f, cols, rows, x, 3 + k * 4, colW - 2, 3, 0.3, 0.1);
  }
  const p = frac(t / 5);
  const from = 2;
  const to = 2 + colW * (p < 0.5 ? 1 : 2);
  const leg = p < 0.5 ? p * 2 : (p - 0.5) * 2;
  const start = p < 0.5 ? from : 2 + colW;
  const x = start + (to - start) * Math.min(1, leg * 1.3);
  rect(f, cols, rows, x, 3 + 4 * 3, colW - 2, 3, 1, 0.65);
};

/** A content calendar: post tiles fill in and get scheduled. */
const posts: Painter = (f, cols, rows, t) => {
  const size = Math.max(4, Math.floor(Math.min((cols - 4) / 4, (rows - 4) / 3)));
  const cycle = frac(t / 6) * 12;
  for (let i = 0; i < 12; i++) {
    const x = 2 + (i % 4) * size;
    const y = 2 + Math.floor(i / 4) * size;
    if (y + size - 1 >= rows) continue;
    const on = cycle > i;
    rect(f, cols, rows, x, y, size - 1, size - 1, on ? 0.85 : 0.18, on ? 0.18 : 0);
    if (on) set(f, cols, rows, x + Math.floor((size - 1) / 2), y + Math.floor((size - 1) / 2), 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 4 + i)));
  }
};

const SCENES: Record<DotScene, Painter> = { hub, chat, flow, bars, calendar, cart, kanban, posts };

const TONES = {
  lime: { r: 169, g: 211, b: 139 },
  violet: { r: 184, g: 179, b: 255 },
  /** White structure with green highlights (landing v3). */
  duo: { r: 255, g: 255, b: 255 },
} as const;
const HIGHLIGHT = { r: 74, g: 222, b: 128 };

export function DotMatrix({
  scene,
  cols = 30,
  rows = 22,
  tone = "lime",
  className,
}: {
  scene: DotScene;
  cols?: number;
  rows?: number;
  tone?: keyof typeof TONES;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const paint = SCENES[scene];
    const { r, g, b } = TONES[tone];
    const field = new Float32Array(cols * rows);
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let visible = true;
    let last = 0;
    const started = performance.now();

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
    };
    const draw = (t: number) => {
      field.fill(0);
      paint(field, cols, rows, t);
      const cw = canvas.width / cols;
      const ch = canvas.height / rows;
      const s = Math.min(cw, ch) * 0.66;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const v = field[y * cols + x];
          if (tone === "duo" && v < 0.05) continue;
          ctx.fillStyle = tone === "duo" && v >= 0.92
            ? `rgba(${HIGHLIGHT.r},${HIGHLIGHT.g},${HIGHLIGHT.b},1)`
            : `rgba(${r},${g},${b},${(tone === "duo" ? 0.16 + 0.84 * v : 0.07 + 0.93 * v).toFixed(3)})`;
          ctx.fillRect(x * cw + (cw - s) / 2, y * ch + (ch - s) / 2, s, s);
        }
      }
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || now - last < 33) return;
      last = now;
      draw((now - started) / 1000);
    };

    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (reduce) draw(2.4);
    });
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }, { rootMargin: "100px" });
    io.observe(canvas);
    if (reduce) draw(2.4);
    else raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, [scene, cols, rows, tone]);

  return <canvas ref={ref} aria-hidden="true" className={className} style={{ width: "100%", height: "100%", display: "block" }} />;
}
