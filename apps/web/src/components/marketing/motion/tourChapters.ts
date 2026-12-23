/** Chapters of the full product film. record-app.mjs in scripts/product-film prints these times. */
export const TOUR_LENGTH = "2 min 37 sec";
export const TOUR_SECONDS = 157;
export const TOUR_CHAPTERS = [
  { at: 0, name: "Welcome", text: "The real product, signed in, on a sample shop.", href: "/features" },
  { at: 3, name: "Sign in", text: "Home shows what to do next, your number, your credits and shortcuts.", href: "/features" },
  { at: 12, name: "Team inbox", text: "Website, WhatsApp, Instagram and Facebook chats arrive in one list. Read, reply and see who the customer is.", href: "/features/inbox" },
  { at: 30, name: "Contacts", text: "Every customer in one list, with tags, source and consent.", href: "/features/contacts" },
  { at: 37, name: "Chatbot", text: "Start from a ready chatbot, change its words, look through the steps you can add, and test it as a customer.", href: "/features/workflows" },
  { at: 86, name: "AI agent", text: "Give the AI your documents, ask it a question and set how it speaks.", href: "/features/ai-agents" },
  { at: 100, name: "Campaigns", text: "Pick who gets the offer, see the message as the customer will, and read the report.", href: "/features/campaigns" },
  { at: 124, name: "Orders", text: "Orders from chat, with the items and total.", href: "/features/commerce" },
  { at: 131, name: "Bookings", text: "Customers book a free time. See the week by person.", href: "/features/appointments" },
  { at: 139, name: "Sales pipeline", text: "Track every deal from first message to paid.", href: "/solutions/sales" },
  { at: 145, name: "Reports", text: "See messages, reply time and the work of each person.", href: "/features/analytics" },
] as const;
export const CHATBOT_AT = 37;
