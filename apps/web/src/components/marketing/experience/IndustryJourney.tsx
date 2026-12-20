import styles from "./stories.module.css";
import { MessageCircle, ListChecks, Users } from "lucide-react";
import Link from "next/link";
const JOURNEYS: Record<string, [string,string,string]> = {
 "online-stores":["A shopper asks about an order","Match the store and customer context","Reply with a relevant update or team handoff"],
 clinics:["A patient requests a visit","Capture their preferred service and time","Let the clinic confirm and send a useful reminder"],
 "salons-and-spas":["A customer asks for an appointment","Check the service and preferred stylist","Confirm the booking through the salon's process"],
 education:["A prospective student sends an enquiry","Collect the course and admission questions","Assign a counsellor with the enquiry context"],
 restaurants:["A guest asks about a table or order","Separate reservation, menu and order enquiries","Let the right teammate confirm the next step"],
 travel:["A traveller shares their plans","Capture destination, dates and preferences","Route a useful itinerary enquiry to the team"],
 "real-estate":["A buyer asks about a property","Collect location, budget and visit preferences","Pass the qualified enquiry to an available adviser"],
 finance:["A customer asks for product information","Provide approved information and collect the enquiry","Route sensitive or account-specific questions to a person"],
 events:["A guest asks about an upcoming event","Collect registration needs and the right event","Share the confirmed details and relevant reminders"],
 services:["A customer describes the work they need","Collect enough context for an accurate response","Assign the right team to confirm scope and availability"],
};
export function IndustryJourney({slug,name}:{slug:string;name:string}){const steps=JOURNEYS[slug]??JOURNEYS.services;return <section className="border-b border-slate-200 bg-[#f3f7ee] px-6 py-16" aria-label={`${name} customer journey`}><div className="mx-auto max-w-7xl"><p className="text-xs font-semibold uppercase text-green-800">A DAY IN YOUR BUSINESS</p><div className="mt-4 flex flex-wrap items-end justify-between gap-5"><h2 className="max-w-xl text-3xl font-semibold leading-tight text-slate-950">From the first enquiry<br/>to a useful next step.</h2><Link href="/blog" className="inline-flex min-h-11 items-center text-sm font-semibold text-green-800">Read practical guides →</Link></div><ol className={`${styles.journey} mt-9 grid gap-5 md:grid-cols-3`}>{steps.map((step,i)=><li key={step} className="relative min-h-40 rounded-2xl border border-[#d5dfcc] bg-white p-6 shadow-sm"><span className="flex items-center justify-between text-xs font-semibold text-green-800">{[<MessageCircle key="ask"/>, <ListChecks key="review"/>, <Users key="team"/>][i]}0{i+1}</span><h3 className="mt-5 text-lg font-semibold leading-7 text-slate-900">{step}</h3></li>)}</ol><p className="mt-5 text-xs leading-6 text-slate-500">Illustrative workflow. Availability, connected systems and provider permissions determine the actions enabled in your workspace.</p></div></section>}
