"use client";

import { useState, type KeyboardEvent } from "react";
import styles from "./MessageTrendChart.module.css";

type TrendDay = {
  day: string;
  sent: number;
  delivered: number;
  read: number;
  failed?: number;
};

const SERIES = [
  { key: "sent", label: "Sent", color: styles.sent },
  { key: "delivered", label: "Delivered", color: styles.delivered, dash: "6 3" },
  { key: "read", label: "Read", color: styles.read, dash: "1 4" },
  { key: "failed", label: "Failed", color: styles.failed, dash: "4 3" },
] as const;

const shortDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const count = new Intl.NumberFormat("en-IN");
const compactCount = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

function tickStep(max: number) {
  const magnitude = 10 ** Math.floor(Math.log10(max / 4));
  return Math.max(1, ([1, 2, 2.5, 5, 10].find((step) => step * magnitude >= max / 4) ?? 10) * magnitude);
}

export function MessageTrendChart({ days, includeFailed = true }: { days: TrendDay[]; includeFailed?: boolean }) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const series = includeFailed ? SERIES : SERIES.slice(0, 3);
  const max = days.reduce((highest, day) => Math.max(highest, ...series.map(({ key }) => day[key] ?? 0)), 0);
  if (!max) return <p className="py-10 text-center text-sm text-[var(--nx-muted)]">No outgoing message activity during these dates.</p>;

  const step = tickStep(max);
  const tickCount = Math.ceil(max / step);
  const axisMax = tickCount * step;
  const ticks = Array.from({ length: tickCount + 1 }, (_, index) => index * step);
  const activeIndex = days.findIndex(({ day }) => day === (hoveredDay ?? selectedDay));
  const inspected = days[activeIndex];
  const lastIndex = days.length - 1;
  const xAt = (index: number) => lastIndex === 0 ? 50 : (index / lastIndex) * 100;
  const yAt = (value: number) => 100 - (value / axisMax) * 100;
  const dateIndices = [...new Set(Array.from({ length: 5 }, (_, index) => Math.round((index / 4) * lastIndex)))];

  function inspectByKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    let nextIndex: number;
    switch (event.key) {
      case "ArrowLeft": nextIndex = Math.max(0, activeIndex < 0 ? lastIndex : activeIndex - 1); break;
      case "ArrowRight": nextIndex = Math.min(lastIndex, activeIndex + 1); break;
      case "Home": nextIndex = 0; break;
      case "End": nextIndex = lastIndex; break;
      case "Escape": setSelectedDay(null); setHoveredDay(null); return;
      default: return;
    }
    event.preventDefault();
    setHoveredDay(null);
    setSelectedDay(days[nextIndex].day);
  }

  return (
    <div className={styles.chart}>
      <div role="status" className={styles.readout}>
        {inspected && <time dateTime={inspected.day} className={styles.date}>{fullDate.format(new Date(inspected.day))}</time>}
        <ul className={styles.series}>
          {series.map(({ key, label, color, ...line }) => (
            <li key={key} className={styles.seriesItem}>
              <svg viewBox="0 0 18 4" width="18" height="4" aria-hidden="true" className={color}>
                <line x1="1" y1="2" x2="17" y2="2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray={"dash" in line ? line.dash : undefined} />
              </svg>
              <span>{label}{inspected && <> <strong className={styles.count}>{count.format(inspected[key] ?? 0)}</strong></>}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.plot} role="group" aria-label="Inspect daily message counts" tabIndex={0} onKeyDown={inspectByKeyboard} onPointerLeave={() => setHoveredDay(null)}>
        <div aria-hidden="true" className={styles.scale}>
          {ticks.map((tick) => <span key={tick} style={{ top: `${yAt(tick)}%` }}>{compactCount.format(tick)}</span>)}
        </div>
        <div aria-hidden="true" className={styles.grid}>
          {ticks.map((tick) => <span key={tick} style={{ top: `${yAt(tick)}%` }} />)}
        </div>
        <svg aria-hidden="true" className={styles.lines} viewBox="0 0 100 100" preserveAspectRatio="none">
          {series.map(({ key, color, ...line }) => days.length > 1 && (
            <polyline key={key} points={days.map((day, index) => `${xAt(index)},${yAt(day[key] ?? 0)}`).join(" ")}
              className={color} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
              strokeDasharray={"dash" in line ? line.dash : undefined} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        {(inspected || days.length === 1) && (
          <div className={styles.selection} aria-hidden="true" style={{ left: `${xAt(inspected ? activeIndex : 0)}%` }}>
            {series.map(({ key, color }) => <span className={color} key={key} style={{ top: `${yAt((inspected ?? days[0])[key] ?? 0)}%` }} />)}
          </div>
        )}
        {days.map(({ day }, index) => {
          const halfStep = lastIndex ? 50 / lastIndex : 50;
          const left = Math.max(0, xAt(index) - halfStep);
          const right = Math.min(100, xAt(index) + halfStep);
          return <div key={day} aria-hidden="true" data-chart-day={day} className={styles.hitTarget}
            style={{ left: `${left}%`, width: `${right - left}%` }}
            onPointerEnter={(event) => { if (event.pointerType !== "touch") setHoveredDay(day); }}
            onClick={() => setSelectedDay(day)} />;
        })}
      </div>
      <div className={styles.dates} aria-hidden="true">
        {dateIndices.map((index, position) => (
          <time key={days[index].day} dateTime={days[index].day}
            className={position === 0 ? styles.firstDate : position === dateIndices.length - 1 ? styles.lastDate : styles.middleDate}
            style={{ left: `${xAt(index)}%` }}>{shortDate.format(new Date(days[index].day))}</time>
        ))}
      </div>
    </div>
  );
}
