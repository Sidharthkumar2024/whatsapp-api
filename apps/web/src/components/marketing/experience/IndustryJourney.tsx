import { ScrollStory } from "../motion/ScrollStory";
import stage from "../v3/stage.module.css";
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
 jewellery:["A buyer asks to see designs","Share a shortlist and offer a store visit","Confirm the time and who will help"],
 logistics:["A delivery time is shared","The customer asks for a change","Confirm the new time in the same chat"],
 fitness:["Someone asks about a trial","Offer class times that are free","Confirm the visit and what to bring"],
 services:["A customer describes the work they need","Collect enough context for an accurate response","Assign the right team to confirm scope and availability"],
};
export function IndustryJourney({ slug, name, chat }: { slug: string; name: string; chat: readonly { from: string; text: string }[] }) {
  const titles = JOURNEYS[slug] ?? JOURNEYS.services;
  const labels = ["Ask", "Understand", "Confirm"];
  const notes = ["The message lands in your team inbox with the customer’s details beside it.", "Your chatbot or a teammate asks only what is needed for the next step.", "The customer leaves with a clear answer. Your team keeps the full history."];
  const steps = titles.map((title, index) => ({
    key: labels[index], label: labels[index], title, text: notes[index], icon: [<MessageCircle key="a" size={18} />, <ListChecks key="b" size={18} />, <Users key="c" size={18} />][index],
    // Each step shows a little more of the same chat.
    lines: chat.slice(0, index === 2 ? chat.length : index + 1).map(({ from, text }) => [from === "customer" ? "in" : "out", text] as const),
  }));
  return <section className={stage.section} aria-label={`${name} customer journey`}><div className={stage.inner}>
    <div className={stage.head}><h2>From the first enquiry <em>to a useful next step</em></h2><p>Scroll through one customer’s chat.</p></div>
    <ScrollStory steps={steps} label={`${name} journey`} business={name} />
    <p className="mt-6 text-center"><Link href="/contact-us" className={stage.second}>Plan this workflow</Link></p>
  </div></section>;
}
