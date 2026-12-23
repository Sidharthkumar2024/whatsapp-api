import { useEffect, useRef, useState } from "react";

/**
 * Steps through a set of samples while they are on screen. It never starts for
 * visitors who prefer less motion, and stops for good once someone
 * picks a sample or reaches it with the keyboard.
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
    const node = box.current;
    const stop = (event: FocusEvent) => { if ((event.target as Element).matches(":focus-visible")) setWanted(false); };
    observer.observe(node);
    node.addEventListener("focusin", stop);
    return () => { observer.disconnect(); node.removeEventListener("focusin", stop); };
  }, []);

  const playing = canPlay && visible && wanted;
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setActive((active + 1) % count), turn);
    return () => window.clearTimeout(timer);
  }, [playing, active, count, turn]);

  return {
    box, active, playing,
    choose: (index: number) => { setWanted(false); setActive(index); },
  };
}
