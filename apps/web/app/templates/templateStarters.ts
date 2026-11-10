export interface TemplateStarter {
  id: string;
  title: string;
  name: string;
  category: "MARKETING" | "UTILITY";
  language: "en_US" | "hi";
  industry: keyof typeof STARTER_INDUSTRIES;
  body: string;
  samples: Record<string, string>;
  footer?: string;
  quickReplies?: readonly string[];
}

export const STARTER_INDUSTRIES = {
  general: "General",
  ecommerce: "Ecommerce",
  salon: "Salon & spa",
  clinic: "Clinic",
  education: "Education",
  restaurant: "Restaurant",
};

export const TEMPLATE_STARTERS: readonly TemplateStarter[] = [
  {
    id: "order-confirmation",
    title: "Order confirmation",
    name: "order_confirmation",
    category: "UTILITY",
    language: "en_US",
    industry: "ecommerce",
    body: "Hi {{1}}, we received your order {{2}}. We'll send another update when it ships.",
    samples: { 1: "Asha", 2: "#1042" },
  },
  {
    id: "appointment-reminder",
    title: "Appointment reminder",
    name: "appointment_reminder",
    category: "UTILITY",
    language: "en_US",
    industry: "salon",
    body: "Hi {{1}}, this is a reminder for your {{2}} appointment on {{3}}. Please let us know if you need a different time.",
    samples: { 1: "Asha", 2: "hair consultation", 3: "14 November at 11:30 AM" },
    quickReplies: ["Confirm", "Reschedule"],
  },
  {
    id: "appointment-reminder-hi",
    title: "अपॉइंटमेंट की याद दिलाएँ",
    name: "appointment_reminder_hi",
    category: "UTILITY",
    language: "hi",
    industry: "salon",
    body: "नमस्ते {{1}}, आपकी {{2}} की अपॉइंटमेंट {{3}} है। अगर आपको समय बदलना है, तो हमें बताएं।",
    samples: { 1: "आशा", 2: "हेयर कंसल्टेशन", 3: "14 नवंबर, सुबह 11:30 बजे" },
    quickReplies: ["पुष्टि करें", "समय बदलें"],
  },
  {
    id: "payment-receipt",
    title: "Payment receipt",
    name: "payment_receipt",
    category: "UTILITY",
    language: "en_US",
    industry: "general",
    body: "Thanks, {{1}}. We received your payment of {{2}} for invoice {{3}}. Keep this message for your records.",
    samples: { 1: "Asha", 2: "₹1,250", 3: "INV-1042" },
  },
  {
    id: "new-collection",
    title: "New collection",
    name: "new_collection_announcement",
    category: "MARKETING",
    language: "en_US",
    industry: "ecommerce",
    body: "Hi {{1}}, our {{2}} collection is now available. Reply if you'd like to see what's new.",
    samples: { 1: "Asha", 2: "festive wear" },
    footer: "Reply STOP to unsubscribe.",
  },
  {
    id: "diwali",
    title: "Diwali marketing offer",
    name: "diwali_festive_offer",
    category: "MARKETING",
    language: "en_US",
    industry: "general",
    body: "Hi {{1}}, wishing you a joyful Diwali! 🪔\n\nOur festive offer is {{2}}.\nOffer details and terms are {{3}}.\n\nReply to learn more.",
    samples: { 1: "Asha", 2: "Festive collection offer", 3: "On selected items. Ask us for availability and full terms." },
    footer: "Reply STOP to unsubscribe.",
  },
  {
    id: "clinic-visit",
    title: "Clinic visit confirmation",
    name: "clinic_visit_confirmation",
    category: "UTILITY",
    language: "en_US",
    industry: "clinic",
    body: "Hi {{1}}, your visit is confirmed for {{2}}. Please bring your appointment confirmation. Reply if you need help with your booking.",
    samples: { 1: "Asha", 2: "Friday at 10 AM" },
    quickReplies: ["Confirm", "Need help"],
  },
  {
    id: "class-registration",
    title: "Class registration confirmation",
    name: "class_registration_confirmation",
    category: "UTILITY",
    language: "en_US",
    industry: "education",
    body: "Hi {{1}}, your registration for {{2}} is confirmed. Your first session is {{3}}. Keep this message for check-in.",
    samples: { 1: "Asha", 2: "Photography basics", 3: "Saturday at 9 AM" },
  },
  {
    id: "table-booking",
    title: "Table reservation confirmation",
    name: "table_reservation_confirmation",
    category: "UTILITY",
    language: "en_US",
    industry: "restaurant",
    body: "Hi {{1}}, we reserved a table for {{2}} at {{3}}. Let us know if your plans change.",
    samples: { 1: "Asha", 2: "four guests", 3: "7 PM on Saturday" },
    quickReplies: ["Confirm", "Change booking"],
  },
];

export const STARTER_LANGUAGES: Record<TemplateStarter["language"], string> = {
  en_US: "English (US)",
  hi: "Hindi",
};
