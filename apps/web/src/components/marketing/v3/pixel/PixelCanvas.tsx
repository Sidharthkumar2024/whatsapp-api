"use client";

import { useEffect, useRef } from "react";
import { easeToward, GRID, Pixels } from "./engine";
import type { Painter } from "./scenes";

/** Controlled, decorative canvas using the existing shared pixel-grid engine. */
export function PixelCanvas({ painter, running = true, accent = "#4ade80", gridSize = GRID, className, testId, scene, morph = false }: {
  painter: Painter; running?: boolean; accent?: string; gridSize?: number;
  className?: string; testId?: string; scene?: string; morph?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const painterRef = useRef(painter);
  const runningRef = useRef(running);
  const accentRef = useRef(accent);
  const control = useRef<{ sync: () => void; changed: () => void } | null>(null);
  const size = Math.max(8, Math.min(64, Math.floor(gridSize)));
  useEffect(() => {
    const changed = painterRef.current !== painter || accentRef.current !== accent;
    painterRef.current = painter; runningRef.current = running; accentRef.current = accent;
    control.current?.sync();
    if (changed) control.current?.changed();
  }, [painter, running, accent]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const target = new Pixels(size);
    const shown = new Float32Array(size * size);
    const tiles = new Float32Array(size * size * 3);
    const tileTargets = new Float32Array(tiles.length);
    let tileCount = 0;
    const retarget = (snap = false) => {
      let count = 0;
      for (let i = 0; i < target.values.length; i++) {
        if (Math.abs(target.values[i]) < .02) continue;
        const at = count++ * 3;
        tileTargets[at] = i % size; tileTargets[at + 1] = Math.floor(i / size); tileTargets[at + 2] = target.values[i];
        if (snap || count > tileCount) { tiles[at] = tileTargets[at]; tiles[at + 1] = tileTargets[at + 1]; tiles[at + 2] = snap ? tileTargets[at + 2] : 0; }
      }
      for (let i = count; i < tileCount; i++) {
        const at = i * 3; tileTargets[at] = tiles[at]; tileTargets[at + 1] = tiles[at + 1]; tileTargets[at + 2] = 0;
      }
      tileCount = snap ? count : Math.max(count, tileCount);
    };
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = true;
    let raf = 0;
    let last = 0;
    let elapsed = 0;
    const active = () => runningRef.current && visible && !document.hidden && !motion.matches;
    const paint = (time: number) => { target.clear(); painterRef.current(target, time); };
    const draw = () => {
      const cell = canvas.width / size;
      const side = cell * .82;
      const gap = (cell - side) / 2;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < (morph ? tileCount : shown.length); i++) {
        const value = morph ? tiles[i * 3 + 2] : shown[i];
        if (Math.abs(value) < .02) continue;
        ctx.globalAlpha = Math.min(1, Math.abs(value));
        ctx.fillStyle = value < 0 ? accentRef.current : "#f4f8ef";
        const x = morph ? tiles[i * 3] : i % size;
        const y = morph ? tiles[i * 3 + 1] : Math.floor(i / size);
        ctx.fillRect(x * cell + gap, y * cell + gap, side, side);
      }
      ctx.globalAlpha = 1;
    };
    const still = () => { paint(motion.matches ? 2.6 : elapsed); shown.set(target.values); if (morph) retarget(true); draw(); };
    const loop = (now: number) => {
      raf = 0;
      if (!active()) return;
      const dt = last ? Math.min(100, now - last) : 1000 / 60;
      last = now;
      elapsed += dt / 1000;
      paint(elapsed);
      if (morph) { retarget(); easeToward(tiles, tileTargets, dt, .16); }
      else easeToward(shown, target.values, dt);
      draw();
      raf = requestAnimationFrame(loop);
    };
    const sync = () => {
      canvas.dataset.motion = motion.matches ? "reduced" : active() ? "running" : "paused";
      if (active()) {
        if (!raf) { last = 0; raf = requestAnimationFrame(loop); }
      } else {
        cancelAnimationFrame(raf); raf = 0; last = 0;
        if (motion.matches) still();
      }
    };
    const changed = () => { if (!active()) still(); };
    control.current = { sync, changed };
    const resize = () => {
      const width = canvas.getBoundingClientRect().width;
      canvas.width = canvas.height = Math.max(1, Math.round(width * Math.min(2, window.devicePixelRatio || 1)));
      draw();
    };
    resize();
    still();
    sync();
    const ro = new ResizeObserver(resize);
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); });
    ro.observe(canvas); io.observe(canvas);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      control.current = null; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      motion.removeEventListener("change", sync); document.removeEventListener("visibilitychange", sync);
    };
  }, [size, morph]);

  return <canvas ref={canvasRef} data-testid={testId} data-scene={scene} aria-hidden="true" className={className} />;
}
