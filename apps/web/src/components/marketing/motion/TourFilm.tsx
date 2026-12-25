"use client";

// The full product film with chapters beside it. Choosing a chapter jumps the
// film there; the list follows along while it plays.
import Link from "next/link";
import { ArrowRight, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./story.module.css";
import { TOUR_CHAPTERS } from "./tourChapters";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function TourFilm() {
  const film = useRef<HTMLVideoElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [now, setNow] = useState(0);
  // Keep the current chapter visible inside its own list, without moving the page.
  useEffect(() => {
    const box = list.current, item = box?.children[now] as HTMLElement | undefined;
    if (box && item && box.scrollHeight > box.clientHeight) box.scrollTo({ top: item.offsetTop - box.clientHeight / 2 });
  }, [now]);
  const [muted, setMuted] = useState(false);
  const jump = (index: number) => {
    setNow(index);
    if (!film.current) return;
    film.current.currentTime = TOUR_CHAPTERS[index].at + 0.05;
    film.current.scrollIntoView({ block: "nearest" }); // On a phone the list sits below the film.
    void film.current.play().catch(() => undefined);
  };
  const chapter = TOUR_CHAPTERS[now];
  return <div className={styles.tour}>
    <div>
      <video ref={film} controls playsInline preload="metadata" poster="/demos/nexadly-full-tour-poster.jpg" aria-label="Full Nexadly product tour" onVolumeChange={(event) => setMuted(event.currentTarget.muted || event.currentTarget.volume === 0)} onTimeUpdate={(event) => {
        const time = event.currentTarget.currentTime;
        setNow(TOUR_CHAPTERS.reduce((found, item, index) => time >= item.at ? index : found, 0));
      }}>
        <source src="/demos/nexadly-full-tour.mp4" type="video/mp4" />
        <track kind="captions" src="/demos/nexadly-full-tour.vtt" srcLang="en" label="English" />
      </video>
      <button type="button" className={styles.sound} aria-pressed={!muted} onClick={() => { const video = film.current; if (!video) return; video.muted = !muted; if (muted && video.volume === 0) video.volume = 0.7; }}>{muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}{muted ? "Sound is off" : "Sound is on"}</button>
      <p className={styles.tourNow}><b>{chapter.name}</b>{chapter.text} <Link href={chapter.href}>Read more<ArrowRight size={15} aria-hidden="true" /></Link></p>
    </div>
    <ol ref={list} aria-label="Film chapters">{TOUR_CHAPTERS.map(({ at, name }, index) => <li key={name}><button type="button" aria-current={index === now ? "true" : undefined} onClick={() => jump(index)}><span>{clock(at)}</span>{name}</button></li>)}</ol>
  </div>;
}
