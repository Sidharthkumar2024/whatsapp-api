// Industry pages (ADR-089). Original copy; every use case points at a
// feature the product has today. Template examples on each page come from
// the product's own starters (app/templates/templateStarters.ts).
import type { LucideIcon } from "lucide-react";
import { Building2, CalendarHeart, GraduationCap, HeartPulse, Landmark, Plane, Scissors, ShoppingBag, UtensilsCrossed, Wrench, Dumbbell, Gem, Truck } from "lucide-react";
import type { STARTER_INDUSTRIES } from "../../../app/templates/templateStarters";

export interface IndustryPage {
  slug: string;
  starterKey: Exclude<keyof typeof STARTER_INDUSTRIES, "general">;
  name: string;
  short: string;
  headline: string;
  intro: string;
  icon: LucideIcon;
  useCases: ReadonlyArray<{ title: string; text: string; href: string; link: string }>;
  chat: ReadonlyArray<{ from: "customer" | "business"; text: string }>;
  reminders: readonly string[];
  questions: ReadonlyArray<{ q: string; a: string }>;
}

export const INDUSTRIES: readonly IndustryPage[] = [
  {
    slug: "online-stores",
    starterKey: "ecommerce",
    name: "Online stores",
    short: "Order updates, cart reminders and in-chat checkout.",
    headline: "Fewer “where is my order?” calls, more finished checkouts",
    intro: "Connect Shopify or WooCommerce and let WhatsApp carry the order from cart to doorstep, while a chatbot handles the questions your team answers every day.",
    icon: ShoppingBag,
    useCases: [
      { title: "Bring back unfinished checkouts", text: "Configure an approved reminder for an opted-in customer. Before sending, the system checks that the same Shopify checkout is still open and its phone matches the recipient. A matching purchase stops later reminders.", href: "/learn/guide/shopify-commerce", link: "Shopify checkout setup" },
      { title: "Order and delivery updates", text: "New and completed orders from your store can start a chatbot that confirms the order, and Shiprocket can post shipping updates — no one copies details by hand.", href: "/features/workflows", link: "Chatbot triggers" },
      { title: "Shop inside the chat", text: "Share products from your Meta catalogue. Carts customers send arrive as orders you can pack, mark delivered and update from the inbox.", href: "/features/integrations", link: "Catalogue and orders" },
      { title: "Sale days that don't flood the team", text: "Send a limited-time offer to a saved segment and let the chatbot answer size, stock and delivery questions first.", href: "/features/campaigns", link: "Campaigns" },
    ],
    chat: [
      { from: "customer", text: "Hi, has my order #1042 shipped?" },
      { from: "business", text: "Yes! It left our warehouse today. Track it here: …" },
      { from: "customer", text: "Can I change the size?" },
      { from: "business", text: "Passing you to Riya from our team — she'll sort it now." },
    ],
    reminders: ["Payment due", "No reply", "After-visit feedback"],
    questions: [
      { q: "Do I need Shopify?", a: "No. Shopify and WooCommerce connectors are available when their required credentials, permissions and webhook setup are ready. Other systems can send supported events through incoming webhooks or the API." },
      { q: "Can customers pay in the chat?", a: "Yes. Send a payment link from your own Razorpay, Cashfree, PhonePe, PayU or Stripe account; when it is paid the chatbot carries on and the order is updated." },
    ],
  },
  {
    slug: "clinics",
    starterKey: "clinic",
    name: "Clinics & healthcare",
    short: "Bookings, reminders and follow-ups without the phone queue.",
    headline: "Let patients book, confirm and reschedule on WhatsApp",
    intro: "Patients message you anyway. Offer them free slots from your clinic hours, remind them the day before and check in after the visit — while staff see only the chats they should.",
    icon: HeartPulse,
    useCases: [
      { title: "Book a slot in the chat", text: "The chatbot offers free times from your clinic hours and books without double bookings. Patients can ask for a person at any step.", href: "/features/workflows", link: "Booking step" },
      { title: "Reminders that cut no-shows", text: "Confirmed patients get a reminder the day before; cancelled bookings are skipped.", href: "/features/workflows", link: "Auto reminders" },
      { title: "After-visit care", text: "Send follow-up instructions and ask how the visit went; the scores show up in your reports.", href: "/features/analytics", link: "Feedback and CSAT" },
      { title: "Privacy by role", text: "Front-desk roles can be limited to their own chats and see only the last digits of phone numbers.", href: "/features/compliance", link: "Roles and privacy" },
    ],
    chat: [
      { from: "customer", text: "I'd like an appointment this week" },
      { from: "business", text: "We have Thu 11:00, Thu 16:30 or Fri 10:00. Which suits you?" },
      { from: "customer", text: "Thu 16:30" },
      { from: "business", text: "Booked for Thursday 4:30 pm. We'll remind you the day before." },
    ],
    reminders: ["Appointment", "After-visit feedback", "Documents pending"],
    questions: [
      { q: "Can more than one patient book the same time?", a: "Yes. Set how many bookings fit in one slot, a gap between visits and how far ahead people can book." },
      { q: "Can patients cancel by message?", a: "Yes. Their reply to the reminder lands in the inbox, where staff can cancel or move the booking." },
    ],
  },
  {
    slug: "salons-and-spas",
    starterKey: "salon",
    name: "Salons & spas",
    short: "Bookings, reminders and offers that bring clients back.",
    headline: "A full appointment book, straight from WhatsApp",
    intro: "Clients book a service and stylist in the chat, get a reminder before they come, and hear from you again when it's time for the next visit.",
    icon: Scissors,
    useCases: [
      { title: "Service and slot booking", text: "Clients choose a service and a free time; the chatbot books it and confirms.", href: "/features/workflows", link: "Booking step" },
      { title: "Birthday and anniversary offers", text: "Save the date on the contact and a greeting with an offer goes out on the day.", href: "/features/workflows", link: "Auto reminders" },
      { title: "Win back quiet clients", text: "Send a campaign to everyone who hasn't messaged in, say, 60 days, re-checked at every send.", href: "/features/campaigns", link: "Filtered campaigns" },
      { title: "Deposits for long services", text: "Send a payment link for a deposit; the chatbot can wait for the payment before it confirms.", href: "/features/integrations", link: "Payment links" },
    ],
    chat: [
      { from: "customer", text: "Hair spa on Saturday?" },
      { from: "business", text: "Saturday has 11:30 or 3:00 free. Which one?" },
      { from: "customer", text: "3:00 please" },
      { from: "business", text: "Done — see you Saturday at 3. Just reply here if you need to change it." },
    ],
    reminders: ["Appointment", "Birthday", "Anniversary"],
    questions: [
      { q: "Can I send offers to everyone who visited last month?", a: "Yes. Tag or filter contacts and send an approved template to that segment, now or on a schedule." },
      { q: "Will opted-out clients still get offers?", a: "No. STOP is honoured by campaigns, reminders and chatbots alike." },
    ],
  },
  {
    slug: "education",
    starterKey: "education",
    name: "Schools & coaching",
    short: "Admissions, fee reminders and batch updates.",
    headline: "Admissions and fee follow-ups without the spreadsheets",
    intro: "Capture enquiries with a short form in the chat, track each admission on a pipeline, and keep batches informed with updates parents actually read.",
    icon: GraduationCap,
    useCases: [
      { title: "Enquiry forms in the chat", text: "Ask the course, class and preferred batch with a WhatsApp form; the answers are saved for your counsellors.", href: "/features/workflows", link: "WhatsApp forms" },
      { title: "Admissions pipeline", text: "Move each enquiry from new to visited to enrolled, with the counsellor and your own fields on every card.", href: "/features/analytics", link: "Sales pipeline" },
      { title: "Fee reminders", text: "Reminders go out before the due date with a payment link, and stop once the fee is marked paid.", href: "/features/workflows", link: "Auto reminders" },
      { title: "Batch updates", text: "Send a timetable change or holiday notice to one batch's group in a few clicks.", href: "/features/campaigns", link: "Campaigns" },
    ],
    chat: [
      { from: "customer", text: "Do you have weekend batches for class 10?" },
      { from: "business", text: "Yes — Saturday and Sunday mornings. Shall I book a free demo class?" },
      { from: "customer", text: "Yes, Sunday" },
      { from: "business", text: "Booked for Sunday 9 am. Our counsellor will call you before then." },
    ],
    reminders: ["Fee / class", "Payment due", "Documents pending"],
    questions: [
      { q: "Can parents and students both be messaged?", a: "Yes. Each number is a contact; group them by batch with tags or contact groups." },
      { q: "Can counsellors only see their own leads?", a: "Yes. Roles can limit people to the chats assigned to them." },
    ],
  },
  {
    slug: "restaurants",
    starterKey: "restaurant",
    name: "Restaurants & cloud kitchens",
    short: "Menu, orders, table bookings and offers to regulars.",
    headline: "Take orders and bookings where your regulars already are",
    intro: "Share the menu as a catalogue, receive cart orders in the inbox, book tables from your real hours and send the weekend offer to the people who ordered last month.",
    icon: UtensilsCrossed,
    useCases: [
      { title: "Menu as a catalogue", text: "Customers browse dishes and send a cart; it arrives as an order you can confirm and update.", href: "/features/integrations", link: "Catalogue and orders" },
      { title: "Table bookings", text: "The chatbot offers free times and books the table; guests who book ahead get a reminder the day before.", href: "/features/workflows", link: "Booking step" },
      { title: "Offers to regulars", text: "Send a limited-time offer with a coupon code to a saved segment.", href: "/features/campaigns", link: "Campaigns" },
      { title: "Ask how it was", text: "A short rating question after the meal or delivery, with the results in your reports.", href: "/features/analytics", link: "Feedback" },
    ],
    chat: [
      { from: "customer", text: "Table for 4 tonight?" },
      { from: "business", text: "We have 7:30 or 9:00 tonight. Which works?" },
      { from: "customer", text: "7:30" },
      { from: "business", text: "Your table for 4 is booked at 7:30 pm. See you tonight!" },
    ],
    reminders: ["Appointment", "Birthday", "After-visit feedback"],
    questions: [
      { q: "Can I share my menu with photos?", a: "Yes, through your Meta catalogue, or as images and documents from the inbox." },
      { q: "Can several outlets use separate numbers?", a: "Yes. Each number gets its own inbox, and your plan sets how many you can connect." },
    ],
  },
  {
    slug: "travel",
    starterKey: "travel",
    name: "Travel & hospitality",
    short: "Enquiries from ads, quotes, deposits and trip updates.",
    headline: "From ad enquiry to booked trip in one chat",
    intro: "Know which ad started each enquiry, qualify it with a few questions, send the quote and a deposit link, and keep travellers updated until they're home.",
    icon: Plane,
    useCases: [
      { title: "Ads that start a chat", text: "Click-to-WhatsApp ads open a chat straight away, and the Meta ads report shows which ads start conversations.", href: "/features/analytics", link: "Meta ads report" },
      { title: "Qualify before you quote", text: "The chatbot asks dates, travellers and budget, then hands a ready enquiry to an agent.", href: "/features/workflows", link: "Chatbots" },
      { title: "Deposits and balances", text: "Send payment links for the deposit and the balance; payments update the booking.", href: "/features/integrations", link: "Payment links" },
      { title: "Trip updates", text: "Booking confirmations, documents and day-before reminders as approved utility templates.", href: "/features/campaigns", link: "Templates" },
    ],
    chat: [
      { from: "customer", text: "Goa package for 2 in December?" },
      { from: "business", text: "Lovely! Which dates, and do you need flights too?" },
      { from: "customer", text: "15–19 Dec, with flights" },
      { from: "business", text: "Thanks — Arjun will send three options within the hour." },
    ],
    reminders: ["Payment due", "Documents pending", "No reply"],
    questions: [
      { q: "Can agents share PDFs and photos?", a: "Yes. Send documents, images and videos from the inbox." },
      { q: "Can I follow up if a lead goes quiet?", a: "Yes. A no-reply reminder or chatbot trigger can nudge them after the time you choose." },
    ],
  },
  {
    slug: "real-estate",
    starterKey: "realEstate",
    name: "Real estate",
    short: "Qualify ad leads, book site visits, track every deal.",
    headline: "Qualify every enquiry and book the site visit",
    intro: "Leads from ads and listings get a quick set of questions, the serious ones are booked for a visit, and every deal moves along a pipeline your team shares.",
    icon: Building2,
    useCases: [
      { title: "Instant lead questions", text: "Budget, location and timeline are asked the moment someone messages, day or night.", href: "/features/workflows", link: "Chatbots" },
      { title: "Site-visit booking", text: "Buyers pick a visit slot and get a reminder the day before; the visit shows on your appointments calendar.", href: "/features/workflows", link: "Booking step" },
      { title: "Brochures and floor plans", text: "Send PDFs, photos and location pins from the inbox or the chatbot.", href: "/features/inbox", link: "Shared inbox" },
      { title: "Deals on a pipeline", text: "Stages, owners and values for every buyer, with reports on what's closing.", href: "/features/analytics", link: "Sales pipeline" },
    ],
    chat: [
      { from: "customer", text: "Interested in the 2BHK at Baner" },
      { from: "business", text: "Great choice. What's your budget, and when are you planning to move?" },
      { from: "customer", text: "Around 85L, in 3 months" },
      { from: "business", text: "Would Saturday 11 am suit you for a site visit?" },
    ],
    reminders: ["Appointment", "No reply", "Documents pending"],
    questions: [
      { q: "Can each agent work their own leads?", a: "Yes. Assign chats and deals, and limit roles to their assigned chats." },
      { q: "Do leads from Facebook ads come in?", a: "Click-to-WhatsApp ads open a chat directly, and the Meta ads report shows which ads start conversations." },
    ],
  },
  {
    slug: "finance",
    starterKey: "finance",
    name: "Finance & insurance",
    short: "EMI and renewal reminders, documents and payments.",
    headline: "Payment and renewal reminders that stop when they should",
    intro: "Remind customers about EMIs and renewals on time, collect documents in the chat and keep a clear record of who agreed to receive messages.",
    icon: Landmark,
    useCases: [
      { title: "EMI and due-date reminders", text: "Reminders go out before and on the due date with a payment link, and skip anyone already marked paid.", href: "/features/workflows", link: "Auto reminders" },
      { title: "Renewals", text: "Policy and plan renewals from the date on the contact, in your quiet hours.", href: "/features/workflows", link: "Auto reminders" },
      { title: "Document checklist", text: "Ask for pending documents and receive them in the chat, attached to the customer.", href: "/features/inbox", link: "Shared inbox" },
      { title: "Consent and audit", text: "Opt-in source and date are recorded, STOP is honoured everywhere, and changes are audited.", href: "/features/compliance", link: "Compliance" },
    ],
    chat: [
      { from: "business", text: "Hi Rahul, your EMI of ₹4,500 is due on 10 Nov. Pay here: …" },
      { from: "customer", text: "Paid just now" },
      { from: "business", text: "Thanks! We've received it — no more reminders this month." },
    ],
    reminders: ["EMI", "Renewal", "Payment due", "Documents pending"],
    questions: [
      { q: "Can agents see full phone numbers?", a: "Only if their role allows it. Roles can hide numbers and block exports." },
      { q: "What if a customer replies STOP?", a: "They're opted out at once, and no campaign, reminder or chatbot will message them." },
    ],
  },
  {
    slug: "events",
    starterKey: "events",
    name: "Events & ticketing",
    short: "Registrations, confirmations, reminders and feedback.",
    headline: "Registrations to feedback, all on WhatsApp",
    intro: "Collect registrations with a form in the chat, send confirmations and reminders as the date gets close, and ask for feedback when it's over.",
    icon: CalendarHeart,
    useCases: [
      { title: "Register in the chat", text: "Name, email and ticket type with a WhatsApp form; each answer is saved on the contact.", href: "/features/workflows", link: "WhatsApp forms" },
      { title: "Confirmations and passes", text: "Send the confirmation and any document or link attendees need.", href: "/features/campaigns", link: "Templates" },
      { title: "Countdown reminders", text: "Save the event date on the contact and a chatbot can send reminders in the days before.", href: "/features/workflows", link: "Date triggers" },
      { title: "Feedback after", text: "Ask attendees to rate the event and collect comments.", href: "/features/analytics", link: "Feedback" },
    ],
    chat: [
      { from: "customer", text: "REGISTER" },
      { from: "business", text: "Welcome! Tap below to choose your pass and add your details." },
      { from: "customer", text: "Done ✅" },
      { from: "business", text: "You're in for 14 Dec. We'll send a reminder the day before." },
    ],
    reminders: ["Appointment", "No reply", "After-visit feedback"],
    questions: [
      { q: "Can people register by scanning a code?", a: "Yes. Print a QR code that opens the chat with a starting message." },
      { q: "Can I message only people who registered?", a: "Yes. A chatbot step can tag everyone who registers, and you can send to that tag." },
    ],
  },
  {
    slug: "services",
    starterKey: "services",
    name: "Home & professional services",
    short: "Quotes, visit bookings, payments and reviews.",
    headline: "Quote, book, get paid and get reviewed",
    intro: "Turn “how much for…?” into a booked visit: collect the job details, send the quote, book the slot, take payment by link and ask for a review afterwards.",
    icon: Wrench,
    useCases: [
      { title: "Job details first", text: "A chatbot or form asks the service, address and location before anyone calls back.", href: "/features/workflows", link: "Chatbots and forms" },
      { title: "Visit booking", text: "Customers pick a free slot from your team's hours, with a reminder before the visit.", href: "/features/workflows", link: "Booking step" },
      { title: "Get paid by link", text: "Send a payment link after the job; customers pay by UPI or card.", href: "/features/integrations", link: "Payment links" },
      { title: "Ask for a review", text: "After the job, send a review request with a link to your review page.", href: "/features/analytics", link: "Review requests" },
    ],
    chat: [
      { from: "customer", text: "Need an AC service tomorrow" },
      { from: "business", text: "Sure — split or window AC, and how many units?" },
      { from: "customer", text: "2 split ACs" },
      { from: "business", text: "Tomorrow 10–12 or 2–4. Which slot works for you?" },
    ],
    reminders: ["Appointment", "Payment due", "After-visit feedback"],
    questions: [
      { q: "Can field staff use it on their phones?", a: "Yes. Add the panel to the home screen and reply, assign and add notes on the go." },
      { q: "Can I send quotes as PDFs?", a: "Yes. Attach documents from the inbox." },
    ],
  },
  {
    slug: "jewellery",
    starterKey: "jewellery",
    name: "Jewellery",
    short: "Design enquiries, store visits, scheme reminders and repairs.",
    headline: "Give every buyer the attention they get in your store",
    intro: "Share designs, book a store visit and remind customers about scheme payments or repairs, with one person looking after each buyer.",
    icon: Gem,
    useCases: [
      { title: "Share designs in the chat", text: "Send catalogue pieces with a photo and price, then keep the shortlist in one conversation.", href: "/features/commerce", link: "Catalogue sharing" },
      { title: "Book a private viewing", text: "Offer free times for the store or a video call and confirm the visit.", href: "/features/appointments", link: "Appointments" },
      { title: "Scheme and balance reminders", text: "Send approved reminders before a due date and include a payment link.", href: "/features/workflows", link: "Auto reminders" },
      { title: "Festive launches", text: "Show a new collection to customers who asked to hear about it.", href: "/features/campaigns", link: "Campaigns" },
    ],
    chat: [
      { from: "customer", text: "Do you have light gold bangles under 60,000?" },
      { from: "business", text: "Yes. Here are three designs in 22K. Would you like to see them in store?" },
      { from: "customer", text: "Saturday afternoon?" },
      { from: "business", text: "Booked for 3 pm. Kavita will have them ready." },
    ],
    reminders: ["Payment due", "Appointment", "After-visit feedback"],
    questions: [
      { q: "Can prices change each day?", a: "Yes. Your team can send the price that applies when the customer asks, or update the catalogue." },
      { q: "Can one person handle a family?", a: "Yes. Assign the chat to one teammate, and add notes the customer can't see." },
    ],
  },
  {
    slug: "logistics",
    starterKey: "logistics",
    name: "Logistics & delivery",
    short: "Pickups, delivery times, address checks and proof of delivery.",
    headline: "Fewer missed deliveries, fewer status calls",
    intro: "Confirm the address, share the delivery time and let customers change it in the chat. Your own system can start each message.",
    icon: Truck,
    useCases: [
      { title: "Status updates from your system", text: "Use the API to send an approved message when a shipment moves.", href: "/features/developer-api", link: "Developer API" },
      { title: "Address and time checks", text: "Ask the customer to confirm or change details before the driver leaves.", href: "/features/workflows", link: "Chatbot builder" },
      { title: "Pickup requests", text: "Collect the address, parcel size and time in a short form.", href: "/features/forms", link: "WhatsApp forms" },
      { title: "Help when something goes wrong", text: "Send damaged or missing parcel chats straight to the right team.", href: "/features/inbox", link: "Team inbox" },
    ],
    chat: [
      { from: "business", text: "Your parcel arrives tomorrow, 10 am to 1 pm. Is that good?" },
      { from: "customer", text: "Can it come after 4?" },
      { from: "business", text: "Done. New time: 4 pm to 6 pm." },
      { from: "customer", text: "Thank you" },
    ],
    reminders: ["Documents pending", "No reply", "After-visit feedback"],
    questions: [
      { q: "Can our tracking software send the messages?", a: "Yes, through the API or a signed webhook. Messages that start a chat need a template approved by Meta." },
      { q: "Can drivers use it?", a: "Give drivers their own login and limit them to their own chats." },
    ],
  },
  {
    slug: "fitness",
    starterKey: "fitness",
    name: "Gyms & fitness",
    short: "Trial bookings, class reminders and renewals.",
    headline: "Turn a trial into a habit",
    intro: "Reply to trial requests quickly, remind members about classes and follow up before a plan ends.",
    icon: Dumbbell,
    useCases: [
      { title: "Book a trial", text: "Show free class times and confirm the visit without a phone call.", href: "/features/appointments", link: "Appointments" },
      { title: "Class and renewal reminders", text: "Remind members on time, inside the quiet hours you set.", href: "/features/workflows", link: "Auto reminders" },
      { title: "Bring people back", text: "Invite members who have not visited lately, if they agreed to messages.", href: "/features/campaigns", link: "Campaigns" },
      { title: "Collect the fee", text: "Send a payment link and see when it is paid.", href: "/features/commerce", link: "Payment links" },
    ],
    chat: [
      { from: "customer", text: "Do you have a free trial?" },
      { from: "business", text: "Yes! Strength at 7 am or yoga at 6 pm tomorrow?" },
      { from: "customer", text: "Yoga please" },
      { from: "business", text: "See you at 6. Bring water and a towel." },
    ],
    reminders: ["Appointment", "Renewal due", "No reply"],
    questions: [
      { q: "Can each branch have its own number?", a: "Yes. Connect a number for each branch, within your plan's limit, and choose who sees which." },
      { q: "Can trainers manage their own bookings?", a: "Yes. Add each trainer with their own hours and services." },
    ],
  },
];

export function industryBySlug(slug: string): IndustryPage | undefined {
  return INDUSTRIES.find((i) => i.slug === slug);
}
