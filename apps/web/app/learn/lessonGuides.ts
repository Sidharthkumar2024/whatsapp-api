import type { Guide } from "./guides";

// Short guides that go with the lesson films. The steps match what each film says.
export const LESSON_GUIDES = [
  {
    id: "support-agent", title: "Work as a support agent", summary: "See your queue, open your chats and reply as a support agent.",
    keywords: "agent support queue my queue available away reply chat", level: "beginner", tutorial: true,
    steps: [
      "My Queue shows how many chats are open, and who has waited longest.",
      "Open the inbox. You see the chats your admin allows for your role.",
      "Pick a chat and reply. When it is finished, mark it as done.",
      "Set yourself to Available when you start work, and Away when you take a break.",
    ],
    links: [{ label: "Open My Queue", href: "/agent/home" }, { label: "Open Inbox", href: "/inbox" }],
    details: {
      prerequisites: ["Your sign-in from the invitation email."], roles: ["Agent"],
      stepTitles: ["Read your queue", "Open the inbox", "Reply and close", "Set your status"],
      checks: ["That is your day as an agent."], relatedGuideIds: ["team", "first-conversation"],
    },
  },
  {
    id: "contact-groups", title: "Make a contact group", summary: "Put customers in groups, so a campaign reaches only the right people.",
    keywords: "contact groups segment list audience vip", level: "beginner", tutorial: true,
    steps: [
      "Open Contact groups from the Audience menu. Each group shows how many people are in it.",
      "Make a group for each kind of customer, such as VIP, wholesale or new leads.",
      "When you create a campaign, choose Saved contact group, and only those people get it.",
    ],
    links: [{ label: "Open Contact groups", href: "/contact-groups" }],
    details: {
      prerequisites: ["Contacts already added or imported."], roles: ["Business administrator"],
      stepTitles: ["Open Contact groups", "Name each group clearly", "Use the group in a campaign"],
      checks: ["Small, clear groups give better replies."], relatedGuideIds: ["contacts-and-audience", "campaigns"],
    },
  },
  {
    id: "templates", title: "Create a WhatsApp template", summary: "Write a WhatsApp template, send it to Meta and check the result.",
    keywords: "template approval meta marketing utility sync review", level: "beginner", tutorial: true,
    steps: [
      "You need a template when you write to a customer first. Give it a short name, with small letters.",
      "Choose Marketing for offers, and Utility for order updates.",
      "Press Continue, write the message, and add a picture or buttons. The phone shows how it will look.",
      "Send it to Meta. The review is often quick, but it can take a day. Press Sync with Meta to see the result.",
    ],
    links: [{ label: "Create a template", href: "/templates/create" }, { label: "Open Templates", href: "/templates" }],
    details: {
      prerequisites: ["A connected WhatsApp number."], roles: ["Business administrator"],
      stepTitles: ["Name the template", "Choose the category", "Write the message", "Send it for review"],
      checks: ["When it says Approved, you can use it in a campaign."], relatedGuideIds: ["campaigns", "meta-whatsapp-connect"],
    },
  },
  {
    id: "ai-receptionist", title: "Turn on the AI receptionist", summary: "Let AI answer new messages, book visits and ask for reviews.",
    keywords: "ai receptionist auto answer booking review", level: "beginner", tutorial: true,
    steps: [
      "It answers new messages, books visits, and asks for a review after the visit.",
      "Switch each job on or off.",
      "Add your review link and a greeting, then save.",
      "Before you turn it on, add your services in Appointments and your answers in the knowledge base.",
    ],
    links: [{ label: "Open AI receptionist", href: "/ai-receptionist" }],
    details: {
      prerequisites: ["Services in Appointments and answers in the knowledge base.", "An AI provider for your account."], roles: ["Business administrator"],
      stepTitles: ["See what it does", "Choose its jobs", "Add your review link and greeting", "Prepare before you turn it on"],
      checks: ["Your team can take over any chat at any time."], relatedGuideIds: ["bookings", "knowledge-base"],
    },
  },
  {
    id: "vani", title: "Ask Vani, your assistant", summary: "Ask Vani about your work and let it prepare drafts for you.",
    keywords: "vani assistant voice ask hindi english draft call list", level: "beginner", tutorial: true,
    steps: [
      "Press Ask Vani on any page. You can speak or type, in English or Hindi.",
      "Ask who to call today, how a campaign did, or which chats are waiting.",
      "Vani shows you a draft before anything is sent. You always decide.",
    ],
    links: [{ label: "Open Home", href: "/dashboard" }],
    details: {
      prerequisites: ["Vani turned on for your account."], roles: ["Business administrator"],
      stepTitles: ["Open Vani", "Ask a question", "Check the draft"],
      checks: ["Try asking, who should I call today?"], relatedGuideIds: ["knowledge-base", "reports"],
    },
  },
  {
    id: "bookings", title: "Take bookings", summary: "Share a booking link and manage visits in one calendar.",
    keywords: "appointments booking calendar availability service link", level: "beginner", tutorial: true,
    steps: [
      "Press Availability to set your working days and hours.",
      "Press Booking links and share the link. Customers see only free times.",
      "To book for someone, press New appointment, choose the service and pick a time.",
      "See the week, confirm a visit or mark it done.",
    ],
    links: [{ label: "Open Appointments", href: "/appointments" }],
    details: {
      prerequisites: ["At least one service with a duration."], roles: ["Business administrator"],
      stepTitles: ["Set your hours", "Share your booking link", "Book for a customer", "Manage the week"],
      checks: ["Add a reminder, so fewer people miss their visit."], relatedGuideIds: ["auto-reminders", "ai-receptionist"],
    },
  },
  {
    id: "auto-reminders", title: "Set an automatic reminder", summary: "Send payment, visit and renewal reminders on their own.",
    keywords: "auto reminder payment due renewal appointment birthday recipe", level: "beginner", tutorial: true,
    steps: [
      "Press Start from a recipe.",
      "Choose one, such as payment due, visit tomorrow or a plan to renew.",
      "Pick the date field and an approved template, then turn it on.",
      "Reminders go only in your allowed hours, and stop when the customer acts.",
    ],
    links: [{ label: "Open Auto reminders", href: "/auto-reminders" }],
    details: {
      prerequisites: ["An approved template for the reminder.", "A date saved on your contacts."], roles: ["Business administrator"],
      stepTitles: ["Start from a recipe", "Choose the reminder", "Pick the date and template", "Check the sending hours"],
      checks: ["See every reminder that was sent in the Log."], relatedGuideIds: ["templates", "bookings"],
    },
  },
  {
    id: "drip-sequences", title: "Create a follow-up series", summary: "Send a planned series of messages over several days.",
    keywords: "drip sequence follow up series nurture welcome", level: "beginner", tutorial: true,
    steps: [
      "Press Create sequence and give it a name.",
      "Choose who enters it: a list you add, every new contact, or people who get a tag.",
      "Then add the steps. For example, a welcome today, and a tip after two days.",
    ],
    links: [{ label: "Open Drip sequences", href: "/drip-sequences" }],
    details: {
      prerequisites: ["Approved templates for each message."], roles: ["Business administrator"],
      stepTitles: ["Create the sequence", "Choose who enters it", "Add the steps"],
      checks: ["Test it with your own number before you turn it on."], relatedGuideIds: ["templates", "contact-groups"],
    },
  },
  {
    id: "lead-sources", title: "Bring in leads from portals", summary: "Bring enquiries from portals and forms straight into your contacts.",
    keywords: "lead source indiamart 99acres justdial portal enquiry webhook", level: "beginner", tutorial: true,
    steps: [
      "Press Add lead source, and choose where the leads come from.",
      "Nexadly gives you an address. Paste it in that portal, or send it to their support team.",
      "Every new enquiry becomes a contact. You can also send a first message and assign a person.",
    ],
    links: [{ label: "Open Lead sources", href: "/lead-sources" }],
    details: {
      prerequisites: ["An account on the portal that sends you leads."], roles: ["Business administrator"],
      stepTitles: ["Choose the source", "Connect the portal", "Follow up on each lead"],
      checks: ["Send one test enquiry to check it."], relatedGuideIds: ["sales-pipeline", "integrations"],
    },
  },
  {
    id: "reports", title: "Read your reports", summary: "Understand message, agent and campaign reports.",
    keywords: "reports analytics delivered read agent campaign clicks", level: "beginner", tutorial: true,
    steps: [
      "Analytics shows messages sent, delivered and read for the days you choose.",
      "The agent report shows each person's chats and reply time.",
      "The campaign report shows clicks and replies, so you know which offer worked.",
    ],
    links: [{ label: "Open Analytics", href: "/dashboard/analytics" }, { label: "Open agent report", href: "/reports/agents" }],
    details: {
      prerequisites: ["Some messages or campaigns already sent."], roles: ["Business administrator"],
      stepTitles: ["Read message activity", "Compare agents", "Compare campaigns"],
      checks: ["Check these once a week, and change one thing at a time."], relatedGuideIds: ["campaigns", "team"],
    },
  },
  {
    id: "support-ticket", title: "Raise a support ticket", summary: "Ask our support team for help and follow the reply.",
    keywords: "support ticket help raise complaint problem contact", level: "beginner", tutorial: true,
    steps: [
      "First search here. Many questions have an answer already.",
      "If you still need help, press New ticket.",
      "Write a short subject, choose how urgent it is, and explain what happened.",
      "Press Submit ticket. The reply comes on this page, and you can answer it here.",
      "Never write your password, a PIN or a token in a ticket.",
    ],
    links: [{ label: "Open Support", href: "/dashboard/support" }],
    details: {
      prerequisites: ["The page name and what you expected to happen."], roles: ["Business administrator"],
      stepTitles: ["Search first", "Open a new ticket", "Explain the problem", "Send it and follow the reply", "Keep secrets out"],
      checks: ["A clear message with the page name gets a faster answer."], relatedGuideIds: ["account", "meta-whatsapp-connect"],
    },
  },
  {
    id: "quick-replies", title: "Save quick replies", summary: "Save the answers your team types every day and reuse them in a chat.",
    keywords: "quick replies canned saved shortcut slash answer", level: "beginner", tutorial: true,
    steps: [
      "Open Quick replies and press New quick reply.",
      "Give it a short name, then write the full answer.",
      "In a chat, type a slash and the short name. The full answer appears, and you can change it before you send.",
      "Have a list already? Import brings it in, and Export saves a copy.",
    ],
    links: [{ label: "Open Quick replies", href: "/canned-replies" }],
    details: {
      prerequisites: ["A signed-in business account."], roles: ["Business administrator"],
      stepTitles: ["Open Quick replies", "Write the answer", "Use it in a chat", "Import or export"],
      checks: ["Start with your price, address and delivery answers."], relatedGuideIds: ["first-conversation", "greetings-and-away"],
    },
  },
  {
    id: "payment-links", title: "Take payments in a chat", summary: "Connect your own payment gateway and send payment links from a chat.",
    keywords: "payment gateway razorpay cashfree phonepe payu stripe upi link order paid", level: "beginner", tutorial: true,
    steps: [
      "Open Commerce, then Payments. Choose the gateway you already use, and press Connect.",
      "Use your own account. The customer pays you directly, and the money goes to your bank.",
      "After that, send a payment link from the inbox, or add a payment step to your chatbot.",
      "With the payment webhook connected, the order changes to paid by itself.",
    ],
    links: [{ label: "Open Payments", href: "/commerce/payments" }],
    details: {
      prerequisites: ["An account with Razorpay, Cashfree, PhonePe, PayU or Stripe."], roles: ["Business administrator"],
      stepTitles: ["Connect your gateway", "Use your own account", "Send a payment link", "Check the order"],
      checks: ["Try it once with a small amount."], relatedGuideIds: ["commerce", "chatbot-builder"],
    },
  },
  {
    id: "ai-apps", title: "Connect Claude or ChatGPT", summary: "Ask Claude or ChatGPT about your campaigns, contacts and chatbots.",
    keywords: "claude chatgpt mcp connector ai app", level: "beginner", tutorial: true,
    steps: [
      "Copy your connector address.",
      "In Claude or ChatGPT, open Settings, add a custom connector and paste the address.",
      "Sign in, and choose what the app may do. It never sees your chats or full phone numbers.",
      "Now ask it things like, how did my last three campaigns do?",
    ],
    links: [{ label: "Open AI apps", href: "/ai-apps" }],
    details: {
      prerequisites: ["A Claude or ChatGPT account that allows custom connectors."], roles: ["Business administrator"],
      stepTitles: ["Copy the address", "Add the connector", "Choose what it may do", "Ask a question"],
      checks: ["You can disconnect the app here at any time."], relatedGuideIds: ["vani", "api"],
    },
  },
  {
    id: "security", title: "Keep your account safe", summary: "Add a second step to your sign-in and review recent activity.",
    keywords: "security two factor 2fa otp password audit log trusted devices", level: "beginner", tutorial: true,
    steps: [
      "Open Security. Choose an authenticator app, or a code by email.",
      "Even if someone learns your password, they cannot sign in without the code.",
      "Below, see your trusted devices and recent sign-ins. Remove anything you do not know.",
      "The audit log shows who changed what in your account.",
    ],
    links: [{ label: "Open Security", href: "/security" }, { label: "Open Audit logs", href: "/audit-logs" }],
    details: {
      prerequisites: ["An authenticator app, or access to your work email."], roles: ["Every signed-in user"],
      stepTitles: ["Turn on a second step", "Know what it stops", "Review your devices", "Read the audit log"],
      checks: ["Ask every teammate to turn this on."], relatedGuideIds: ["team", "account"],
    },
  },
  {
    id: "safe-sending", title: "Check a message before sending", summary: "Check a message for risky words and claims before it goes out.",
    keywords: "compliance firewall opt out stop quality spam check", level: "beginner", tutorial: true,
    steps: [
      "Paste your message here and press Run check. It looks for words and claims that can cause trouble.",
      "Manual only records the result. Assisted asks you to approve a doubtful message. Autopilot sends only what passes.",
      "Recent checks show the result and the reason.",
      "People who reply Stop are left out of your campaigns.",
    ],
    links: [{ label: "Open Compliance", href: "/compliance" }],
    details: {
      prerequisites: ["The message you plan to send."], roles: ["Business administrator"],
      stepTitles: ["Run a check", "Choose a mode", "Read the result", "Respect opt-outs"],
      checks: ["Fewer complaints keep your number's quality high."], relatedGuideIds: ["campaigns", "templates"],
    },
  },
  {
    id: "partner-customers", title: "Partner: add a customer", summary: "Create a customer account from your partner portal.",
    keywords: "partner reseller add customer account onboarding client", level: "beginner", tutorial: true,
    steps: [
      "Your dashboard shows your customers, and who needs help.",
      "Open Customers and press Add customer.",
      "Type the business, the admin's name and email, and choose a plan.",
      "The yearly account cost is taken from your included accounts first, then from your partner wallet.",
      "The customer then connects their own WhatsApp number, and pays Meta directly.",
    ],
    links: [{ label: "Open Customers", href: "/partner/customers" }],
    details: {
      prerequisites: ["An active partner account.", "An included account or enough partner wallet balance."], roles: ["Partner"],
      stepTitles: ["Read your dashboard", "Open the customer form", "Fill in the details", "Check the account cost", "Let the customer connect WhatsApp"],
      checks: ["You can open their account from this page to help them."], relatedGuideIds: ["partner-pricing", "partner-support"],
    },
  },
  {
    id: "partner-pricing", title: "Partner: set your prices", summary: "Set the price your customers pay and take payments yourself.",
    keywords: "partner pricing retail price margin profit gateway wholesale", level: "beginner", tutorial: true,
    steps: [
      "Partner plan shows your tier, your cost for each account and how many are included.",
      "Open Customer pricing. The top shows what you pay us.",
      "Below, write your own name and price for each plan, then publish it.",
      "To take payments online, connect your own gateway in Payment gateways.",
    ],
    links: [{ label: "Open Customer pricing", href: "/partner/pricing" }, { label: "Open Payment gateways", href: "/partner/payment-gateways" }],
    details: {
      prerequisites: ["An active partner account.", "Your own payment gateway for online payments."], roles: ["Partner"],
      stepTitles: ["Check your partner plan", "See your cost", "Publish your price", "Connect your gateway"],
      checks: ["The difference is your profit."], relatedGuideIds: ["partner-customers", "white-label"],
    },
  },
  {
    id: "partner-support", title: "Partner: answer customer tickets", summary: "Answer the support tickets your customers raise.",
    keywords: "partner support tickets reply internal note status", level: "beginner", tutorial: true,
    steps: [
      "Open Support tickets. New ones are at the top, with the customer's name.",
      "Open a ticket, read it, and write your answer.",
      "Tick Internal note to leave a message only your team can see.",
      "Change the status when it is solved. If you need our help, contact platform support from Help and Support.",
    ],
    links: [{ label: "Open Support tickets", href: "/partner/tickets" }],
    details: {
      prerequisites: ["An active partner account."], roles: ["Partner"],
      stepTitles: ["Find new tickets", "Write your answer", "Leave an internal note", "Update the status"],
      checks: ["Quick answers keep customers with you."], relatedGuideIds: ["partner-customers", "white-label"],
    },
  },
  {
    id: "white-label", title: "White label: use your own brand", summary: "Put your logo, colours and support contacts on the customer portal.",
    keywords: "white label brand logo colour portal domain partner", level: "beginner", tutorial: true,
    steps: [
      "Open White-label setup. Add your logo and choose your colours. The preview changes as you type.",
      "Next, write your brand name and the address your customers will use, such as app dot your domain.",
      "Press Set up white label. You get the DNS records to add where you bought the domain.",
      "Then add your support email, phone and sign-in words, so customers see only your brand.",
    ],
    links: [{ label: "Open White-label setup", href: "/partner/whitelabel" }],
    details: {
      prerequisites: ["A white-label partner plan.", "Your logo as a web link, and a domain you own."], roles: ["White-label partner"],
      stepTitles: ["Add your brand", "Name your portal", "Get the DNS records", "Add your support contacts"],
      checks: ["Your brand is ready. Next, check the domain."], relatedGuideIds: ["white-label-domain", "partner-pricing"],
    },
  },
  {
    id: "white-label-domain", title: "White label: connect your domain", summary: "Add the DNS records that connect your own domain.",
    keywords: "white label domain dns cname txt ssl cloudflare godaddy", level: "beginner", tutorial: true,
    steps: [
      "Type the address for your customer portal, and press Generate DNS records.",
      "You get two records: a CNAME, which points your address to us, and a TXT, which proves it is yours.",
      "Copy both to your domain company, such as GoDaddy or Cloudflare. In Cloudflare, keep the CNAME as DNS only.",
      "We check again by ourselves. It can take a few minutes, or up to a day. The lock, called SSL, is added for you.",
    ],
    links: [{ label: "Open Domains", href: "/domains" }],
    details: {
      prerequisites: ["A white-label partner plan.", "Access to the DNS settings of your domain."], roles: ["White-label partner"],
      stepTitles: ["Add your domain", "Understand the two records", "Copy them to your domain company", "Wait for the check"],
      checks: ["When it says Live, share the address with your customers."], relatedGuideIds: ["white-label", "partner-customers"],
    },
  },
] as const satisfies readonly Guide[];
