// Share of sent messages that reached a step (delivered, read, failed), for
// campaign lists and number cards. Null when nothing was sent yet, so screens
// show no rate instead of a misleading 0%.

export function shareOfSent(count: number, sent: number): string | null {
  if (!Number.isFinite(count) || !Number.isFinite(sent) || sent <= 0) return null;
  const pct = Math.min(100, Math.max(0, (count / sent) * 100));
  if (pct > 0 && pct < 1) return "<1%";
  return `${pct >= 99.5 && pct < 100 ? 99 : Math.round(pct)}%`;
}
