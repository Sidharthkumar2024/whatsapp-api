// One feature section of the landing page (v2): an animated illustration on
// one side; heading, text, four points and "works with" chips on the other.

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { DotMatrix, type DotScene } from "./DotMatrix";
import { Reveal } from "./Reveal";
import styles from "./landing.module.css";

export interface Story {
  id: string;
  eyebrow: string;
  title: string;
  highlight: string;
  text: string;
  scene?: DotScene;
  caption?: string;
  points: ReadonlyArray<{ title: string; text: string; Icon: LucideIcon }>;
  chipsLabel?: string;
  chips?: readonly string[];
}

export function FeatureStory({ story, flip = false, tint = false, graphic }: { story: Story; flip?: boolean; tint?: boolean; graphic?: ReactNode }) {
  const { id, eyebrow, title, highlight, text, scene, caption, points, chipsLabel, chips } = story;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`scroll-mt-24 px-4 py-16 sm:px-6 lg:px-8 lg:py-24 ${tint ? "bg-[#f4f6f1]" : "bg-white"}`}>
      <div className={`mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-2 lg:gap-16 ${flip ? "lg:[&>*:first-child]:order-2" : ""}`}>
        <Reveal>
          {graphic ?? (
            <figure className={`${styles.screen} overflow-hidden rounded-[28px] p-5 sm:p-7`}>
              <div className="aspect-[4/3] w-full">
                {scene && <DotMatrix scene={scene} />}
              </div>
              {caption && <figcaption className="mt-3 text-center text-xs font-semibold tracking-wide text-[#a9d38b]/80">{caption}</figcaption>}
            </figure>
          )}
        </Reveal>
        <div>
          <Reveal>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#34571b]">{eyebrow}</p>
            <h2 id={`${id}-title`} className="nx-display mt-3 text-[clamp(1.9rem,3.4vw,3rem)] leading-[1.08] text-[#17171f]">
              {title} <span className={styles.highlight}>{highlight}</span>
            </h2>
            <p className="mt-4 max-w-xl text-base leading-7 text-[#565663]">{text}</p>
          </Reveal>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {points.map(({ title: pointTitle, text: pointText, Icon }, i) => (
              <li key={pointTitle}>
                <Reveal delay={i * 80} className="h-full">
                  <div className="h-full rounded-2xl border border-[#e4e4eb] bg-white p-4 transition hover:-translate-y-0.5 hover:border-[#b9d39e] hover:shadow-[0_14px_30px_rgba(23,23,31,.07)]">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#eef3e6] text-[#34571b]">
                      <Icon aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <h3 className="mt-3 text-sm font-bold text-[#17171f]">{pointTitle}</h3>
                    <p className="mt-1 text-sm leading-6 text-[#565663]">{pointText}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
          {chips && chips.length > 0 && (
            <div className="mt-6 flex flex-wrap items-center gap-2">
              {chipsLabel && <span className="me-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[#6c6c78]">{chipsLabel}</span>}
              {chips.map((chip) => (
                <span key={chip} className="rounded-full border border-[#e4e4eb] bg-white px-3 py-1 text-xs font-semibold text-[#3f3f49]">{chip}</span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
