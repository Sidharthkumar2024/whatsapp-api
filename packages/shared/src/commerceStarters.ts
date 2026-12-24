export const COMMERCE_STARTER_PROVIDERS = ["shopify", "woocommerce", "shiprocket", "chairmanage_salon", "chairmanage_restaurant"] as const;
export type CommerceStarterProvider = (typeof COMMERCE_STARTER_PROVIDERS)[number];
export type CommerceStarterKind = "template" | "chatbot" | "form";

export const COMMERCE_STARTER_PROVIDER_NAMES: Record<CommerceStarterProvider, string> = {
  shopify: "Shopify",
  woocommerce: "WooCommerce",
  shiprocket: "Shiprocket",
  chairmanage_salon: "Chair Manage Salon",
  chairmanage_restaurant: "Chair Manage Restaurant & Café",
};

interface Starter<K extends CommerceStarterKind> {
  id: string;
  provider: CommerceStarterProvider;
  kind: K;
  title: string;
  description: string;
}

export interface CommerceTemplateStarter extends Starter<"template"> {
  draft: {
    name: string;
    language: "en_US";
    category: "UTILITY" | "MARKETING";
    bodyText: string;
    samples: { body: string[] };
    footerText?: string;
  };
}

export type CommerceChatbotTrigger =
  | "keyword"
  | "shopify_order_created"
  | "shopify_order_paid"
  | "shopify_order_fulfilled"
  | "shopify_payment_failed"
  | "woo_order_created"
  | "woo_order_completed"
  | "woo_order_cancelled"
  | "shopify_order_cancelled"
  | "cod_order_created"
  | "shiprocket_shipment_status";

interface CommerceChatbotNode {
  id: string;
  type: "START" | "END" | "NOTIFY_AGENT" | "SEND_TEMPLATE" | "ASK_QUESTION" | "ADD_NOTE" | "MESSAGE";
  config: Record<string, unknown>;
  next?: string;
  branches?: Record<string, string>;
  isEntry?: boolean;
}

export interface CommerceChatbotStarter extends Starter<"chatbot"> {
  draft: {
    name: string;
    description: string;
    trigger: CommerceChatbotTrigger;
    triggerKeywords: string[];
    nodes: CommerceChatbotNode[];
  };
}

export interface CommerceFormQuestion {
  type: "SHORT_ANSWER" | "PARAGRAPH" | "NUMBER" | "DROPDOWN" | "MULTIPLE_CHOICE" | "EMAIL" | "PHONE";
  label: string;
  required: boolean;
  options?: string[];
}

export interface CommerceFormStarter extends Starter<"form"> {
  draft: { name: string; description: string; questions: CommerceFormQuestion[] };
}

export type CommerceStarter = CommerceTemplateStarter | CommerceChatbotStarter | CommerceFormStarter;

type StarterDetails<T> = T & { slug: string; label: string; description: string };

function template(provider: CommerceStarterProvider, input: StarterDetails<{
  body: string; examples: string[]; marketing?: boolean;
}>): CommerceTemplateStarter {
  return {
    id: `${provider}-template-${input.slug}`,
    kind: "template",
    provider,
    title: input.label,
    description: input.description,
    draft: {
      name: `${provider}_${input.slug.replace(/-/g, "_")}`,
      language: "en_US",
      category: input.marketing ? "MARKETING" : "UTILITY",
      bodyText: input.body,
      samples: { body: input.examples },
      ...(input.marketing && { footerText: "Reply STOP to opt out." }),
    },
  };
}

function chatbot(provider: CommerceStarterProvider, input: StarterDetails<{
  trigger: CommerceChatbotTrigger; keywords?: string[]; steps: CommerceChatbotNode[];
}>): CommerceChatbotStarter {
  const name = `${COMMERCE_STARTER_PROVIDER_NAMES[provider]} ${input.label}`;
  return {
    id: `${provider}-chatbot-${input.slug}`,
    kind: "chatbot",
    provider,
    title: input.label,
    description: input.description,
    draft: {
      name,
      description: input.description,
      trigger: input.trigger,
      triggerKeywords: input.keywords ?? [],
      nodes: [
        { id: "start", type: "START", config: {}, isEntry: true, next: input.steps[0].id },
        ...input.steps,
        { id: "end", type: "END", config: {} },
      ],
    },
  };
}

function notifyTeam(title: string, body: string, next = "end"): CommerceChatbotNode {
  return { id: "notify", type: "NOTIFY_AGENT", config: { title, body }, next };
}

function supportIntake(provider: CommerceStarterProvider, input: StarterDetails<{
  keywords: string[]; question: string; subject: string;
}>): CommerceChatbotStarter {
  const name = COMMERCE_STARTER_PROVIDER_NAMES[provider];
  return chatbot(provider, {
    ...input,
    trigger: "keyword",
    steps: [
      { id: "reference", type: "ASK_QUESTION", config: {
        question: input.question, saveAs: "reference", answerType: "text", minLength: 3, maxLength: 80,
        retries: 1, timeoutSeconds: 3600,
      }, branches: { answered: "note", gave_up: "notify", timeout: "end" } },
      { id: "note", type: "ADD_NOTE", config: { text: `${name} ${input.subject}: {{reference}}` }, next: "notify" },
      notifyTeam(`${name} ${input.subject}`, "Review the customer’s message and reference in the conversation.", "acknowledge"),
      { id: "acknowledge", type: "MESSAGE", config: { text: "Thanks. Our team will review this chat and reply here." }, next: "end" },
    ],
  });
}

function form(provider: CommerceStarterProvider, input: StarterDetails<{
  introduction: string; questions: CommerceFormQuestion[];
}>): CommerceFormStarter {
  return {
    id: `${provider}-form-${input.slug}`,
    kind: "form",
    provider,
    title: input.label,
    description: input.description,
    draft: {
      name: `${COMMERCE_STARTER_PROVIDER_NAMES[provider]} ${input.label.replace(/^[A-Z]/, (letter) => letter.toLowerCase())}`,
      description: input.introduction,
      questions: input.questions,
    },
  };
}

const orderNumber = { type: "SHORT_ANSWER", label: "Order number", required: true } as const;
const trackingNumber = { type: "SHORT_ANSWER", label: "Tracking number (AWB)", required: true } as const;
const reason = { type: "PARAGRAPH", label: "Reason for return", required: true } as const;
const details = { type: "PARAGRAPH", label: "Additional details", required: false } as const;

const shopifyFulfillment = template("shopify", {
  slug: "fulfillment-update", label: "Fulfillment update", description: "Tell the buyer that the store marked the order fulfilled.",
  body: "Good news, we’ve marked order {{1}} as fulfilled. Open your order confirmation for the latest delivery information, or reply here if you need help.",
  examples: ["#1042"],
});

const shopifyPaymentFailed = template("shopify", {
  slug: "payment-failed", label: "Payment could not be completed", description: "Help a buyer safely check a failed order payment.",
  body: "We couldn’t confirm payment for order {{1}}. Open the order page to check its status before trying again. Reply here if you need help.",
  examples: ["#1042"],
});

const COD_CONFIRMATION = {
  slug: "cod-confirmation", label: "Cash on delivery confirmation", description: "Ask the buyer to confirm a cash on delivery order before it ships.",
  body: "We’ve received your cash on delivery order {{1}}. Please reply CONFIRM so we can ship it, or CANCEL if you no longer want it.",
};
const COD_MESSAGE = { slug: "cod-order-message", label: "Cash on delivery check", description: "Send the matching approved template as soon as a cash on delivery order arrives.", trigger: "cod_order_created" } as const;
const shopifyCod = template("shopify", { ...COD_CONFIRMATION, examples: ["#1042"] });
const wooCod = template("woocommerce", { ...COD_CONFIRMATION, examples: ["WC-3024"] });

function sendOrderTemplate(starter: CommerceTemplateStarter, orderVariable: "orderName" | "orderNumber" = "orderName"): CommerceChatbotNode {
  return {
    id: "send", type: "SEND_TEMPLATE", config: {
      templateName: starter.draft.name,
      languageCode: starter.draft.language,
      bodyParams: [`{{${orderVariable}}}`],
    }, next: "end",
  };
}

const shopify: CommerceStarter[] = [
  template("shopify", {
    slug: "order-confirmation", label: "Order confirmation", description: "Confirm a newly placed order using its store reference.",
    body: "Thanks for shopping with us, {{1}}. We’ve received order {{2}} and will share another update when it is ready to ship.", examples: ["Asha", "#1042"],
  }),
  template("shopify", {
    slug: "payment-receipt", label: "Payment received", description: "Acknowledge the payment and share the order reference.",
    body: "Payment of {{1}} for order {{2}} has been received. Keep your order confirmation for your records.", examples: ["₹1,249", "#1042"],
  }),
  shopifyFulfillment,
  template("shopify", {
    slug: "abandoned-checkout", label: "Abandoned checkout reminder", description: "Use in the Abandoned cart reminder with a verified checkout link and WhatsApp consent.",
    body: "Hi {{1}}, you can finish checking out using your saved link: {{2}}. Reply here if you have a question about your items.",
    examples: ["Asha", "https://store.example/checkouts/recover"], marketing: true,
  }),
  shopifyPaymentFailed,
  template("shopify", {
    slug: "order-cancelled", label: "Order cancellation", description: "Confirm cancellation with an order reference and a support path.",
    body: "Order {{1}} has been cancelled. If you already paid, check your order page for the refund status. Reply here if you have questions.", examples: ["#1042"],
  }),
  template("shopify", {
    slug: "return-received", label: "Return request received", description: "Acknowledge a return request and identify the order under review.",
    body: "We’ve received your return request for order {{1}}. We’ll review the item details and share the next steps by message.", examples: ["#1042"],
  }),
  chatbot("shopify", {
    slug: "new-order-notification", label: "New order notification", description: "Notify the team when the connected store sends a new order. This is an internal notification.",
    trigger: "shopify_order_created", steps: [notifyTeam("New Shopify order", "Order {{orderId}} is ready for review in the store.")],
  }),
  chatbot("shopify", {
    slug: "paid-order-notification", label: "Paid order notification", description: "Notify the team that a newly paid order is ready to process.",
    trigger: "shopify_order_paid", steps: [notifyTeam("Shopify order paid", "Shopify confirmed payment for order {{orderId}}.")],
  }),
  chatbot("shopify", {
    slug: "fulfillment-message", label: "Fulfillment message", description: "Send the matching approved template when Shopify reports fulfillment for a contact with WhatsApp consent.",
    trigger: "shopify_order_fulfilled", steps: [sendOrderTemplate(shopifyFulfillment)],
  }),
  shopifyCod,
  chatbot("shopify", { ...COD_MESSAGE, steps: [sendOrderTemplate(shopifyCod)] }),
  chatbot("shopify", {
    slug: "failed-payment-message", label: "Failed payment follow-up", description: "Send the matching approved template after a verified payment failure, for a contact with WhatsApp consent.",
    trigger: "shopify_payment_failed", steps: [sendOrderTemplate(shopifyPaymentFailed)],
  }),
  supportIntake("shopify", {
    slug: "order-support", label: "Order support", description: "Ask for the order number when a shopper messages “shopify order” and notify the team.",
    keywords: ["shopify order", "shopify order help"], question: "What is the order number from your confirmation email?", subject: "order support",
  }),
  form("shopify", {
    slug: "order-enquiry", label: "Order enquiry", description: "Collect the order number and question before the store team replies.",
    introduction: "Share the order number from your confirmation so we can look it up.",
    questions: [orderNumber, { type: "EMAIL", label: "Email used for the order", required: false },
      { type: "DROPDOWN", label: "What do you need help with?", required: true, options: ["Tracking", "Delivery address", "Missing item", "Something else"] },
      { type: "PARAGRAPH", label: "Any extra details?", required: false }],
  }),
  form("shopify", {
    slug: "checkout-help", label: "Checkout help", description: "Collect checkout problems without asking for payment credentials.",
    introduction: "Tell us where you got stuck. Please leave out payment details or security codes.",
    questions: [{ type: "DROPDOWN", label: "What went wrong?", required: true, options: ["Shipping options", "Payment error", "Discount code", "Something else"] },
      { type: "EMAIL", label: "Email entered at checkout", required: false }, details],
  }),
  form("shopify", {
    slug: "exchange-request", label: "Exchange request", description: "Capture which order item needs a different size, variant, or colour.",
    introduction: "Provide the original item and your preferred replacement so we can check availability.",
    questions: [orderNumber, { type: "SHORT_ANSWER", label: "Item and current variant", required: true },
      { type: "SHORT_ANSWER", label: "Preferred replacement", required: true }, details],
  }),
  form("shopify", {
    slug: "stock-request", label: "Stock enquiry", description: "Collect the exact product and size or variant a shopper wants.",
    introduction: "Tell us what you’re looking for and the team can check stock.",
    questions: [{ type: "SHORT_ANSWER", label: "Product name or SKU", required: true },
      { type: "SHORT_ANSWER", label: "Size, colour, or variant", required: false },
      { type: "NUMBER", label: "Quantity needed", required: false }],
  }),
];

const woocommerce: CommerceStarter[] = [
  template("woocommerce", {
    slug: "order-confirmation", label: "Order confirmation", description: "Acknowledge a new WooCommerce order.",
    body: "We’ve received order {{1}}. You can find your order details in your confirmation email. Reply here if you need to reach the store.", examples: ["WC-3024"],
  }),
  template("woocommerce", {
    slug: "payment-pending", label: "Pending payment", description: "Tell the buyer how to review an unpaid order.",
    body: "Payment is still pending for order {{1}}. Review your order on the store’s website if you want to complete it.", examples: ["WC-3024"],
  }),
  template("woocommerce", {
    slug: "order-completed", label: "Order marked complete", description: "Send the completed status without claiming the courier has delivered it.",
    body: "We’ve marked order {{1}} complete in the store. Check your order page for any delivery or collection details.", examples: ["WC-3024"],
  }),
  template("woocommerce", {
    slug: "shipping-tracking", label: "Shipping and tracking", description: "Share the courier tracking number from a confirmed dispatch.",
    body: "Order {{1}} has shipped. The courier tracking reference is {{2}}. Keep it handy if you need to ask about delivery.", examples: ["WC-3024", "AWB80342"],
  }),
  template("woocommerce", {
    slug: "checkout-reminder", label: "Abandoned checkout reminder", description: "Use with a verified external checkout event and WhatsApp consent.",
    body: "Hi {{1}}, your checkout is still open. You can pick up where you left off at {{2}}. Reply here for help with your order.",
    examples: ["Neel", "https://store.example/checkout/recovery"], marketing: true,
  }),
  template("woocommerce", {
    slug: "review-request", label: "Order review invitation", description: "Invite opted-in shoppers to review a completed order after fulfillment.",
    body: "Hi {{1}}, would you like to share feedback on order {{2}}? Reply with your experience and we’ll pass it to the store team.",
    examples: ["Neel", "WC-3024"], marketing: true,
  }),
  chatbot("woocommerce", {
    slug: "new-order-notification", label: "New order notification", description: "Notify the team when the WooCommerce order-created webhook arrives.",
    trigger: "woo_order_created", steps: [notifyTeam("New WooCommerce order", "Open order {{orderId}} in WooCommerce to review it.")],
  }),
  wooCod,
  chatbot("woocommerce", { ...COD_MESSAGE, steps: [sendOrderTemplate(wooCod, "orderNumber")] }),
  chatbot("woocommerce", {
    slug: "completed-order-notification", label: "Completed order notification", description: "Notify the team when the store marks an order completed.",
    trigger: "woo_order_completed", steps: [notifyTeam("WooCommerce order complete", "The store marked order {{orderId}} complete.")],
  }),
  supportIntake("woocommerce", {
    slug: "payment-support", label: "Payment support", description: "Collect the order reference when a customer asks for WooCommerce payment help.",
    keywords: ["woo payment help", "woocommerce payment"], question: "What is the order number? Please leave out card details and security codes.", subject: "payment help",
  }),
  supportIntake("woocommerce", {
    slug: "return-support", label: "Return support", description: "Collect the order reference and flag the conversation for return review.",
    keywords: ["woo return", "woocommerce return"], question: "Which order are you looking to return? Send just the order number for now.", subject: "return request",
  }),
  form("woocommerce", {
    slug: "return-request", label: "Return request", description: "Collect a WooCommerce order number and return details.",
    introduction: "Tell us what you would like to return so our team can review your request.",
    questions: [orderNumber, { type: "SHORT_ANSWER", label: "Item or SKU", required: true },
      { type: "NUMBER", label: "Quantity to return", required: true }, reason],
  }),
  form("woocommerce", {
    slug: "payment-help", label: "Payment help", description: "Give the store enough information to investigate a payment problem.",
    introduction: "Share the order and issue. Please leave out payment credentials and security codes.",
    questions: [orderNumber, { type: "DROPDOWN", label: "Payment issue", required: true, options: ["Charged twice", "Order unpaid", "Refund status", "Other"] }, details],
  }),
  form("woocommerce", {
    slug: "delivery-issue", label: "Delivery issue", description: "Collect information about late, missing, or damaged orders.",
    introduction: "Describe the delivery issue so we can check the store and courier records.",
    questions: [orderNumber, { type: "MULTIPLE_CHOICE", label: "Issue", required: true, options: ["Late", "Missing", "Damaged", "Wrong item"] },
      { type: "PARAGRAPH", label: "What happened?", required: true }],
  }),
  form("woocommerce", {
    slug: "order-feedback", label: "Order feedback", description: "Ask buyers to rate their experience and leave order-specific feedback.",
    introduction: "Tell us how your recent order went so we can improve.",
    questions: [orderNumber, { type: "DROPDOWN", label: "How was your order?", required: true, options: ["Excellent", "Good", "Fair", "Poor"] }, details],
  }),
];

const shiprocketStatus = template("shiprocket", {
  slug: "shipment-status", label: "Shipment status update", description: "Share the provider's actual status for a shipment explicitly linked to the customer's order and chat.",
  body: "Shipment {{1}} for order {{2}} is now {{3}}. Reply here if you need help with this delivery.",
  examples: ["AWB80342", "#1042", "Out for delivery"],
});

const shiprocket: CommerceStarter[] = [
  shiprocketStatus,
  chatbot("shiprocket", {
    slug: "shipment-status-message", label: "Shipment status message", description: "Send the approved status template for a verified shipment bound to an opted-in customer's order and WhatsApp chat. Publish only after binding shipments.",
    trigger: "shiprocket_shipment_status", steps: [{ id: "send", type: "SEND_TEMPLATE", config: {
      templateName: shiprocketStatus.draft.name, languageCode: shiprocketStatus.draft.language,
      bodyParams: ["{{shipmentAwb}}", "{{shipmentOrderId}}", "{{shipmentStatus}}"],
    }, next: "end" }],
  }),
  template("shiprocket", {
    slug: "shipment-dispatched", label: "Shipment dispatched", description: "Share the tracking number and a tracking link after dispatch.",
    body: "Your order {{1}} has left our warehouse. The tracking number is {{2}}. Follow the parcel using {{3}} or reply here for help.",
    examples: ["#1042", "AWB80342", "https://store.example/track/1042"],
  }),
  template("shiprocket", {
    slug: "out-for-delivery", label: "Out for delivery", description: "Tell a buyer when their parcel is with the delivery courier.",
    body: "The courier is out for delivery with order {{1}}. Keep your phone nearby in case the courier needs to reach you.", examples: ["#1042"],
  }),
  template("shiprocket", {
    slug: "delivered", label: "Parcel delivered", description: "Confirm the courier’s delivery status and offer a way to report an issue.",
    body: "The courier marked order {{1}} delivered. If you haven’t received it, reply with your tracking number so our team can check.", examples: ["#1042"],
  }),
  template("shiprocket", {
    slug: "delivery-attempt-failed", label: "Delivery attempt missed", description: "Invite the buyer to share instructions after a failed delivery attempt.",
    body: "The courier couldn’t complete delivery for order {{1}}. Reply with your tracking number {{2}} and any delivery instructions so we can review the next step.",
    examples: ["#1042", "AWB80342"],
  }),
  template("shiprocket", {
    slug: "return-to-origin", label: "Parcel returning to sender", description: "Explain a return-to-origin update without promising a refund or re-dispatch.",
    body: "The courier is returning shipment {{1}} for order {{2}} to us. Reply here if you would like help with the next steps for your order.",
    examples: ["AWB80342", "#1042"],
  }),
  template("shiprocket", {
    slug: "delivery-exception", label: "Delivery exception", description: "Share a verified exception or delay on a specific shipment.",
    body: "There is an update for shipment {{1}}: {{2}}. Reply here if you would like our team to check the latest courier information.",
    examples: ["AWB80342", "Delayed at the local courier hub"],
  }),
  supportIntake("shiprocket", {
    slug: "tracking-support", label: "Tracking support", description: "Ask for the AWB on a tracking enquiry and notify the team to look it up.",
    keywords: ["track shipment", "shiprocket tracking"], question: "What is the AWB or tracking number in your shipping message?", subject: "tracking enquiry",
  }),
  supportIntake("shiprocket", {
    slug: "delivery-retry", label: "Delivery retry support", description: "Flag a request for another delivery attempt so the team can review it.",
    keywords: ["retry delivery", "missed delivery"], question: "What is the AWB for the missed parcel? Our team will check the available delivery options.", subject: "missed delivery",
  }),
  supportIntake("shiprocket", {
    slug: "delivery-dispute", label: "Delivery dispute", description: "Flag a parcel marked delivered that the customer says they did not receive.",
    keywords: ["parcel not received", "shipment not received"], question: "Send the tracking number for the parcel that was marked delivered.", subject: "delivery dispute",
  }),
  form("shiprocket", {
    slug: "delivery-assistance", label: "Delivery assistance", description: "Collect a shipment tracking number and delivery instructions.",
    introduction: "Share your shipment details and our team will help with delivery.",
    questions: [trackingNumber, { type: "MULTIPLE_CHOICE", label: "What do you need?", required: true, options: ["Track delivery", "Request another delivery attempt", "Report a delivery issue"] }, details],
  }),
  form("shiprocket", {
    slug: "delivery-retry", label: "Delivery retry request", description: "Capture a request and instructions for the team to check with the courier.",
    introduction: "Tell us what the courier should know if another delivery attempt is available.",
    questions: [trackingNumber, { type: "PHONE", label: "Contact number for delivery", required: false },
      { type: "DROPDOWN", label: "Preferred time", required: false, options: ["Morning", "Afternoon", "Evening", "Any time"] },
      { type: "PARAGRAPH", label: "Delivery instructions", required: true }],
  }),
  form("shiprocket", {
    slug: "missing-parcel", label: "Missing parcel report", description: "Capture the AWB and details of a shipment the buyer cannot locate.",
    introduction: "Share the tracking reference and what happened so the team can review the delivery record.",
    questions: [trackingNumber, orderNumber, { type: "PARAGRAPH", label: "What happened?", required: true }],
  }),
  form("shiprocket", {
    slug: "damaged-shipment", label: "Damaged shipment report", description: "Log the parcel reference and the nature of the damage.",
    introduction: "Describe any damage to the parcel or the item so our team can investigate.",
    questions: [trackingNumber, { type: "MULTIPLE_CHOICE", label: "What was damaged?", required: true, options: ["Outer packaging", "Item", "Both"] },
      { type: "PARAGRAPH", label: "Describe the damage", required: true }],
  }),
];

const chairmanage_salon: CommerceStarter[] = [
  ...(["created", "confirmed", "reminder"] as const).map(event => template("chairmanage_salon", {
    slug: `booking-${event}`, label: `Customer booking ${event}`, description: "Twelve ordered Chair Manage customer appointment fields. Verify and map this template in Chair Manage before enabling its existing alert worker.",
    body: "{{1}} · {{2}}, {{3}}. Hello {{4}}. {{9}}: {{8}} with {{5}} on {{6}} at {{7}}. Estimated booking total {{10}}, available advance {{11}}, estimated remainder {{12}}. Reply here for help.",
    examples: ["Chair Manage", "Example Salon", "Main outlet", "Asha", "Assigned stylist", "15 December", "10:30 AM", "Haircut", event === "created" ? "Booking request received" : event === "confirmed" ? "Booking confirmed" : "Booking reminder", "INR 500", "INR 100", "INR 400"],
  })),
  template("chairmanage_salon", {
    slug: "staff-booking-update", label: "Assigned staff booking update", description: "Nine staff-safe fields. This draft excludes customer contact and financial details.",
    body: "{{1}} · {{2}}, {{3}}. {{9}} for {{4}}: {{8}} assigned to {{5}} on {{6}} at {{7}}. Check your Chair Manage workspace for the current booking.",
    examples: ["Chair Manage", "Example Salon", "Main outlet", "Asha", "Assigned stylist", "15 December", "10:30 AM", "Haircut", "Assigned booking update"],
  }),
  template("chairmanage_salon", {
    slug: "paid-receipt", label: "Paid invoice receipt", description: "Five ordered Chair Manage paid-receipt fields. Body-only; no PDF attachment. Source facts must confirm the paid invoice.",
    body: "{{1}} · {{2}}. Hello {{3}}. Invoice {{4}}: {{5}}. Reply here if you need help with this receipt.", examples: ["Chair Manage", "Example Salon", "Asha", "INV-1001", "Paid INR 500"],
  }),
  supportIntake("chairmanage_salon", { slug: "service-enquiry", label: "Service enquiry", description: "Collect a service enquiry and hand it to your team without inventing prices or availability.", keywords: ["salon services", "salon prices"], question: "Which service would you like to ask about? Our team will confirm the current price and availability.", subject: "service enquiry" }),
  supportIntake("chairmanage_salon", { slug: "booking-request", label: "Booking request", description: "Collect a requested service and preferred time. This does not create or confirm a Chair Manage booking.", keywords: ["salon booking", "book salon"], question: "Which service, preferred date and time would you like? Our team will check your Chair Manage booking options.", subject: "booking request" }),
  form("chairmanage_salon", { slug: "booking-request", label: "Booking request", description: "Draft intake for service, preferred time and contact details; staff confirm in Chair Manage.", introduction: "Send a booking request. A team member will confirm availability before your appointment is booked.", questions: [
    { type: "SHORT_ANSWER", label: "Your name", required: true }, { type: "SHORT_ANSWER", label: "Service requested", required: true },
    { type: "SHORT_ANSWER", label: "Preferred date and time", required: true }, { type: "PHONE", label: "Contact number", required: false },
  ] }),
  form("chairmanage_salon", { slug: "visit-feedback", label: "Visit feedback", description: "Collect private feedback for staff review; this does not post a public review.", introduction: "Tell our team about your visit.", questions: [
    { type: "SHORT_ANSWER", label: "Visit or invoice reference", required: false }, { type: "MULTIPLE_CHOICE", label: "How was your visit?", required: true, options: ["Good", "Okay", "I need help"] },
    { type: "PARAGRAPH", label: "Your feedback", required: true },
  ] }),
];

const chairmanage_restaurant: CommerceStarter[] = [
  template("chairmanage_restaurant", { slug: "paid-receipt", label: "Paid bill receipt", description: "Five Chair Manage paid-receipt fields for Restaurant/Café. Body-only; no PDF or second QR route.",
    body: "{{1}} · {{2}}. Hello {{3}}. Invoice {{4}}: {{5}}. Reply here if you need help with this receipt.", examples: ["Chair Manage", "Example Café", "Asha", "BILL-1001", "Paid INR 800"] }),
  template("chairmanage_restaurant", { slug: "order-update", label: "Order update", description: "Draft for a verified order reference and status. Installation does not connect an order-status worker.",
    body: "An update for order {{1}} from {{2}}: {{3}}. Reply here if you need help with this order.", examples: ["ORDER-1001", "Example Café", "Ready for collection"] }),
  template("chairmanage_restaurant", { slug: "reservation-update", label: "Reservation update", description: "Draft for staff-confirmed reservation information. Installation does not reserve a table.",
    body: "Hello {{1}}. Your reservation update from {{2}}: {{3}}. Reply here for help with this request.", examples: ["Asha", "Example Restaurant", "Confirmed for two guests on 15 December at 7 PM"] }),
  supportIntake("chairmanage_restaurant", { slug: "menu-enquiry", label: "Menu enquiry", description: "Collect a menu or dietary enquiry for staff. The chatbot does not invent menu prices or stock.", keywords: ["restaurant menu", "cafe menu"], question: "Which menu item or dietary requirement would you like us to check? Our team will confirm the current menu.", subject: "menu enquiry" }),
  supportIntake("chairmanage_restaurant", { slug: "order-enquiry", label: "Order enquiry", description: "Collect an order reference and hand it to staff without changing an order or accepting payment.", keywords: ["my food order", "restaurant order"], question: "What is your order reference and what would you like our team to check?", subject: "order enquiry" }),
  form("chairmanage_restaurant", { slug: "reservation-request", label: "Reservation request", description: "Draft request for staff to review. It does not allocate or confirm a table.", introduction: "Request a table. Our team will confirm availability separately.", questions: [
    { type: "SHORT_ANSWER", label: "Your name", required: true }, { type: "NUMBER", label: "Number of guests", required: true },
    { type: "SHORT_ANSWER", label: "Preferred date and time", required: true }, { type: "PARAGRAPH", label: "Additional requests", required: false },
  ] }),
  form("chairmanage_restaurant", { slug: "order-assistance", label: "Order assistance", description: "Collect an order reference and issue for the team to review.", introduction: "Share your order reference and the help you need.", questions: [
    { type: "SHORT_ANSWER", label: "Order reference", required: true }, { type: "PARAGRAPH", label: "How can we help?", required: true },
  ] }),
];

const catalog: Record<CommerceStarterProvider, CommerceStarter[]> = { shopify, woocommerce, shiprocket, chairmanage_salon, chairmanage_restaurant };

export function getCommerceStarterCatalog(provider: CommerceStarterProvider): CommerceStarter[] {
  return catalog[provider].slice();
}
