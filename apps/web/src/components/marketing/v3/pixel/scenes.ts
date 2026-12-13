// Scenes for the landing page pixel art (v3). Original drawings on a 48×48
// grid. Positive values are white, negative values are green (see engine.ts).

import { clamp01, frac, GRID, Pixels, pulse } from "./engine";

export type Painter = (p: Pixels, t: number) => void;

const C = GRID / 2;

/** Every channel flows into one inbox. */
const hub: Painter = (p, t) => {
  p.round(18, 18, 12, 12, 0.95, 0.12);
  for (const y of [21, 23, 25]) p.line(21, y, 26, y, 0.5);
  p.set(28, 19, -(0.4 + 0.6 * pulse(t, 1.2)));
  const nodes = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
    return [C + Math.cos(a) * 17, C + Math.sin(a) * 17] as const;
  });
  nodes.forEach(([x, y], i) => {
    p.dotted(x, y, C, C, 0.18);
    p.round(Math.round(x) - 3, Math.round(y) - 3, 7, 7, 0.8, 0.15);
    p.set(x, y, 0.6);
    const k = frac(t * 0.5 + i / 6);
    const px = x + (C - x) * k;
    const py = y + (C - y) * k;
    if (k < 0.82) {
      p.set(px, py, -1);
      p.set(x + (C - x) * Math.max(0, k - 0.05), y + (C - y) * Math.max(0, k - 0.05), -0.45);
    }
  });
};

/** A phone: the customer asks, the AI answers, the AI is typing. */
const phone: Painter = (p, t) => {
  p.round(13, 2, 22, 44, 0.9);
  p.line(21, 4, 26, 4, 0.45);
  p.line(20, 43, 27, 43, 0.45);
  const cycle = frac(t / 6);
  const msgs = [
    { y: 8, right: false, w: 14 },
    { y: 15, right: true, w: 16 },
    { y: 22, right: false, w: 11 },
    { y: 29, right: true, w: 14 },
  ];
  msgs.forEach((m, i) => {
    const a = i === msgs.length - 1 ? clamp01(cycle * 5) : 1;
    const x = m.right ? 33 - m.w : 15;
    const tone = m.right ? -0.9 : 0.75;
    p.round(x, m.y, m.w, 5, tone * a);
    p.line(x + 2, m.y + 2, x + m.w - 4, m.y + 2, tone * 0.6 * a);
  });
  p.round(15, 36, 11, 5, 0.5);
  for (let d = 0; d < 3; d++) p.set(18 + d * 2, 38, -(0.3 + 0.7 * pulse(t, 0.9, d * 0.15)));
};

/** A chatbot: a message moves step by step through the flow. */
const flow: Painter = (p, t) => {
  const steps = [[6, 6], [21, 6], [36, 6], [36, 21], [21, 21], [6, 21], [6, 36], [21, 36], [36, 36]] as const;
  const pos = frac(t / 7) * steps.length;
  steps.forEach(([x, y], i) => {
    const next = steps[i + 1];
    if (next) p.dotted(x + 3, y + 3, next[0] + 3, next[1] + 3, 0.2);
    const lit = clamp01(1 - Math.abs(pos - i - 0.5) * 1.2);
    p.round(x, y, 7, 7, lit > 0.3 ? -(0.5 + 0.5 * lit) : 0.75, lit > 0.3 ? -0.35 * lit : 0.12);
  });
  const i = Math.min(steps.length - 2, Math.floor(pos));
  const k = clamp01(pos - i);
  const [x0, y0] = steps[i];
  const [x1, y1] = steps[i + 1];
  p.set(x0 + 3 + (x1 - x0) * k, y0 + 3 + (y1 - y0) * k, -1);
};

/** A decision: questions split the chat into two paths. */
const branch: Painter = (p, t) => {
  p.round(19, 3, 10, 6, 0.85, 0.12);
  p.line(24, 9, 24, 14, 0.4);
  for (let d = 0; d <= 6; d++) {
    p.set(24 - d, 15 + d, 0.85);
    p.set(24 + d, 15 + d, 0.85);
    p.set(24 - d, 27 - d, 0.85);
    p.set(24 + d, 27 - d, 0.85);
  }
  p.line(18, 21, 9, 21, 0.4);
  p.line(9, 21, 9, 32, 0.4);
  p.line(30, 21, 39, 21, 0.4);
  p.line(39, 21, 39, 32, 0.4);
  const left = frac(t / 4) < 0.5;
  p.round(3, 33, 13, 8, left ? -0.95 : 0.6, left ? -0.25 : 0.1);
  p.round(32, 33, 13, 8, left ? 0.6 : -0.95, left ? 0.1 : -0.25);
  const k = frac(t / 2);
  const side = left ? 9 : 39;
  if (k < 0.5) p.set(24, 9 + k * 2 * 12, -1);
  else p.set(side, 21 + (k - 0.5) * 2 * 11, -1);
};

/** Campaign results: bars rise, the newest one in green, a trend line on top. */
const bars: Painter = (p, t) => {
  p.line(4, 42, 44, 42, 0.35);
  p.line(4, 6, 4, 42, 0.2);
  const n = 9;
  for (let b = 0; b < n; b++) {
    const target = 0.3 + 0.6 * (0.5 + 0.5 * Math.sin(b * 0.8 + 0.6)) * (0.6 + 0.4 * (b / n));
    const grow = 0.45 + 0.55 * clamp01(frac(t / 6) * 2.2 - b * 0.08);
    const h = Math.round(30 * target * grow);
    const x = 7 + b * 4;
    const tone = b === n - 1 ? -0.95 : 0.8;
    for (let y = 0; y < h; y++) {
      p.set(x, 41 - y, tone * (0.5 + 0.5 * (y / Math.max(1, h))));
      p.set(x + 1, 41 - y, tone * (0.5 + 0.5 * (y / Math.max(1, h))));
    }
    p.set(x, 39 - h, -0.5);
  }
  const dot = frac(t / 5) * 36 + 6;
  p.set(dot, 8 + 2 * Math.sin(dot * 0.35), -1);
};

/** One message goes out to many people; each lights up when it arrives. */
const broadcast: Painter = (p, t) => {
  p.round(4, 19, 10, 10, -0.95, -0.25);
  const targets = [4, 11, 18, 25, 32, 39];
  targets.forEach((y, i) => {
    p.dotted(14, 24, 34, y + 2, 0.18);
    const k = frac(t / 3 - i * 0.1);
    const arrived = k > 0.75;
    p.round(35, y, 9, 6, arrived ? -0.9 : 0.7, arrived ? -0.3 : 0.1);
    if (!arrived) p.set(14 + 20 * (k / 0.75), 24 + (y + 2 - 24) * (k / 0.75), -1);
  });
};

/** A free slot is picked on the calendar and confirmed. */
const calendar: Painter = (p, t) => {
  p.round(5, 7, 38, 35, 0.9);
  p.rect(6, 8, 36, 5, 0.35, 0.35);
  p.line(13, 4, 13, 9, 0.8);
  p.line(34, 4, 34, 9, 0.8);
  const pick = Math.floor(t / 1.8) % 20;
  for (let d = 0; d < 28; d++) {
    const x = 8 + (d % 7) * 5;
    const y = 15 + Math.floor(d / 7) * 6;
    const busy = (d * 5) % 7 === 0;
    const chosen = d === 7 + pick % 14;
    if (chosen) {
      p.rect(x, y, 4, 4, -1, -0.8);
    } else {
      p.rect(x, y, 4, 4, busy ? 0.55 : 0.2, busy ? 0.4 : 0);
    }
  }
};

/** A clock: reminders go out on time. */
const clock: Painter = (p, t) => {
  p.circle(C, C, 18, 0.9);
  p.circle(C, C, 19, 0.25);
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2;
    p.set(C + Math.cos(a) * 15, C + Math.sin(a) * 15, h % 3 === 0 ? 0.9 : 0.4);
  }
  const m = (t / 6) * Math.PI * 2 - Math.PI / 2;
  const h = (t / 36) * Math.PI * 2 - Math.PI / 2;
  p.line(C, C, C + Math.cos(m) * 13, C + Math.sin(m) * 13, 0.85);
  p.line(C, C, C + Math.cos(h) * 8, C + Math.sin(h) * 8, -0.95);
  p.rect(C - 1, C - 1, 3, 3, -1, -1);
  const ring = pulse(t, 6);
  if (ring > 0.85) p.bitmap(38, 4, ["#.#", ".#.", "#.#"], -1);
};

/** A shopping cart fills up; the order is confirmed. */
const cart: Painter = (p, t) => {
  p.line(4, 12, 10, 12, 0.85);
  p.line(10, 12, 14, 32, 0.85);
  p.line(13, 18, 42, 18, 0.85);
  p.line(42, 18, 39, 32, 0.85);
  p.line(14, 32, 39, 32, 0.85);
  p.rect(16, 36, 4, 4, 0.9, 0.9);
  p.rect(34, 36, 4, 4, 0.9, 0.9);
  const cycle = frac(t / 6) * 6;
  // Items-in-cart badge on the handle.
  p.rect(2, 8, 4, 4, -(0.6 + 0.4 * pulse(t, 1.5)), -0.5);
  for (let i = 0; i < 4; i++) {
    const start = i * 1.1;
    if (cycle < start) continue;
    const fall = clamp01((cycle - start) / 0.7);
    const x = 16 + i * 6;
    const y = 2 + (22 - 2) * fall;
    p.rect(x, y, 5, 5, i === 3 ? -1 : 0.8, i === 3 ? -0.5 : 0.25);
  }
  if (cycle > 5) p.bitmap(38, 4, ["....#", "...#.", "#.#..", ".#..."], -1);
};

/** Paid: a card and a payment link, then a green tick. */
const payment: Painter = (p, t) => {
  p.round(6, 12, 30, 20, 0.9);
  p.rect(10, 16, 6, 4, -0.8, -0.5);
  p.line(10, 25, 30, 25, 0.5);
  p.line(10, 28, 22, 28, 0.35);
  const done = frac(t / 4) > 0.45;
  p.round(28, 26, 16, 16, done ? -0.95 : 0.6, done ? -0.25 : 0.1);
  if (done) p.bitmap(31, 30, ["........#", ".......#.", "#.....#..", ".#...#...", "..#.#....", "...#....."], -1);
  else for (let d = 0; d < 3; d++) p.set(32 + d * 3, 34, 0.3 + 0.7 * pulse(t, 0.9, d * 0.2));
};

/** Documents go in, answers come out: a scan line reads the top page. */
const docs: Painter = (p, t) => {
  p.round(4, 10, 20, 26, 0.3);
  p.round(7, 7, 20, 26, 0.55);
  p.round(10, 4, 20, 26, 0.95, 0.08);
  for (let y = 9; y < 27; y += 3) p.line(13, y, 26 - ((y * 7) % 5), y, 0.5);
  const scan = 6 + frac(t / 3) * 22;
  p.line(11, scan, 28, scan, -0.9);
  p.dotted(30, 17, 34, 26, 0.35);
  p.round(31, 28, 15, 9, -0.95, -0.2);
  p.line(34, 32, 42, 32, -0.6);
};

/** A click-to-WhatsApp ad: the button is tapped and a chat opens. */
const ad: Painter = (p, t) => {
  p.round(4, 4, 24, 40, 0.85);
  p.rect(7, 7, 18, 14, 0.35, 0.18);
  p.bitmap(12, 10, ["..#..", ".###.", "#####"], 0.7);
  p.line(7, 24, 23, 24, 0.55);
  p.line(7, 27, 19, 27, 0.35);
  const tap = frac(t / 4);
  p.round(7, 33, 18, 6, -0.95, tap < 0.3 ? -0.8 : -0.25);
  p.dotted(28, 36, 32, 30, 0.35);
  const open = tap > 0.35;
  p.round(32, 18, 13, 12, open ? -0.95 : 0.3, open ? -0.2 : 0);
  if (open) for (let d = 0; d < 3; d++) p.set(35 + d * 3, 24, -(0.4 + 0.6 * pulse(t, 0.8, d * 0.2)));
};

/** A QR code that opens the chat; a scan line passes over it. */
const qr: Painter = (p, t) => {
  const finder = (x: number, y: number) => {
    p.rect(x, y, 9, 9, 0.95);
    p.rect(x + 3, y + 3, 3, 3, 0.95, 0.95);
  };
  finder(7, 7);
  finder(32, 7);
  finder(7, 32);
  for (let y = 7; y < 41; y++) {
    for (let x = 7; x < 41; x++) {
      const inFinder = (x < 17 && y < 17) || (x > 30 && y < 17) || (x < 17 && y > 30);
      if (inFinder) continue;
      if (((x * 7 + y * 13 + x * y) % 5) === 0) p.set(x, y, 0.75);
    }
  }
  const scan = 5 + frac(t / 2.5) * 38;
  p.line(5, scan, 43, scan, -0.9);
};

/** A month of posts: tiles fill in and get scheduled. */
const posts: Painter = (p, t) => {
  const cycle = 3 + frac(t / 7) * 6;
  for (let i = 0; i < 9; i++) {
    const x = 5 + (i % 3) * 13;
    const y = 5 + Math.floor(i / 3) * 13;
    const on = cycle > i;
    p.round(x, y, 12, 12, on ? 0.85 : 0.25, on ? 0.1 : 0);
    if (on) {
      p.bitmap(x + 3, y + 4, ["..#..", ".###.", "#####"], 0.6);
      p.set(x + 9, y + 2, i === Math.floor(cycle) ? -1 : -0.55);
    }
  }
};

/** A pipeline: a deal card moves to the next stage. */
const kanban: Painter = (p, t) => {
  for (let c = 0; c < 3; c++) {
    const x = 4 + c * 14;
    p.line(x, 4, x + 11, 4, 0.7);
    for (let k = 0; k < 3; k++) p.round(x, 8 + k * 7, 12, 5, 0.35, 0.1);
  }
  const k = frac(t / 5);
  const stage = k < 0.5 ? 0 : 1;
  const leg = clamp01((k - stage * 0.5) * 2 * 1.4);
  const x = 4 + stage * 14 + 14 * leg;
  p.round(x, 31, 12, 6, -0.95, -0.3);
};

/** A funnel: many leads go in, qualified ones come out green. */
const funnel: Painter = (p, t) => {
  for (let y = 0; y < 22; y++) {
    const half = 20 - y * 0.75;
    p.set(C - half, 8 + y, 0.85);
    p.set(C + half, 8 + y, 0.85);
  }
  p.line(C - 20, 8, C + 20, 8, 0.85);
  p.line(C - 3, 30, C - 3, 38, 0.85);
  p.line(C + 3, 30, C + 3, 38, 0.85);
  for (let i = 0; i < 8; i++) {
    const k = frac(t / 3 + i / 8);
    const x0 = C - 16 + i * 4.5;
    const y = 2 + k * 40;
    const x = y < 30 ? x0 + (C - x0) * clamp01((y - 8) / 22) : C;
    p.set(x, y, y > 31 ? -1 : 0.7);
  }
};

export const SCENES = {
  hub, phone, flow, branch, bars, broadcast, calendar, clock, cart, payment, docs, ad, qr, posts, kanban, funnel,
} satisfies Record<string, Painter>;

export type SceneName = keyof typeof SCENES;
