// Solutions by goal. Original copy; every step points at a feature the product
// has today, and every report named exists in Reports.

export interface Solution {
  slug: string; name: string; short: string; headline: string; intro: string; business: string;
  chat: ReadonlyArray<{ from: "customer" | "business"; text: string }>;
  gaps: ReadonlyArray<{ title: string; text: string }>;
  steps: ReadonlyArray<{ key: string; label: string; title: string; text: string; href: string; link: string; lines: ReadonlyArray<readonly ["in" | "out" | "card", string]> }>;
  measure: readonly string[];
  integrations: readonly string[];
  industries: readonly string[];
  questions: ReadonlyArray<{ q: string; a: string }>;
}

export const SOLUTIONS: readonly Solution[] = [
  {
    slug: "marketing", name: "Marketing", short: "Send useful offers to people who agreed, and see what they do next.",
    headline: "Campaigns that start conversations", business: "SIDHITA studio",
    intro: "Choose who should hear from you, send an approved template and answer the replies in the same inbox. Opted-out contacts are skipped every time.",
    chat: [
      { from: "business", text: "Hi Asha, the winter edit is here. Want an early look?" },
      { from: "customer", text: "Yes please!" },
      { from: "business", text: "Here are three picks in your size. Shall I hold one for you?" },
      { from: "customer", text: "The green one" },
    ],
    gaps: [
      { title: "One message for everyone", text: "Use tags and saved segments, so a repeat buyer and a new lead hear different things." },
      { title: "Replies nobody sees", text: "Every reply lands in the team inbox with the campaign it came from." },
      { title: "Guessing what worked", text: "See delivered, read, replied and failed counts for each campaign." },
    ],
    steps: [
      { key: "audience", label: "Choose", title: "Pick people who want to hear from you.", text: "Build a segment from tags, fields and past activity. Contacts who opted out never make the list.", href: "/features/contacts", link: "See contacts and segments", lines: [["card", "Segment: bought in the last 90 days"], ["card", "412 contacts · 9 opted out, skipped"]] },
      { key: "write", label: "Write", title: "Start with a brief, not a blank box.", text: "AI drafts the template. You edit it, pick the language and send it to Meta for approval.", href: "/features/templates", link: "See templates", lines: [["out", "Hi Asha, the winter edit is here. Want an early look?"], ["card", "Template approved by Meta"]] },
      { key: "send", label: "Send", title: "Send now, or when they are awake.", text: "Schedule the campaign, or use a drip to follow up over several days.", href: "/features/campaigns", link: "See campaigns", lines: [["card", "Scheduled for Saturday, 11:00 am"], ["in", "Yes please!"], ["out", "Here are three picks in your size"]] },
      { key: "learn", label: "Learn", title: "Keep what people reply to.", text: "Compare campaigns by replies, then reuse the audience and message that did well.", href: "/features/analytics", link: "See reports", lines: [["card", "Read by 341 · replied 58"], ["card", "Saved as a new segment: interested in winter edit"]] },
    ],
    measure: ["Delivered, read and replied", "Failed messages and the reason", "Opt-outs after each campaign", "Contacts added to a segment"],
    integrations: ["shopify", "woocommerce", "google-sheets", "hubspot"], industries: ["online-stores", "jewellery", "salons-and-spas", "events"],
    questions: [
      { q: "Can I message people who never agreed?", a: "No. Meta requires consent, and contacts who opt out are blocked from campaigns." },
      { q: "Do templates need approval?", a: "Yes. Meta reviews templates used to start a conversation. You can send for approval and follow the status here." },
    ],
  },
  {
    slug: "sales", name: "Sales", short: "Answer new leads first and keep every deal moving.",
    headline: "Reach the lead while they still care", business: "Oak Homes",
    intro: "Bring enquiries from ads, portals and forms into one place, ask the first questions automatically and give each lead an owner.",
    chat: [
      { from: "customer", text: "Is the 2 BHK at Oak Court still available?" },
      { from: "business", text: "Yes. What budget should I keep in mind?" },
      { from: "customer", text: "Around 80 lakh" },
      { from: "business", text: "Thanks. Rohan will share two matching flats now." },
    ],
    gaps: [
      { title: "Leads copied by hand", text: "A private address for each source saves the contact and the enquiry for you." },
      { title: "Nobody owns the chat", text: "Assign leads by turn or by rule, and see who has not replied." },
      { title: "Follow-ups that slip", text: "Set a reminder, or let a workflow send the next approved message." },
    ],
    steps: [
      { key: "capture", label: "Capture", title: "Every enquiry arrives in one list.", text: "Connect property portals, directories, website forms and QR codes. See which source brings real leads.", href: "/features/lead-sources", link: "See lead sources", lines: [["card", "New lead · property portal"], ["out", "Hi Neel, thanks for asking about Oak Court"]] },
      { key: "qualify", label: "Qualify", title: "Ask the first questions automatically.", text: "A chatbot collects budget, location and timing, then stops when a person should step in.", href: "/features/workflows", link: "See the chatbot builder", lines: [["out", "What budget should I keep in mind?"], ["in", "Around 80 lakh"], ["card", "Tagged: budget 75–85 lakh"]] },
      { key: "assign", label: "Assign", title: "The right person takes over.", text: "Hand the chat to an available teammate with the answers already filled in.", href: "/features/inbox", link: "See the team inbox", lines: [["card", "Assigned to Rohan"], ["out", "Hi Neel, Rohan here. Two flats match."]] },
      { key: "close", label: "Close", title: "Book the visit. Send the link.", text: "Offer a time from the calendar, collect a deposit and move the deal forward.", href: "/features/appointments", link: "See appointments", lines: [["in", "Saturday at 11 works"], ["card", "Visit booked · reminder set"], ["card", "Deal moved to Site visit"]] },
    ],
    measure: ["Leads by source", "Time to first reply", "Unanswered leads by teammate", "Deals in each stage"],
    integrations: ["property-portals", "indiamart", "hubspot", "zoho-crm"], industries: ["real-estate", "education", "finance", "travel"],
    questions: [
      { q: "Can leads come from Facebook Lead Ads?", a: "Yes, through a lead source address that receives the lead from the tool you use to forward it." },
      { q: "Can agents see only their own leads?", a: "Yes. Roles can limit people to their own chats, their team or chosen numbers." },
    ],
  },
  {
    slug: "customer-support", name: "Customer support", short: "Answer common questions quickly and hand over the rest with context.",
    headline: "Quick answers, with a person close by", business: "Northline Care",
    intro: "Let AI answer from your own documents, route harder questions to the right team and keep the full history in one chat.",
    chat: [
      { from: "customer", text: "My parcel says delivered but it isn't here" },
      { from: "business", text: "Sorry about that. I can see order #1042. Passing you to Meera now." },
      { from: "business", text: "Hi, Meera here. I've asked the courier and will update you by 5." },
    ],
    gaps: [
      { title: "The same ten questions", text: "An AI agent answers from the files you upload, and says so when it doesn't know." },
      { title: "Customers repeating themselves", text: "Notes, orders and past chats stay beside the conversation." },
      { title: "Chats left overnight", text: "Office-hours replies set expectations, and overdue chats are easy to find." },
    ],
    steps: [
      { key: "ask", label: "Ask", title: "Customers write where they already are.", text: "WhatsApp, website chat and connected channels arrive in one list.", href: "/features/channels", link: "See channels", lines: [["in", "What is your return policy?"]] },
      { key: "answer", label: "Answer", title: "AI replies from your documents.", text: "Give it policies and guides. Test the answers before customers see them.", href: "/features/ai-agents", link: "See AI agents", lines: [["in", "What is your return policy?"], ["out", "Returns are free for 14 days, unworn with tags."], ["card", "Source: Returns policy.pdf"]] },
      { key: "handover", label: "Hand over", title: "A person joins without starting again.", text: "Rules decide when to hand over. The agent sees the whole chat and any private notes.", href: "/features/inbox", link: "See the team inbox", lines: [["in", "It arrived damaged"], ["card", "Assigned to Meera · returns team"], ["out", "Hi, Meera here. May I see a photo?"]] },
      { key: "improve", label: "Improve", title: "Ask how it went.", text: "Send a short rating request and read the scores beside reply times.", href: "/features/analytics", link: "See reports", lines: [["out", "How did we do today?"], ["in", "5 – very helpful"], ["card", "Rating saved"]] },
    ],
    measure: ["Time to first reply", "Time to close", "Customer rating", "Open and overdue chats"],
    integrations: ["shopify", "shiprocket", "openai", "webhooks"], industries: ["online-stores", "clinics", "logistics", "travel"],
    questions: [
      { q: "Will AI reply to everything?", a: "Only where you turn it on. You choose the topics and when a person takes over." },
      { q: "Can several people share one number?", a: "Yes. The team works from one number, with an owner for each chat." },
    ],
  },
  {
    slug: "bookings", name: "Bookings and reminders", short: "Offer free times, confirm the visit and remind people before it.",
    headline: "Fill the calendar without phone tag", business: "Asha Clinic",
    intro: "Customers pick a time in the chat. Your team sees the same calendar, and reminders go out inside the hours you set.",
    chat: [
      { from: "customer", text: "Can I see Dr Rao on Friday?" },
      { from: "business", text: "Friday has 10:30 am and 4 pm. Which suits you?" },
      { from: "customer", text: "4 pm" },
      { from: "business", text: "Booked. I'll remind you on Thursday." },
    ],
    gaps: [
      { title: "Calls during busy hours", text: "The chat offers only times that are really free." },
      { title: "Missed visits", text: "Reminders carry confirm and change buttons." },
      { title: "Two people, one slot", text: "A time is held as soon as it is chosen, so it cannot be booked twice." },
    ],
    steps: [
      { key: "ask", label: "Request", title: "A customer asks for a time.", text: "They can start from WhatsApp, a QR code or your booking page.", href: "/features/appointments", link: "See appointments", lines: [["in", "Can I see Dr Rao on Friday?"]] },
      { key: "choose", label: "Choose", title: "They pick from free slots.", text: "Working hours, services and time off decide what is shown.", href: "/features/appointments", link: "See staff calendars", lines: [["out", "Friday has 10:30 am and 4 pm"], ["in", "4 pm"], ["card", "Friday, 4:00 pm · Dr Rao"]] },
      { key: "remind", label: "Remind", title: "A reminder goes out in time.", text: "Set how early to send it. Cancelled visits are skipped.", href: "/features/workflows", link: "See auto reminders", lines: [["out", "See you tomorrow at 4 pm. Still good?"], ["in", "Confirm"]] },
      { key: "return", label: "Return", title: "Invite them back at the right time.", text: "Ask for feedback after the visit and follow up when the next one is due.", href: "/features/campaigns", link: "See follow-ups", lines: [["out", "How was your visit?"], ["in", "Great, thanks"], ["card", "Next check-up reminder: 6 months"]] },
    ],
    measure: ["Bookings by service", "Confirmed and cancelled visits", "Reminders sent", "Feedback after a visit"],
    integrations: ["google-calendar", "razorpay", "google-sheets"], industries: ["clinics", "salons-and-spas", "fitness", "services"],
    questions: [
      { q: "Does it work with Google Calendar?", a: "Yes. Appointments can be added to a connected Google Calendar." },
      { q: "Can customers choose who they see?", a: "Yes, when you list your team with their own hours and services." },
    ],
  },
  {
    slug: "orders-and-payments", name: "Orders and payments", short: "Share products, collect payment and send delivery updates in one chat.",
    headline: "From “is this in stock?” to paid", business: "SIDHITA studio",
    intro: "Show items from your catalogue, send a payment link from your own account and keep the customer posted until it arrives.",
    chat: [
      { from: "customer", text: "Is the linen shirt in M?" },
      { from: "business", text: "Yes, ₹1,499. Here is the payment link." },
      { from: "customer", text: "Paid" },
      { from: "business", text: "Thank you! We'll message you when it ships." },
    ],
    gaps: [
      { title: "Screenshots as proof", text: "Payment status comes from your payment account, not from a photo." },
      { title: "Forgotten checkouts", text: "Reminders check that the cart is still open and the shopper agreed to messages." },
      { title: "“Where is my order?”", text: "Shipping updates can be sent before anyone has to ask." },
    ],
    steps: [
      { key: "show", label: "Show", title: "Send the product, not a link list.", text: "Share items from a connected catalogue with a photo, price and size.", href: "/features/commerce", link: "See commerce", lines: [["in", "Is the linen shirt in M?"], ["card", "Linen shirt · ₹1,499 · M in stock"]] },
      { key: "pay", label: "Collect", title: "Take payment in the chat.", text: "Send a Razorpay link and let the chatbot continue once it is paid.", href: "/features/commerce", link: "See payments", lines: [["out", "Here is your link for ₹1,499"], ["card", "Payment received"]] },
      { key: "ship", label: "Update", title: "Tell them before they ask.", text: "Store and courier events can start a delivery message.", href: "/features/integrations", link: "See store connections", lines: [["card", "Shipped · arrives Tuesday"], ["out", "Your order is on its way"]] },
      { key: "again", label: "Repeat", title: "Bring them back with a reason.", text: "Use what they bought to choose what to show next.", href: "/features/campaigns", link: "See campaigns", lines: [["out", "The linen trousers you asked about are back"], ["in", "Add one in M"]] },
    ],
    measure: ["Orders from chat", "Payment links sent and paid", "Open and recovered carts", "Repeat buyers"],
    integrations: ["shopify", "woocommerce", "razorpay", "shiprocket"], industries: ["online-stores", "jewellery", "restaurants", "logistics"],
    questions: [
      { q: "Where does the money go?", a: "To your own Razorpay account. We never hold it." },
      { q: "Do I need an online store?", a: "No. You can take orders and send payment links without one." },
    ],
  },
];

export const solutionBySlug = (slug: string) => SOLUTIONS.find((item) => item.slug === slug);
