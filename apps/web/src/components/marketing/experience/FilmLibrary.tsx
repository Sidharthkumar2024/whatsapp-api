"use client";
import { useState } from "react";
import { ProductFilmButton } from "./ProductFilmButton";
import styles from "./experience.module.css";

export function FilmLibrary({films}:{films:{slug:string;title:string;planned:boolean}[]}) {
  const [search,setSearch]=useState("");
  const matches=films.filter(f=>(f.title+" "+f.slug).toLowerCase().includes(search.trim().toLowerCase()));
  return <section id="films" className={styles.section}>
    <div className={styles.inner}>
      <div className={styles.sectionHead}><p className={styles.eyebrow}>THE VIDEO LIBRARY</p><h2>Pick a workflow to watch.</h2></div>
      <input type="search" aria-label="Find a video" placeholder="Search tours, e.g. chatbot" value={search} onChange={e=>setSearch(e.target.value)} className="my-6 w-full max-w-lg rounded-xl border border-emerald-800/30 bg-white p-4 text-slate-900"/>
      <p role="status">{matches.length} {matches.length===1?"video":"videos"} · 16 seconds each</p>
      <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {matches.map(f=><article key={f.slug} className="flex min-w-0 flex-col items-start gap-3 rounded-2xl border border-emerald-100 bg-white p-4 text-emerald-950">
          <img src={`/demos/tours/${f.slug}.jpg`} loading="lazy" width={576} height={324} alt="" className="w-full rounded-xl"/>
          <h3 className="mb-auto text-lg font-bold"><a href={`/features/${f.slug}`}>{f.title} ↗</a></h3>
          <ProductFilmButton slug={f.slug} title={f.title} label={f.planned?"Watch concept":"Watch the tour"}/>
        </article>)}
      </div>
    </div>
  </section>;
}
