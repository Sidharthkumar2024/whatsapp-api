import { useEffect, useRef, useState } from "react";

/**
 * Steps through a set of samples while they are on screen. It never starts for
 * visitors who prefer less motion, and stops for good once someone pauses it
 * or picks a sample themselves.
 */
export function useTurns(count: number, turn: number) {
  const box = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [visible, setVisible] = useState(false);
  const [wanted, setWanted] = useState(true);
  const [canPlay, setCanPlay] = useState(false);

  useEffect(() => {
    if (!box.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => { setCanPlay(true); setVisible(entry.isIntersecting); }, { threshold: 0.35 });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const playing = canPlay && visible && wanted;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setActive((active + 1) % count), turn);
    return () => window.clearTimeout(timer);
  }, [playing, active, count, turn]);

  return {
    box, active, playing, canPlay, wanted,
    choose: (index: number) => { setWanted(false); setActive(index); },
    toggle: () => setWanted((value) => !value),
  };
}
