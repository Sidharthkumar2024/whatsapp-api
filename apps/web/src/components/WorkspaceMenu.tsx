"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, SlidersHorizontal, X } from "lucide-react";
import type { AppNavItem } from "./AppShell";

type Group = { label?: string; items: AppNavItem[] };
type Preferences = { hidden: string[]; groups: string[]; order: string[]; frequent: boolean };
const defaults: Preferences = { hidden: [], groups: [], order: [], frequent: false };
const strings = (input: unknown) => Array.isArray(input) ? Array.from(new Set(input.filter((s): s is string => typeof s === "string"))).slice(0, 300) : [];
const name = (g: Group) => g.label || "Workspace";
function sorted<T>(items: T[], order: string[], key: (item:T)=>string) {
  const rank = (item:T) => { const i = order.indexOf(key(item)); return i < 0 ? Infinity : i; };
  return [...items].sort((a,b) => rank(a) - rank(b));
}
function arrange(groups: Group[], prefs: Preferences) {
  return sorted(groups, prefs.groups, name).map(g => ({ ...g, items: sorted(g.items,prefs.order,i=>i.href) }));
}
function swap(list:string[], i:number, offset:number) {
  const next = [...list];
  [next[i], next[i+offset]] = [list[i+offset],list[i]];
  return next;
}

export function useWorkspaceMenu(identity:string, groups:Group[], active:string|null, enabled:boolean) {
  const key = "nx-menu-v1:"+identity;
  const [state,setState] = useState<{key:string; prefs:Preferences; first:boolean; counts:Map<string,number>}>();
  const [editing,setEditing] = useState(false);
  const [temporary,setTemporary] = useState(false);
  const lastVisit = useRef("");
  useEffect(()=>{
    if(!enabled) return;
    setEditing(false);
    const read = () => {
      try {
        const raw = JSON.parse(localStorage.getItem(key) || "null");
        const prefs = {groups:strings(raw?.groups),order:strings(raw?.order),hidden:strings(raw?.hidden), frequent:raw?.frequent===true};
        const counts = new Map(Object.entries(JSON.parse(localStorage.getItem(key+":visits") || "{}")).filter((e):e is [string,number] => Number.isSafeInteger(e[1])));
        setState({key,prefs,first:!raw,counts});
      } catch { setState({key,prefs:defaults,first:true,counts:new Map()}); }
    };
    const sync = (e:StorageEvent) => { if(e.key===key || e.key===null) read(); };
    read(); window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[key,enabled]);
  const current=enabled && state?.key===key ? state : undefined;
  const prefs=current?.prefs ?? defaults;
  useEffect(()=>{
    if(!current || !active || !prefs.frequent || lastVisit.current===key+active) return;
    lastVisit.current=key+active;
    const counts=new Map(current.counts);
    counts.set(active,(counts.get(active)??0)+1);
    try{localStorage.setItem(key+":visits",JSON.stringify(Object.fromEntries(counts)));}catch{setTemporary(true);}
    setState({...current,counts});
  },[key,active,current,prefs.frequent]);
  const sections=useMemo(()=>{
    if(!current) return groups;
    const result=arrange(groups,prefs).map(g=>({...g,items:g.items.filter(i=>!prefs.hidden.includes(i.href))})).filter(g=>g.items.length);
    if(prefs.frequent){
      const visits=(i:AppNavItem)=>current.counts.get(i.href)??0;
      const items=Array.from(new Map(result.flatMap(g=>g.items).map(i=>[i.href,i])).values()).filter(i=>visits(i)>0).sort((a,b)=>visits(b)-visits(a)).slice(0,4);
      if(items.length) result.unshift({label:"Frequently used",items});
    }
    return result;
  },[groups,current,prefs]);
  function save(next:Preferences){
    if(!current)return;
    try{
      localStorage.setItem(key,JSON.stringify(next));
      if(!next.frequent)localStorage.removeItem(key+":visits");
      setTemporary(false);
    }catch{setTemporary(true);}
    setState({...current,first:false,prefs:next,counts:next.frequent?current.counts:new Map()});
    setEditing(false);
  }
  const open=()=>setEditing(true);
  const launcher=enabled && <button type="button" onClick={open} className="my-1 flex min-h-11 w-full items-center gap-2 rounded-xl bg-emerald-100 px-3 text-sm font-semibold text-emerald-950 hover:brightness-95"><SlidersHorizontal size={16}/>Customise menu</button>;
  const welcome=current?.first && <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
    <div className="flex-1"><b>Make this workspace yours</b><p>Choose your pages and put everyday tools first.</p></div>
    <button type="button" onClick={open} className="inline-flex min-h-10 items-center rounded-xl bg-emerald-900 px-4 text-sm font-semibold text-white">Choose my menu</button>
    <button type="button" onClick={()=>save(defaults)} className="p-2 underline">Keep default</button>
  </div>;
  const editor=current && editing && <MenuEditor groups={groups} initial={prefs} save={save} close={()=>setEditing(false)}/>;
  return {sections,launcher,welcome,editor,temporary};
}

function Arrows({label,index,size,move}:{label:string;index:number;size:number;move:(offset:number)=>void}){
  return <div className="flex shrink-0">{[-1,1].map(d=><button key={d} type="button" disabled={index+d<0||index+d>=size} aria-label={["Move",label,d<0?"up":"down"].join(" ")} onClick={()=>move(d)} className="grid size-10 place-items-center rounded-lg hover:bg-emerald-100 disabled:opacity-20">{d<0?<ArrowUp size={16}/>:<ArrowDown size={16}/>}</button>)}</div>;
}
function MenuEditor({groups,initial,save,close}:{groups:Group[];initial:Preferences;save:(p:Preferences)=>void;close:()=>void}){
  const [draft,set]=useState(initial);
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=dialog.current!;el.showModal();return ()=>el.close();},[]);
  const rows=arrange(groups,draft);
  const presets = [
    ["Support", ["Conversations","Overview","AI & Automation"]],
    ["Sales", ["Audience & CRM","Conversations","Overview"]],
    ["Marketing", ["Marketing","Ads & growth","Audience & CRM"]],
  ] as const;
  return <dialog ref={dialog} aria-label="Customise menu" onCancel={close} className="m-auto w-[min(94vw,580px)] rounded-2xl bg-white text-slate-900 shadow-2xl backdrop:bg-black/45">
    <div className="flex max-h-[85dvh] flex-col text-sm">
      <header className="border-b p-4"><button type="button" onClick={close} className="float-right p-2" aria-label="Close menu settings"><X size={18}/></button>
        <h2 className="text-lg font-bold">Customise menu</h2>
        <p className="mt-1 text-slate-600">Saved in this browser. Hidden pages stay available in search. Pinned shortcuts are separate.</p>
        <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={draft.frequent} onChange={e=>set({...draft,frequent:e.target.checked})}/>Show frequently used pages first</label>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-2">
        <fieldset className="my-3"><legend className="mb-2 font-semibold">Start with a layout</legend>
          <div className="flex flex-wrap gap-2">{presets.map(([label,order])=><button key={label} type="button"
            className="aria-pressed:border-emerald-700 aria-pressed:bg-emerald-100 nx-workspace-button min-h-10 rounded-xl px-4"
            aria-pressed={draft.groups.length===order.length&&order.every((g,i)=>draft.groups[i]===g)}
            onClick={()=>set({...draft,groups:[...order]})}>{label}</button>)}</div>
          <p className="my-1 text-xs text-slate-600">Presets move sections to the top and preserve the pages you selected.</p>
        </fieldset>
        {rows.map((g,i)=><section key={name(g)} className="mb-3 overflow-hidden rounded-xl border border-slate-200">
          <div className="flex items-center justify-between bg-slate-100 px-3 font-bold">{name(g)}<Arrows index={i} size={rows.length} label={name(g)+" section"} move={d=>set({...draft,groups:swap(rows.map(name),i,d)})}/></div>
          {g.items.map(({label,href,icon:Icon},j)=><div key={href} className="flex items-center justify-between gap-1 border-t border-slate-100 px-3">
            <label className="flex min-h-11 flex-1 items-center gap-2"><input type="checkbox" checked={!draft.hidden.includes(href)} onChange={e=>set({...draft,hidden:e.target.checked?draft.hidden.filter(h=>h!==href):[...draft.hidden,href]})}/><Icon size={16}/>{label}</label>
            <Arrows label={label} index={j} size={g.items.length} move={d=>set({...draft,order:rows.flatMap(row=>row===g?swap(row.items.map(x=>x.href),j,d):row.items.map(x=>x.href))})}/>
          </div>)}
        </section>)}
      </div>
      <footer className="flex flex-wrap items-center gap-3 border-t p-4"><button type="button" className="mr-auto underline" onClick={()=>set(defaults)}>Reset to default</button><button type="button" onClick={close}>Cancel</button><button type="button" className="rounded-lg bg-emerald-800 px-4 py-3 font-semibold text-white" onClick={()=>save(draft)}>Save menu</button></footer>
    </div>
  </dialog>;
}
