"use client";
import { useEffect, useRef, useState } from "react";
import { Check, ArrowRight, MessageCircle, Search, LayoutGrid, PhoneIncoming } from "lucide-react";
import styles from "./experience.module.css";
const scenarios:Record<string,{title:string;kind:string;rows:string[];result:string}>={
 inbox:{title:"Shared inbox",kind:"chat",rows:["Hello! Can you help with my order?","Assigned to the support team","Of course. Let me check your order details."],result:"Conversation ready for your team"},
 campaigns:{title:"Campaign review",kind:"campaign",rows:["Audience · recorded WhatsApp opt-in","Message · approved template","Schedule · review before sending"],result:"Draft ready · no messages sent"},
 workflows:{title:"Chatbot canvas",kind:"flow",rows:["Customer sends a question","Choose a reply button","Route to a teammate"],result:"Branch connected in the sample flow"},
 "ai-agents":{title:"Knowledge assistant",kind:"chat",rows:["What is your return policy?","Knowledge source · store policy","Here is the policy. I can connect you with support."],result:"Answer with a human handoff"},
 templates:{title:"Template composer",kind:"campaign",rows:["Utility · order update","Hello {{1}}, your order {{2}} has an update.","Preview variables and submit for Meta review"],result:"Sample draft · approval is separate"},
 forms:{title:"WhatsApp form",kind:"form",rows:["What can we help with?","Order enquiry","Preferred contact time"],result:"Answers can be mapped to your contact"},
 contacts:{title:"Customer directory",kind:"table",rows:["Sample customer · order enquiry","Sample customer · appointment","Sample customer · product question"],result:"Contacts with context and recorded consent"},
 commerce:{title:"Store order context",kind:"table",rows:["Shopify / WooCommerce · connection","Sample order · enquiry received","Review the customer and order match"],result:"The right order beside the conversation"},
 appointments:{title:"Appointment calendar",kind:"calendar",rows:["Choose a service","Review available times","Confirm through your booking process"],result:"Sample appointment · no booking created"},
 analytics:{title:"Campaign report",kind:"report",rows:["Sent · provider accepted","Delivered · receipt received","Read · when reported by Meta"],result:"Review outcomes, then choose your next step"},
 calling:{title:"WhatsApp Calling",kind:"call",rows:["Incoming customer call","Review the number and customer context","Answer when your account is eligible"],result:"Beta · eligibility and live audio testing required"},
 integrations:{title:"Integration workflow",kind:"flow",rows:["Store or application event","Signed webhook / tenant API key","Run the configured customer workflow"],result:"Connect only the systems your workspace uses"},
 "developer-api":{title:"Developer API",kind:"flow",rows:["Use a tenant-scoped API key","Send a stable event ID","Inspect the recorded workflow result"],result:"API keys stay on your server"},
 "website-chat":{title:"Website conversation",kind:"chat",rows:["Name and phone supplied by the visitor","Open a website conversation","Your team replies from the shared inbox"],result:"Support widget connected to your workspace"},
 "claude-mcp":{title:"Claude + MCP",kind:"flow",rows:["Proposed tool connection","Review scopes and allowed actions","Human approval before consequential changes"],result:"Coming soon · no MCP server is provisioned"},
 social:{title:"Social publishing",kind:"campaign",rows:["Choose your connected account","Prepare text and supported media","Review the queue and publishing result"],result:"A draft before a public post"},
 "comment-to-dm":{title:"Comment to DM",kind:"flow",rows:["A comment matches your keyword","Apply the configured reply rule","Review the recorded reply result"],result:"Connected account permissions apply"},
 channels:{title:"Connected channels",kind:"chat",rows:["Website visitor asks about a size","Route the chat to sales","Reply on the original channel"],result:"One inbox, with access by role"},
 compliance:{title:"Message review",kind:"campaign",rows:["Review the proposed content","Inspect the check and its reason","Allow, revise or block under workspace rules"],result:"Assistive checks · Meta policies still apply"}
};
export function FeatureDemo({slug="inbox",compact=false}:{slug?:string;compact?:boolean}){
 const [branch,setBranch]=useState("");
 const sample=scenarios[slug]??scenarios.inbox;const host=useRef<HTMLDivElement>(null);const [step,setStep]=useState(0);
 useEffect(()=>{if(slug==="workflows")return;let cancelled=false;let cleanup=()=>{};import("gsap").then(({gsap})=>{if(cancelled||!host.current)return;const mm=gsap.matchMedia();mm.add("(prefers-reduced-motion: no-preference)",()=>{const tl=gsap.timeline({paused:true});const ctx=gsap.context(()=>{tl.fromTo("[data-scene-item]",{y:12,opacity:.55},{y:0,opacity:1,stagger:.18,duration:.55,ease:"power2.out"});},host);let visible=false;const update=()=>{if(visible&&!document.hidden)tl.play();else tl.pause();};const observer=new IntersectionObserver(([e])=>{visible=e.isIntersecting;update();});observer.observe(host.current!);document.addEventListener("visibilitychange",update);return()=>{observer.disconnect();document.removeEventListener("visibilitychange",update);tl.kill();ctx.revert();};});cleanup=()=>mm.revert();});return()=>{cancelled=true;cleanup();};},[slug,step]);
 return <div ref={host} className={`${styles.demo} ${compact?styles.compact:""}`} aria-label={`${sample.title} sample workspace`}><div className={styles.demoBar}><span className={styles.brandMark}>N</span><strong>Nexadly</strong><span>Sample workspace</span></div><div className={styles.demoBody}><aside aria-hidden="true"><LayoutGrid size={17}/><MessageCircle size={17}/><Search size={17}/></aside><div className={styles.demoMain}><div className={styles.demoHeading}><div><small>YOUR WORKSPACE</small><h3>{sample.title}</h3></div><span>Preview</span></div><div className={`${styles.scene} ${styles[sample.kind]}`}>
 {sample.kind==="report"&&<div className={styles.bars} aria-hidden="true">{[36,65,49,88,60,94,74].map((n,i)=><i key={i} style={{height:`${n}%`}}/>)}</div>}
 {sample.kind==="calendar"&&<div className={styles.calendarGrid} aria-hidden="true">{Array.from({length:14},(_,i)=><span key={i} className={i===8?styles.selectedDay:""}>{i+12}</span>)}</div>}
 {sample.kind==="call"&&<div className={styles.callOrb} aria-hidden="true"><PhoneIncoming size={36}/></div>}
 {slug==="workflows"?<div className={styles.chatBranch}>
   <small>Incoming keyword · MENU</small><p>Hi Asha! How can we help today?</p>
   <div>{["Track order","Talk to us"].map(choice=><button type="button" key={choice} aria-pressed={branch===choice} onClick={()=>setBranch(choice)}>{choice}</button>)}</div>
   <div aria-live="polite">{branch && <p key={branch}>{branch==="Track order"?"Order NX-104 is on its way. Expected today by 6 pm.":"I’ve passed your chat to Riya in customer support."}</p>}</div>
 </div>:sample.rows.map((row,i)=><div data-scene-item key={row} className={`${styles.sceneRow} ${i<=step?styles.complete:""}`}><span>{i<=step?<Check size={14}/>:String(i+1).padStart(2,"0")}</span><p>{row}</p>{sample.kind==="flow"&&i<2&&<b aria-hidden="true">↓</b>}</div>)}
 </div><div className={styles.demoResult} aria-live="polite"><Check size={15}/>{slug==="workflows"?(branch?"Branch · "+branch:"Choose a reply to test the flow"):step===2?sample.result:"Explore the steps in this sample"}</div><button className={styles.demoNext} type="button" onClick={()=>slug==="workflows"?setBranch(branch?"":"Track order"):setStep((step+1)%3)}>{slug==="workflows"?(branch?"Restart preview":"Try order tracking"):step===2?"Restart preview":"Show next step"}<ArrowRight size={15}/></button></div></div><p className={styles.caption}>Illustrative data · preview actions stay on this page</p></div>;
}
