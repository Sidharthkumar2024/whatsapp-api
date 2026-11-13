// Starter forms for WhatsApp Forms (ADR-076). Our own wording; each is an
// editable draft once created. Kept here so a test can check them against
// the server's limits.

export type StarterQuestionType =
  | "SHORT_ANSWER" | "PARAGRAPH" | "MULTIPLE_CHOICE" | "CHECKBOXES" | "DROPDOWN" | "DATE"
  | "NUMBER" | "EMAIL" | "PHONE" | "PASSWORD" | "CAPTION";

export interface StarterQuestion {
  type: StarterQuestionType;
  label: string;
  required: boolean;
  options?: string[];
}

export interface StarterScreen {
  id: string;
  title: string;
  buttonLabel?: string;
  questions: StarterQuestion[];
}

export interface FormStarter {
  label: string;
  summary: string;
  name: string;
  description?: string;
  questions?: StarterQuestion[];
  screens?: StarterScreen[];
}

export const FORM_STARTER_CATEGORIES = ["Sales", "Appointments & events", "Support & feedback", "Commerce"] as const;
type FormStarterCategory = (typeof FORM_STARTER_CATEGORIES)[number];

export const BLANK_FORM_STARTER: FormStarter = { label: "Blank form", summary: "", name: "Untitled form", questions: [] };

export const FORM_STARTERS: Array<FormStarter & { category: FormStarterCategory }> = [
  {
    label: "Appointment request",
    category: "Appointments & events",
    summary: "Ask customers when they would like to visit.",
    name: "Appointment request",
    description: "Tell us what you would like to book. Our team will confirm availability.",
    screens: [
      {
        id: "APPOINTMENT", title: "Appointment details", questions: [
          { type: "SHORT_ANSWER", label: "Your name", required: true },
          { type: "SHORT_ANSWER", label: "Service", required: true },
        ],
      },
      {
        id: "VISIT_TIME", title: "Choose a time", buttonLabel: "Request appointment", questions: [
          { type: "DATE", label: "Preferred date", required: true },
          { type: "DROPDOWN", label: "Preferred time", required: false, options: ["Morning", "Afternoon", "Evening"] },
        ],
      },
    ],
  },
  {
    label: "Customer feedback",
    category: "Support & feedback",
    summary: "Collect a rating and an optional comment.",
    name: "Customer feedback",
    description: "Tell us how we did and what we could improve.",
    questions: [
      { type: "MULTIPLE_CHOICE", label: "Overall rating", required: true, options: ["Excellent", "Good", "Fair", "Poor"] },
      { type: "PARAGRAPH", label: "Your feedback", required: false },
    ],
  },
  {
    label: "Lead enquiry",
    category: "Sales",
    summary: "Capture a potential customer’s contact details and enquiry.",
    name: "Lead enquiry",
    description: "Tell us what you need so our team can follow up.",
    questions: [
      { type: "SHORT_ANSWER", label: "Your name", required: true },
      { type: "EMAIL", label: "Email address", required: false },
      { type: "PARAGRAPH", label: "Your enquiry", required: true },
    ],
  },
  {
    label: "Event registration",
    category: "Appointments & events",
    summary: "Sign people up for an event, class or webinar.",
    name: "Event registration",
    description: "Reserve your place. We will send the details before the day.",
    questions: [
      { type: "SHORT_ANSWER", label: "Full name", required: true },
      { type: "EMAIL", label: "Email address", required: true },
      { type: "NUMBER", label: "Number of people", required: true },
      { type: "DROPDOWN", label: "How did you hear about us?", required: false, options: ["Friend or family", "Social media", "Search", "Advertisement", "Other"] },
    ],
  },
  {
    label: "Quote request",
    category: "Sales",
    summary: "Gather what a customer needs before you send a price.",
    name: "Quote request",
    description: "Share a few details and we will reply with a quote.",
    screens: [
      {
        id: "REQUIREMENTS", title: "What you need", questions: [
          { type: "SHORT_ANSWER", label: "Product or service", required: true },
          { type: "NUMBER", label: "Quantity", required: false },
          { type: "PARAGRAPH", label: "Anything else we should know?", required: false },
        ],
      },
      {
        id: "CONTACT", title: "Your details", buttonLabel: "Request quote", questions: [
          { type: "SHORT_ANSWER", label: "Your name", required: true },
          { type: "SHORT_ANSWER", label: "Company", required: false },
          { type: "MULTIPLE_CHOICE", label: "When do you need it?", required: true, options: ["This week", "This month", "Just exploring"] },
        ],
      },
    ],
  },
  {
    label: "Order form",
    category: "Commerce",
    summary: "Take a simple order with delivery details.",
    name: "Order form",
    description: "Tell us what you would like and where to deliver it.",
    screens: [
      {
        id: "ORDER", title: "Your order", questions: [
          { type: "SHORT_ANSWER", label: "Item", required: true },
          { type: "NUMBER", label: "Quantity", required: true },
          { type: "PARAGRAPH", label: "Notes for this order", required: false },
        ],
      },
      {
        id: "DELIVERY", title: "Delivery", buttonLabel: "Place order", questions: [
          { type: "SHORT_ANSWER", label: "Full name", required: true },
          { type: "PARAGRAPH", label: "Delivery address", required: true },
          { type: "MULTIPLE_CHOICE", label: "Payment", required: true, options: ["Pay online", "Cash on delivery"] },
        ],
      },
    ],
  },
  {
    label: "Customer survey",
    category: "Support & feedback",
    summary: "A short multi-step survey about your service.",
    name: "Customer survey",
    description: "It takes about a minute. Thank you for helping us improve.",
    screens: [
      {
        id: "EXPERIENCE", title: "Your experience", questions: [
          { type: "MULTIPLE_CHOICE", label: "How easy was it to get help?", required: true, options: ["Very easy", "Easy", "Difficult", "Very difficult"] },
          { type: "CHECKBOXES", label: "What did you use?", required: false, options: ["WhatsApp chat", "Website", "Phone call", "In person"] },
        ],
      },
      {
        id: "IMPROVE", title: "Help us improve", buttonLabel: "Send answers", questions: [
          { type: "PARAGRAPH", label: "What should we do better?", required: false },
          { type: "MULTIPLE_CHOICE", label: "May we contact you about your answers?", required: true, options: ["Yes", "No"] },
        ],
      },
    ],
  },
  {
    label: "Recommend score",
    category: "Support & feedback",
    summary: "Ask how likely customers are to recommend you, from 0 to 10.",
    name: "Recommend score",
    description: "One quick question about your experience with us.",
    questions: [
      { type: "DROPDOWN", label: "How likely are you to recommend us to a friend? (0 = not at all, 10 = very likely)", required: true, options: ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"] },
      { type: "PARAGRAPH", label: "What is the main reason for your score?", required: false },
    ],
  },
  {
    label: "Callback request",
    category: "Sales",
    summary: "Let customers ask for a phone call at a good time.",
    name: "Callback request",
    description: "Leave your number and a good time, and we will call you.",
    questions: [
      { type: "SHORT_ANSWER", label: "Your name", required: true },
      { type: "PHONE", label: "Number to call", required: true },
      { type: "DROPDOWN", label: "Best time to call", required: true, options: ["Morning", "Afternoon", "Evening"] },
      { type: "SHORT_ANSWER", label: "What is it about?", required: false },
    ],
  },
  {
    label: "Support request",
    category: "Support & feedback",
    summary: "Collect the details your team needs to solve a problem.",
    name: "Support request",
    description: "Describe the problem and we will get back to you.",
    questions: [
      { type: "DROPDOWN", label: "Topic", required: true, options: ["Order or delivery", "Payment or billing", "Account", "Product question", "Something else"] },
      { type: "SHORT_ANSWER", label: "Order or reference number", required: false },
      { type: "PARAGRAPH", label: "What happened?", required: true },
      { type: "MULTIPLE_CHOICE", label: "How urgent is it?", required: true, options: ["Urgent", "Soon", "Whenever you can"] },
    ],
  },
  {
    label: "Order enquiry",
    category: "Commerce",
    summary: "Collect an order reference and the customer’s question.",
    name: "Order enquiry",
    description: "Tell us which order you need help with and what you would like to know.",
    questions: [
      { type: "SHORT_ANSWER", label: "Order or invoice number", required: true },
      { type: "DROPDOWN", label: "What do you need help with?", required: true, options: ["Order status", "Delivery", "Payment", "Something else"] },
      { type: "PARAGRAPH", label: "Your question", required: true },
    ],
  },
  {
    label: "Shopify order enquiry",
    category: "Commerce",
    summary: "Collect the order number and question before the store team replies.",
    name: "Shopify order enquiry",
    description: "Share the order number from your confirmation so we can look it up.",
    questions: [
      { type: "SHORT_ANSWER", label: "Order number", required: true },
      { type: "EMAIL", label: "Email used for the order", required: false },
      { type: "DROPDOWN", label: "What do you need help with?", required: true, options: ["Tracking", "Delivery address", "Missing item", "Something else"] },
      { type: "PARAGRAPH", label: "Any extra details?", required: false },
    ],
  },
  {
    label: "Return or exchange",
    category: "Commerce",
    summary: "Capture order references and item details for review.",
    name: "Return or exchange request",
    description: "Send your request to the store team for review.",
    screens: [
      { id: "ORDER_DETAILS", title: "Order details", questions: [
        { type: "SHORT_ANSWER", label: "Order number", required: true },
        { type: "SHORT_ANSWER", label: "Item to return or exchange", required: true },
      ] },
      { id: "RETURN_REQUEST", title: "Your request", buttonLabel: "Send request", questions: [
        { type: "MULTIPLE_CHOICE", label: "What would you prefer?", required: true, options: ["Return", "Exchange"] },
        { type: "PARAGRAPH", label: "Reason for the request", required: true },
      ] },
    ],
  },
  {
    label: "Product availability",
    category: "Commerce",
    summary: "Collect the product and variant a shopper is looking for.",
    name: "Product availability enquiry",
    questions: [
      { type: "SHORT_ANSWER", label: "Product name", required: true },
      { type: "SHORT_ANSWER", label: "Size, colour or variant", required: false },
      { type: "NUMBER", label: "Quantity needed", required: false },
    ],
  },
];
