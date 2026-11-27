"use client";

// Animated pixel art (landing v3). One canvas shows a list of scenes; every
// pixel eases toward the next frame, so motion leaves a soft trail and one
// scene morphs into the next. Scenes change every few seconds, hovering pauses,
// clicking (or Enter) shows the next one. Draws only while on screen; visitors
// who prefer reduced motion get still pictures they can still click through.

import { useEffect, useRef, useState } from "react";
import { easeToward, GRID, Pixels } from "./pixel/engine";
import { SCENES, type SceneName } from "./pixel/scenes";

const ACCENT = "#4ade80";

export function PixelArt({ scenes, interval = 6000, className = "", captionClassName = "text-white/45" }: {
  scenes: ReadonlyArray<{ scene: SceneName; caption: string }>;
  interval?: number;
  className?: string;
  captionClassName?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const hoverRef = useRef(false);
  const focusedRef = useRef(false);
  useEffect(() => { indexRef.current = index; }, [index]);

  // Next scene on a timer, unless hovered or motion is reduced.
  useEffect(() => {
    if (scenes.length < 2) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => {
      if (!hoverRef.current && !focusedRef.current && !document.hidden) setIndex((i) => (i + 1) % scenes.length);
    }, interval);
    return () => window.clearInterval(id);
  }, [scenes.length, interval]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const target = new Pixels(GRID);
    const shown = new Float32Array(GRID * GRID);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const started = performance.now();
    let raf = 0;
    let visible = true;
    let last = started;

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const { width } = canvas.getBoundingClientRect();
      canvas.width = canvas.height = Math.max(1, Math.round(width * dpr));
    };
    const paint = (t: number) => {
      target.clear();
      const scene = scenes[indexRef.current] ?? scenes[0];
      if (scene) SCENES[scene.scene](target, t);
    };
    const draw = () => {
      const cell = canvas.width / GRID;
      const size = Math.max(1, cell * 0.72);
      const gap = (cell - size) / 2;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < shown.length; i++) {
        const v = shown[i];
        const a = Math.abs(v);
        if (a < 0.02) continue;
        ctx.globalAlpha = Math.min(1, a);
        ctx.fillStyle = v < 0 ? ACCENT : "#ffffff";
        ctx.fillRect((i % GRID) * cell + gap, Math.floor(i / GRID) * cell + gap, size, size);
      }
      ctx.globalAlpha = 1;
    };
    const still = () => {
      paint(2.6);
      shown.set(target.values);
      draw();
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible) { last = now; return; }
      const dt = Math.min(100, now - last);
      if (dt < 16) return;
      last = now;
      paint((now - started) / 1000);
      easeToward(shown, target.values, dt);
      draw();
    };

    resize();
    const ro = new ResizeObserver(() => { resize(); if (reduce) still(); else draw(); });
    ro.observe(canvas);
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }, { rootMargin: "120px" });
    io.observe(canvas);
    if (reduce) still();
    else raf = requestAnimationFrame(loop);
    // Reduced motion: redraw the still picture when the scene changes.
    const onScene = () => { if (reduce) still(); };
    canvas.addEventListener("nx-scene", onScene);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      canvas.removeEventListener("nx-scene", onScene);
    };
  }, [scenes]);

  useEffect(() => {
    canvasRef.current?.dispatchEvent(new Event("nx-scene"));
  }, [index]);

  const current = scenes[index] ?? scenes[0];
  const next = () => setIndex((i) => (i + 1) % Math.max(1, scenes.length));

  return (
    <figure className={`mx-auto w-full ${className}`}>
      <button
        type="button"
        onClick={next}
        onMouseEnter={() => { hoverRef.current = true; }}
        onMouseLeave={() => { hoverRef.current = false; }}
        onFocus={() => { focusedRef.current = true; }}
        onBlur={() => { focusedRef.current = false; }}
        aria-label={scenes.length > 1 ? `Picture: ${current?.caption}. Show the next one` : current?.caption}
        className="block w-full cursor-pointer rounded-xl transition-transform duration-300 hover:scale-[1.02] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#4ade80] active:scale-[0.99]"
      >
        <canvas ref={canvasRef} aria-hidden="true" className="block aspect-square w-full" />
      </button>
      <figcaption className={`mt-5 text-center text-xs font-semibold tracking-wide ${captionClassName}`}>
        {current?.caption}
        {scenes.length > 1 && (
          <span aria-hidden="true" className="ms-2 inline-flex gap-1 align-middle">
            {scenes.map((s, i) => <span key={s.scene} className={`inline-block h-1 w-1 rounded-full ${i === index ? "bg-[#4ade80]" : "bg-white/25"}`} />)}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
