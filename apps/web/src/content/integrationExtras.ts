// Extra sections of the integration pages, by type of tool. The questions
// answer what the product does today; the messages are samples to edit.
import type { ScreenId } from "../components/marketing/pages/screenCatalog";
import type { IntegrationPage } from "./integrationPages";

interface Extra {
  screens: readonly ScreenId[]; features: readonly string[];
  samples: ReadonlyArray<{ title: string; body: string; action?: string }>;
  questions: ReadonlyArray<{ q: string; a: string }>;
}

const consent = { q: "Can I message everyone it brings in?", a: "Only people who agreed to hear from you on WhatsApp. Contacts who opt out are skipped every time." };
const stop = { q: "Can I disconnect it later?", a: "Yes. An account admin can disconnect it from the workspace. Contacts and chats you already have stay in your account." };

const BY_GROUP: Record<IntegrationPage["group"], Extra> = {
  stores: { screens: ["orders", "inbox"], features: ["commerce", "workflows", "campaigns"],
    samples: [
      { title: "Order received", body: "Hi Asha, thanks for your order #1042. We'll message you when it leaves our shop.", action: "View order" },
      { title: "On the way", body: "Good news! Your parcel is out for delivery and should arrive today.", action: "Track parcel" },
      { title: "After delivery", body: "Hi Asha, how did everything fit? Reply here if you need a different size.", action: "I need help" },
    ],
    questions: [{ q: "Do messages start as soon as I connect?", a: "No. Connecting lets the events in. You choose the chatbot or approved template, test it, then publish." }, consent, stop] },
  crm: { screens: ["contacts", "sales"], features: ["contacts", "campaigns", "analytics"],
    samples: [
      { title: "First hello", body: "Hi Karan, this is Neha from Urban Loom. You asked about bulk orders. Is now a good time?", action: "Yes, let's talk" },
      { title: "Quiet follow-up", body: "Hi Karan, the quote we sent is valid until Friday. Any questions I can answer?", action: "Ask a question" },
      { title: "Meeting reminder", body: "Reminder: we're speaking tomorrow at 11 am. Reply here to pick another time.", action: "Change time" },
    ],
    questions: [{ q: "Will it create duplicate contacts?", a: "Contacts are matched by their phone number before a new one is added. You can review what was added, updated or skipped." }, consent, stop] },
  leads: { screens: ["contacts", "sales"], features: ["lead-sources", "workflows", "contacts"],
    samples: [
      { title: "Right after the enquiry", body: "Hi Meera, thanks for asking about the 2 BHK in Baner. When would you like to visit?", action: "Pick a day" },
      { title: "One question", body: "To send the right options, what budget should we stay within?", action: "Share budget" },
      { title: "No reply yet", body: "Hi Meera, are you still looking? I can hold a visit slot for Saturday.", action: "Yes, hold it" },
    ],
    questions: [{ q: "What happens if the same person asks twice?", a: "The enquiry is added to the contact you already have, and repeats are marked so you can review them." }, consent, stop] },
  payments: { screens: ["orders", "inbox"], features: ["commerce", "workflows", "inbox"],
    samples: [
      { title: "Payment request", body: "Your total for order #1042 is ₹1,890. You can pay with the link below.", action: "Pay now" },
      { title: "Payment received", body: "Thank you! We received ₹1,890 for order #1042 and we're packing it now." },
      { title: "Payment did not go through", body: "The last payment didn't complete. No worries, this link still works.", action: "Try again" },
    ],
    questions: [{ q: "Where does the money go?", a: "To your own payment account. Settlement times and provider charges follow your agreement with them." }, { q: "How do I know it was paid?", a: "The payment status comes from the provider, not from a screenshot. Your team sees it beside the chat." }, stop] },
  ai: { screens: ["agent", "knowledge"], features: ["ai-agents", "workflows", "inbox"],
    samples: [
      { title: "A clear answer", body: "Yes, you can exchange it within 7 days if the tag is on. Shall I start an exchange?", action: "Start exchange" },
      { title: "When it is unsure", body: "I want to get this right, so I'm passing you to a teammate. They'll reply here." },
      { title: "A helpful next step", body: "Medium is in stock in olive and black. Would you like photos of both?", action: "Show photos" },
    ],
    questions: [{ q: "Who pays for the AI?", a: "You use your own provider account, so usage is billed there. You can set a daily limit in the workspace." }, { q: "Can it answer without a person?", a: "Only where you turn it on. Test it first, set clear limits, and choose when it hands the chat to your team." }, { q: "Is my key safe?", a: "Keys are stored encrypted and are not shown again after you save them." }] },
  automation: { screens: ["chatbot", "contacts"], features: ["developer-api", "integrations", "workflows"],
    samples: [
      { title: "From a form", body: "Hi Dev, we got your request and a teammate will call you today between 4 and 6 pm.", action: "Change time" },
      { title: "From your own system", body: "Your service request SR-208 is now in progress. We'll update you here.", action: "See status" },
      { title: "From a schedule", body: "Your yearly check-up is due this month. Would you like to book a visit?", action: "Book a visit" },
    ],
    questions: [{ q: "How do I know an event is real?", a: "Events are signed with a secret only you and the workspace hold. Check the signature before you act on one." }, { q: "What if my app is down?", a: "Failed deliveries are recorded and tried again. You can see each attempt in the delivery log." }, stop] },
};

const calendar: Extra = { screens: ["bookings", "contacts"], features: ["appointments", "workflows", "contacts"],
  samples: [
    { title: "Booking confirmed", body: "You're booked for Friday at 4 pm with Neha. See you then!", action: "Add a note" },
    { title: "Day before", body: "Reminder: your visit is tomorrow at 4 pm. Does that still work?", action: "Change time" },
    { title: "Time to return", body: "It's been six weeks since your last visit. Would you like to pick a time?", action: "See free times" },
  ],
  questions: [{ q: "Which calendar does it use?", a: "The one you choose when you connect. If you don't choose, it uses your main calendar." }, { q: "What happens when a booking changes?", a: "The linked event can be refreshed, so your team sees the new time." }, stop] };

export const extraFor = (item: IntegrationPage): Extra => item.slug === "google-calendar" ? calendar : BY_GROUP[item.group];
