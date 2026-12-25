/** Chapters of the full product film. record-app.mjs in scripts/product-film prints these times. */
export const TOUR_LENGTH = "7 min 6 sec";
export const TOUR_SECONDS = 426;
export const TOUR_CHAPTERS = [
  { at: 1, name: "Welcome", text: "What you will see: the real product on a sample shop.", href: "/features" },
  { at: 10, name: "Create an account", text: "Start free with your name, business, work email and a password.", href: "/signup" },
  { at: 24, name: "Sign in", text: "Home shows what needs you, your plan, your credits and shortcuts.", href: "/login" },
  { at: 36, name: "Connect WhatsApp", text: "Press Connect now, sign in to Facebook, choose your number and type Meta’s code.", href: "/features/channels" },
  { at: 80, name: "Team inbox", text: "WhatsApp, Instagram, Facebook and website chats in one list for the whole team.", href: "/features/inbox" },
  { at: 105, name: "Contacts", text: "Your customer book, with tags, groups and consent.", href: "/features/contacts" },
  { at: 123, name: "Templates", text: "Messages Meta approves, for when you write to a customer first.", href: "/features/templates" },
  { at: 133, name: "Campaigns", text: "Send one offer to many customers, then read the report.", href: "/features/campaigns" },
  { at: 170, name: "Chatbot", text: "Answer common questions day and night. Change the words, add steps and test it.", href: "/features/workflows" },
  { at: 214, name: "WhatsApp forms", text: "Collect a booking, a quote request or feedback inside the chat.", href: "/features/forms" },
  { at: 222, name: "AI agent", text: "Answers from your own documents. Vani, your assistant, tells you what to do next.", href: "/features/ai-agents" },
  { at: 251, name: "AI receptionist", text: "Greets customers, answers, books the visit and asks for a review.", href: "/features/ai-agents" },
  { at: 262, name: "Comment to message", text: "Turn a comment on Instagram into a private chat and a lead.", href: "/features/comment-to-dm" },
  { at: 271, name: "Catalog and orders", text: "Show products in WhatsApp and handle the orders that come from chat.", href: "/features/commerce" },
  { at: 293, name: "Bookings", text: "Customers book a free time. See the week by person.", href: "/features/appointments" },
  { at: 300, name: "Sales pipeline", text: "Follow every deal from first message to payment.", href: "/solutions/sales" },
  { at: 310, name: "Reminders", text: "Remind people about a payment, a visit or a renewal.", href: "/features/workflows" },
  { at: 318, name: "More ways to reach people", text: "Drip sequences, review requests, email, SMS and social posts.", href: "/features/social" },
  { at: 341, name: "Integrations", text: "Connect your store, sheets, calendar, payments, lead portals and website.", href: "/features/integrations" },
  { at: 369, name: "Ads", text: "Run ads that open a WhatsApp chat and see which ad brought each customer.", href: "/integrations" },
  { at: 379, name: "Team and roles", text: "Invite your team and choose what each person can do.", href: "/features/inbox" },
  { at: 384, name: "Reports", text: "See messages, reply time and the work of each person.", href: "/features/analytics" },
  { at: 395, name: "For developers", text: "Create an API key and connect your own software.", href: "/features/developer-api" },
  { at: 401, name: "Billing", text: "See your plan and credits. WhatsApp message charges are paid to Meta.", href: "/pricing" },
  { at: 410, name: "Mobile app", text: "Reply from your phone.", href: "/mobile" },
  { at: 418, name: "Start", text: "Create your free account and connect your number when you are ready.", href: "/signup" },
] as const;
export const CHATBOT_AT = 170;
