"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Play, X } from "lucide-react";
import styles from "./experience.module.css";
export function ProductFilmButton({label="Watch the product tour",className="",slug,title,at}:{label?:string;className?:string;slug?:string;title?:string;at?:number}) {
 const titleId=useId();
 const path=slug?`/demos/tours/${slug}`:"/demos/nexadly-full-tour";
 const [open,setOpen]=useState(false);const dialog=useRef<HTMLDialogElement>(null);const trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(!open)return;const el=dialog.current;if(!el)return;el.showModal();const previous=document.body.style.overflow;document.body.style.overflow="hidden";return()=>{el.close();document.body.style.overflow=previous;trigger.current?.focus();};},[open]);
 return <><button ref={trigger} type="button" className={`${styles.filmButton} ${className}`} aria-label={title?label+" · "+title:label} onClick={()=>setOpen(true)}><Play size={18} aria-hidden="true"/>{label}</button>{open&&<dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onCancel={e=>{e.preventDefault();setOpen(false);}} onClick={e=>{if(e.target===e.currentTarget)setOpen(false);}}><div className={styles.dialogTop}><h2 id={titleId}>{title??"Nexadly · product tour"}</h2><button type="button" onClick={()=>setOpen(false)} aria-label="Close product film"><X size={22}/></button></div><video controls playsInline autoPlay preload="metadata" poster={slug?path+".jpg":path+"-poster.jpg"} aria-label={title??"Nexadly product tour in a sample workspace"}><source src={path+".mp4"+(at?`#t=${at}`:"")} type="video/mp4"/>{!slug&&<track kind="captions" src={path+".vtt"} srcLang="en" label="English"/>}</video><p>Illustrative workspace · no live customer actions. <a href="/product-tour">Explore the interactive tour →</a></p></dialog>}</>;
}
