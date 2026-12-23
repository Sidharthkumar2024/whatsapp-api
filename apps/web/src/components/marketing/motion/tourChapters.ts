/** Chapters of the full product film. Keep in step with scripts/product-film/film.html. */
export const TOUR_LENGTH = "1 min 35 sec";
export const TOUR_CHAPTERS = [
  { at: 0, name: "Welcome", text: "Every WhatsApp chat in one workspace.", href: "/features" },
  { at: 5, name: "Team inbox", text: "WhatsApp, website, email and SMS chats arrive in one list. Assign a chat, reply, and leave a private note.", href: "/features/inbox" },
  { at: 15, name: "Contacts", text: "Import contacts, add tags and keep a record of consent. People who opted out are skipped.", href: "/features/contacts" },
  { at: 22, name: "Chatbot", text: "Drag in the steps, connect them, test the chat on a phone, then publish it on your number.", href: "/features/workflows" },
  { at: 46, name: "AI agent", text: "Add your documents, test the replies, and pass a chat to a person when it needs one.", href: "/features/ai-agents" },
  { at: 55, name: "Campaigns", text: "Write a template, pick an audience, choose the time, and see who read and replied.", href: "/features/campaigns" },
  { at: 66, name: "Orders", text: "Share a product, send a payment link and follow the order until it ships.", href: "/features/commerce" },
  { at: 75, name: "Bookings", text: "Customers choose a free time and get a reminder before the visit.", href: "/features/appointments" },
  { at: 83, name: "Reports", text: "See chats answered, reply time and orders in one place.", href: "/features/analytics" },
] as const;
export const CHATBOT_AT = 22;
