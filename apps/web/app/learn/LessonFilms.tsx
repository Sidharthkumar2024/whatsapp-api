"use client";

import { Play } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LESSON_VIDEOS, type LessonVideo } from "./lessonVideos";

const GROUPS = [
  { id: "start", label: "Start here" },
  { id: "inbox", label: "Inbox and customers" },
  { id: "marketing", label: "Marketing and sales" },
  { id: "automation", label: "Chatbot and AI" },
  { id: "partners", label: "Partners and white label" },
] as const;

export const filmLength = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The film at the top of a guide. It starts only when someone presses play. */
export function LessonFilm({ film }: { film: LessonVideo }) {
  return <figure id="watch" className="mt-6 scroll-mt-28 overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-black">
    <video controls playsInline preload="none" poster={`/demos/learn/${film.id}.jpg`} aria-label={`Film: ${film.title}`} className="block aspect-video w-full">
      <source src={`/demos/learn/${film.id}.mp4`} type="video/mp4" />
      <track kind="captions" src={`/demos/learn/${film.id}.vtt`} srcLang="en" label="English" />
    </video>
    <figcaption className="border-t border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3 text-sm text-[var(--nx-muted)]">{filmLength(film.seconds)} · Real Nexadly screens with sample data</figcaption>
  </figure>;
}

/** All films on the Learn home page, one group at a time. */
export function LessonShelf() {
  const [group, setGroup] = useState<LessonVideo["group"]>("start");
  return <section id="films" aria-labelledby="films-heading" className="mt-8 scroll-mt-6 lg:scroll-mt-28">
    <h2 id="films-heading" className="text-xl font-semibold">Watch and learn</h2>
    <p className="mt-1 text-sm text-[var(--nx-muted)]">{LESSON_VIDEOS.length} short films. Each one shows a single task from start to end.</p>
    <div role="group" aria-label="Film topics" className="mt-4 flex flex-wrap gap-2">
      {GROUPS.map(({ id, label }) => <button key={id} type="button" aria-pressed={group === id} onClick={() => setGroup(id)} className={`nx-workspace-button min-h-10 px-4 ${group === id ? "nx-workspace-button-primary" : ""}`}>{label}</button>)}
    </div>
    <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {LESSON_VIDEOS.filter((film) => film.group === group).map((film) => <li key={film.id}>
        <Link href={`/learn/guide/${film.guideId}`} className="group block overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-live)]">
          <span className="relative block aspect-video overflow-hidden bg-[var(--nx-live-soft)]">
            <img src={`/demos/learn/${film.id}.jpg`} alt="" width={960} height={540} loading="lazy" className="size-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transform-none motion-reduce:transition-none" />
            <span className="absolute inset-0 grid place-items-center"><span className="grid size-12 place-items-center rounded-full bg-[#0f7a5a] text-white shadow-lg"><Play aria-hidden="true" className="ms-0.5 size-5 fill-current" /></span></span>
            <span className="absolute bottom-2 end-2 rounded-md bg-black/75 px-2 py-0.5 text-xs font-medium tabular-nums text-white">{filmLength(film.seconds)}</span>
          </span>
          <span className="block px-4 py-3 font-semibold text-[var(--nx-text)]">{film.title}</span>
        </Link>
      </li>)}
    </ul>
  </section>;
}
