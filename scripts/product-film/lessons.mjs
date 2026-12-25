// Short how-to films for the Learn hub, one per task. Each lesson signs in as the
// person who does that task and uses the real screens of the sample shop.
export const PEOPLE = { owner: "riya@urbanloom.example", agent: "neha@urbanloom.example", partner: "kabir@brightdigital.example" };

export async function play(lesson, stage) {
  const { page, site, chapter, cut, settle, scene } = stage;
  chapter("Welcome");
  await lesson.intro(stage);
  if (lesson.person) await cut(async () => {
    await page.goto(`${site}/login`); await settle();
    await page.locator("input[type=email]").fill(PEOPLE[lesson.person]);
    await page.locator("input[type=password]").fill(process.env.TOUR_PASSWORD);
    await page.locator("button[type=submit]").click();
    await page.waitForURL((url) => !/login/.test(url.pathname), { timeout: 30000 }); await settle();
    await page.getByText("Keep default").click({ timeout: 2500 }).catch(() => undefined);
    await page.getByRole("button", { name: /dismiss|close notification/i }).first().click({ timeout: 800 }).catch(() => undefined);
    await page.goto(`${site}${lesson.start}`); await settle();
    await page.waitForTimeout(3500); // The sign-in message has gone by now.
  });
  else await cut(async () => { await page.goto(`${site}${lesson.start}`); await settle(); });
  await stage.spokenOut();
  chapter(lesson.label);
  await scene(lesson.id, () => lesson.run(stage));
  chapter("Start");
  await lesson.outro(stage);
}

export const LESSONS = [
  {
    id: "create-account", title: "Create your account", label: "Create an account", person: "", start: "/signup",
    intro: async ({ say }) => { await say("In this lesson, you create a Nexadly account."); },
    run: async ({ page, button, point, type, say, spokenOut }) => {
      await say("Type your name, your business, your work email and a password.");
      await type(page.locator("#signup-name"), "Riya Kapoor", 45); await type(page.locator("#signup-company"), "Urban Loom", 45);
      await type(page.locator("#signup-email"), "riya@urbanloom.example", 30); await type(page.locator("#signup-password"), "sample-password", 30);
      await say("Press Create account. We send a link to your email."); await point(button("Create account", page.locator("form"))); await spokenOut();
      await say("Open the link once, then sign in. If you do not see the email, check the spam folder.");
    },
    outro: async ({ say }) => { await say("Next, connect your WhatsApp number."); },
  },
  {
    id: "connect-whatsapp", title: "Connect your WhatsApp number", label: "Connect WhatsApp", person: "owner", start: "/whatsapp-settings", steps: "Connect WhatsApp with Meta",
    intro: async ({ say }) => { await say("In this lesson, you connect your WhatsApp number with Meta."); },
    run: async ({ button, point, say, spokenOut }) => {
      await say("Open WhatsApp setup from the Account menu. For a new number, press Connect now."); await button("Connect now").scrollIntoViewIfNeeded(); await point(button("Connect now")); await spokenOut();
      await say("Already using the WhatsApp Business app? Choose this button, and keep the app on your phone."); await point(button("Connect Business app number")); await spokenOut();
      await say("A Meta window opens. Sign in to Facebook, choose your business and number, and type the code Meta sends.", ["Sign in to Facebook", "Choose your business", "Choose your number", "Type Meta's code"]);
      await say("Nexadly registers the number for you. If you see Pending, press Register and enter your two-step PIN.", ["Number registered", "No keys to copy", "PIN only if asked"]);
      await say("Add a payment method in WhatsApp Manager. You pay Meta directly for messages.", ["Open WhatsApp Manager", "Add a payment method", "Pay Meta directly"]);
    },
    outro: async ({ say }) => { await say("Send a hello to your number, and see it in the inbox."); },
  },
  {
    id: "team-inbox", title: "Reply from the team inbox", label: "Team inbox", person: "owner", start: "/inbox",
    intro: async ({ say }) => { await say("In this lesson, you answer a customer from the team inbox."); },
    run: async ({ page, button, wait, click, type, moveTo, camera, say, spokenOut }) => {
      await say("All chats are on the left. The small mark shows if it came from WhatsApp, Instagram, Facebook or your website."); await wait(0.6); await moveTo(330, 330); await spokenOut();
      await say("Open a chat, type your answer and press Enter."); await click(page.getByText("Aarav Sharma").first()); await wait(0.6); camera(1.35, 0.75, 0.9);
      await type(page.getByPlaceholder("Type a message"), "Yes, medium is in stock. Shall I pack one?"); await page.keyboard.press("Enter"); await wait(1); camera(); await spokenOut();
      await say("Open contact details to give the chat to a teammate, add a label or plan a follow-up."); await click(page.getByText("Sneha Das").first()); await wait(0.6); await click(button("Contact details")); await wait(0.4); camera(1.3, 0.95, 0.4); await spokenOut(); camera();
      await say("On WhatsApp you can write freely for 24 hours after the customer's last message. After that, send an approved template.");
    },
    outro: async ({ say }) => { await say("Try it with a test chat from your own phone."); },
  },
  {
    id: "support-agent", title: "Work as a support agent", label: "Agent portal", person: "agent", start: "/agent/home",
    intro: async ({ say }) => { await say("This lesson is for support agents. You see your queue and answer your chats."); },
    run: async ({ page, settle, cut, wait, click, type, wheel, moveTo, say, spokenOut }) => {
      await say("My Queue shows how many chats are open, and who has waited longest."); await wait(0.5); await moveTo(700, 480); await wheel(260, 1.2); await spokenOut(); await wheel(-260, 0.6);
      await say("Open the inbox. You see the chats your admin allows for your role."); await click(page.getByRole("link", { name: /Open live inbox/ }).first()); await cut(async () => { await page.waitForURL(/inbox/); await settle(); }); await spokenOut();
      await say("Pick a chat and reply. When it is finished, mark it as done."); await click(page.getByText("Vikram Thomas").first()); await wait(0.6);
      await type(page.getByPlaceholder("Type a message"), "Thank you. I will confirm once we receive it."); await wait(0.6); await spokenOut();
      await say("Set yourself to Available when you start work, and Away when you take a break.");
    },
    outro: async ({ say }) => { await say("That is your day as an agent."); },
  },
  {
    id: "invite-team", title: "Invite your team", label: "Agents and roles", person: "owner", start: "/settings/teams",
    intro: async ({ say }) => { await say("In this lesson, you add a teammate and choose what they can do."); },
    run: async ({ page, button, wait, point, click, type, say, spokenOut }) => {
      await say("Open Agents and roles, and press Add agent."); await click(button("Add agent")); await spokenOut();
      await say("Type their name and work email."); await type(page.getByLabel("Full name").first(), "Ishaan Rao", 45); await type(page.getByLabel("Work email").first(), "ishaan@urbanloom.example", 30); await spokenOut();
      await say("Choose a role. An agent answers chats. A team lead also sees the whole team's chats."); await point(page.getByLabel("Access role").first()); await wait(1); await point(page.getByLabel("Primary team").first()); await spokenOut();
      await say("Press Send invitation. They get a link to set their own password. Each person uses one agent seat."); await point(button("Send invitation"));
    },
    outro: async ({ say }) => { await say("You can change a role or suspend access here at any time."); },
  },
  {
    id: "contacts", title: "Add and import contacts", label: "Contacts", person: "owner", start: "/contacts",
    intro: async ({ say }) => { await say("In this lesson, you bring your customers into Nexadly."); },
    run: async ({ page, button, wait, point, click, type, say, spokenOut }) => {
      await say("Press New contact to add one person. Write the number with the country code."); await click(button("New contact")); await type(page.getByPlaceholder("+919876543210"), "+919000099999", 45); await type(page.getByPlaceholder("Full name"), "Asha Verma", 45); await spokenOut();
      await say("Choose how they agreed to get messages. This protects your number."); await point(page.getByLabel("Opt-in source").first()); await spokenOut(); await click(button("Cancel"));
      await say("For a full list, press Import and choose a CSV file. Import history shows which rows were added."); await point(button("Import CSV")); await wait(1.4); await point(page.getByText("Import history").first()); await spokenOut();
      await say("Use the filters to find people by stage or source."); await point(page.getByLabel("Filter by stage"));
    },
    outro: async ({ say }) => { await say("Next, put them in groups for your campaigns."); },
  },
  {
    id: "contact-groups", title: "Make a contact group", label: "Contact groups", person: "owner", start: "/contact-groups",
    intro: async ({ say }) => { await say("In this lesson, you put customers in a group, so you can message only them."); },
    run: async ({ page, wait, point, moveTo, say, spokenOut }) => {
      await say("Open Contact groups from the Audience menu. Each group shows how many people are in it."); await wait(0.4); await moveTo(640, 330); await spokenOut();
      await say("Make a group for each kind of customer, such as VIP, wholesale or new leads."); await point(page.getByRole("button", { name: /group/i }).first()); await spokenOut();
      await say("When you create a campaign, choose Saved contact group, and only those people get it.");
    },
    outro: async ({ say }) => { await say("Small, clear groups give better replies."); },
  },
  {
    id: "templates", title: "Create a WhatsApp template", label: "Templates", person: "owner", start: "/templates/create",
    intro: async ({ say }) => { await say("In this lesson, you write a template and send it to Meta for approval."); },
    run: async ({ page, button, wait, open, point, click, type, wheel, moveTo, say, spokenOut }) => {
      await say("You need a template when you write to a customer first. Give it a short name, with small letters."); await type(page.getByLabel("Template name"), "new_year_offer", 55); await spokenOut();
      await say("Choose Marketing for offers, and Utility for order updates."); await point(page.getByRole("button", { name: /Marketing/ }).last()); await wait(1); await point(page.getByRole("button", { name: /Utility/ }).last()); await spokenOut();
      await say("Press Continue, write the message, and add a picture or buttons. The phone shows how it will look."); await click(button("Continue")); await wait(0.8); await moveTo(560, 430); await wheel(300, 1.4); await spokenOut();
      await say("Send it to Meta. The review is often quick, but it can take a day. Press Sync with Meta to see the result."); await open("/templates", true); await point(page.getByText("Sync with Meta").first());
    },
    outro: async ({ say }) => { await say("When it says Approved, you can use it in a campaign."); },
  },
  {
    id: "campaigns", title: "Send your first campaign", label: "Campaigns", person: "owner", start: "/broadcast/create",
    intro: async ({ say }) => { await say("In this lesson, you send one message to many customers."); },
    run: async ({ page, button, wait, click, type, wheel, camera, say, spokenOut }) => {
      await say("Give the campaign a name, then continue."); await type(page.getByLabel("Campaign name"), "New Year hoodie offer", 40); await click(button("Continue to audience")); await wait(0.5); await spokenOut();
      await say("Choose who gets it. People who did not agree to messages are left out."); await click(page.getByText("All contacts", { exact: true }).first()); await wait(0.5); camera(1.2, 0.6, 1); await spokenOut(); camera(); await click(button("Continue to message")); await wait(0.5);
      await say("Pick an approved template and fill in the words."); await click(page.getByText("Pick an approved template").first()); await wait(0.5); await click(page.locator("dialog[open]").getByText("winter_offer").first()); await wait(0.5);
      await type(page.getByLabel("Text for {{1}}"), "there", 50); await type(page.getByLabel("Text for {{2}}"), "15%", 60); camera(1.35, 0.98, 0.45); await spokenOut(); camera();
      await say("Send a test to yourself first. Then send now, or choose a time."); await wheel(500, 1.2);
    },
    outro: async ({ say }) => { await say("Open the report later to see who received, read and clicked."); },
  },
  {
    id: "chatbot", title: "Build a chatbot", label: "Chatbot", person: "owner", start: "/chatbot",
    intro: async ({ say }) => { await say("In this lesson, you build a chatbot from a ready template."); },
    run: async ({ page, button, settle, cut, wait, point, click, type, camera, say, spokenOut }) => {
      await say("Press Templates and choose one for your business."); await click(button("Templates")); await wait(0.5); await type(page.getByLabel("Search templates"), "clothing", 60); await wait(0.5); await click(button(/Preview template: Catalog and quote/)); await spokenOut(); await click(button("Use this template"));
      await cut(async () => { await page.waitForURL(/flows\/.*edit/); await settle(); await page.locator(".react-flow__node").first().waitFor(); await wait(0.8); });
      await say("Each box is a step. The first box is the trigger, the word that starts the bot."); camera(1.5, 0.42, 0.42); await spokenOut();
      await say("Click a step to change its words. The preview shows what the customer sees."); await click(page.locator(".react-flow__node", { hasText: "Send reply buttons" })); await wait(0.4); camera(1.45, 0.98, 0.6); await type(page.getByLabel("Body text"), "Hi! Browse the hoodies or ask for a quote?", 30); await spokenOut(); camera();
      await say("Press Test chatbot and play the customer. Nothing is sent."); await click(button("Test chatbot")); await wait(0.4); const test = page.locator("dialog[open]"); camera(1.4, 0.5, 0.45); await type(test.getByLabel("Sample incoming message"), "catalog", 60); await click(button("Start", test)); await wait(1.4); await spokenOut(); camera(); await click(button("Close", test));
      await say("When you are happy, press Publish. The bot is live from that moment."); await point(button(/Publish/));
    },
    outro: async ({ say }) => { await say("Send the trigger word from your phone to see it work."); },
  },
  {
    id: "whatsapp-forms", title: "Make a WhatsApp form", label: "WhatsApp forms", person: "owner", start: "/whatsapp-forms",
    intro: async ({ say }) => { await say("In this lesson, you make a form that opens inside WhatsApp."); },
    run: async ({ page, wait, click, wheel, moveTo, say, spokenOut }) => {
      await say("Press Form library to start from a ready form, such as a booking or feedback form."); await click(page.getByRole("button", { name: /Form library/ }).or(page.getByRole("link", { name: /Form library/ })).first()); await wait(1); await moveTo(700, 430); await wheel(380, 1.4); await spokenOut();
      await say("Change the questions, then publish it. Meta checks every form."); await click(page.getByText("Customer feedback").first()).catch(() => undefined); await wait(0.8); await spokenOut();
      await say("Never ask for card numbers, ID numbers or one-time codes. WhatsApp does not allow it."); await spokenOut();
      await say("Send the form from a chat, a template or a chatbot step. The answers are saved with the contact.");
    },
    outro: async ({ say }) => { await say("Start with three or four questions."); },
  },
  {
    id: "ai-agent", title: "Set up your AI agent", label: "AI agent", person: "owner", start: "/knowledge-base",
    intro: async ({ say }) => { await say("In this lesson, you teach the AI agent about your business."); },
    run: async ({ page, menu, button, settle, cut, wait, click, type, moveTo, camera, say, spokenOut }) => {
      await say("Add your prices, policies and timings to a knowledge base. The agent answers only from this."); await click(page.getByText("Other sources").first()); await wait(0.6); await moveTo(680, 430); await spokenOut();
      await say("Ask a question here to check what it finds."); camera(1.3, 0.6, 0.6); await type(page.getByPlaceholder("What are your opening hours?"), "Can I exchange a hoodie?", 40); await click(page.getByRole("button", { name: "Search", exact: true }).first()); await wait(1.6); await spokenOut(); camera();
      await say("Then open AI Agents. Choose how it speaks, and when it should call a person."); await menu("AI & Automation", "AI Agents"); await cut(settle); await wait(0.4); await click(button("Edit bot")); await wait(0.6); await spokenOut();
    },
    outro: async ({ say }) => { await say("Check its answers for the first few days, and add what is missing."); },
  },
  {
    id: "ai-receptionist", title: "Turn on the AI receptionist", label: "AI receptionist", person: "owner", start: "/ai-receptionist",
    intro: async ({ say }) => { await say("In this lesson, you turn on the AI receptionist."); },
    run: async ({ page, wait, point, wheel, moveTo, say, spokenOut }) => {
      await say("It answers new messages, books visits, and asks for a review after the visit."); await moveTo(560, 420); await spokenOut();
      await say("Switch each job on or off."); await point(page.getByLabel("Toggle Book appointments")); await wait(0.8); await point(page.getByLabel("Toggle Ask for a review")); await spokenOut();
      await say("Add your review link and a greeting, then save."); await wheel(420, 1.2); await wait(0.8); await spokenOut(); await wheel(-420, 0.6);
      await say("Before you turn it on, add your services in Appointments and your answers in the knowledge base."); await point(page.getByLabel("Toggle receptionist"));
    },
    outro: async ({ say }) => { await say("Your team can take over any chat at any time."); },
  },
  {
    id: "vani", title: "Ask Vani, your assistant", label: "Vani", person: "owner", start: "/dashboard",
    intro: async ({ say }) => { await say("In this lesson, you meet Vani, the assistant for you and your team."); },
    run: async ({ page, wait, click, say, spokenOut }) => {
      await say("Press Ask Vani on any page. You can speak or type, in English or Hindi."); await click(page.getByRole("button", { name: /Ask Vani/ }).first()); await wait(0.5); await click(page.getByRole("button", { name: "English", exact: true }).last()).catch(() => undefined); await spokenOut();
      await say("Ask who to call today, how a campaign did, or which chats are waiting."); await wait(0.6); await spokenOut();
      await say("Vani shows you a draft before anything is sent. You always decide.");
    },
    outro: async ({ say }) => { await say("Try asking, who should I call today?"); },
  },
  {
    id: "comment-to-dm", title: "Turn comments into chats", label: "Comment to DM", person: "owner", start: "/instagram",
    intro: async ({ say }) => { await say("In this lesson, you turn Instagram comments into private chats."); },
    run: async ({ button, wait, click, wheel, moveTo, say, spokenOut }) => {
      await say("First connect your Instagram business account in Connected channels."); await moveTo(700, 380); await spokenOut();
      await say("Then make a rule. Choose the post, and the word people should comment, such as price."); await click(button("Create rule")); await wait(0.8); await wheel(260, 1); await spokenOut();
      await say("Write the private reply. The person gets it in their messages, and you get a new lead."); await wait(0.6); await wheel(260, 1); await spokenOut();
    },
    outro: async ({ say }) => { await say("Ask people to comment that word in your next post."); },
  },
  {
    id: "catalog", title: "Add products and send them to Meta", label: "Catalog", person: "owner", start: "/commerce",
    intro: async ({ say }) => { await say("In this lesson, you add a product to your WhatsApp catalog."); },
    run: async ({ page, button, wait, open, click, type, say, spokenOut }) => {
      await say("Press Add product. Type a code, a name and a price, and add a photo."); await click(button("Add product")); await type(page.getByLabel("SKU"), "HD-301", 60); await type(page.getByLabel("Product title"), "Navy zip hoodie", 45); await type(page.getByLabel("Price", { exact: true }), "2199", 70); await spokenOut();
      await say("Open Settings to choose your Facebook catalog. You do not need to type any ID."); await click(page.getByText("Settings & Integration").first()); await wait(0.8); await spokenOut();
      await say("Send your products to Meta. Any product Meta refuses is listed with the reason."); await wait(0.6); await spokenOut();
      await say("Orders from chat come to the Orders page."); await open("/commerce/orders", true);
    },
    outro: async ({ say }) => { await say("Keep prices and stock the same in both places."); },
  },
  {
    id: "bookings", title: "Take bookings", label: "Appointments", person: "owner", start: "/appointments",
    intro: async ({ say }) => { await say("In this lesson, you let customers book a time with you."); },
    run: async ({ page, button, wait, point, click, moveTo, say, spokenOut }) => {
      await say("Press Availability to set your working days and hours."); await point(button("Availability")); await spokenOut();
      await say("Press Booking links and share the link. Customers see only free times."); await click(button("Booking links")); await wait(1); await spokenOut(); await click(button("Close", page.locator("dialog[open]")));
      await say("To book for someone, press New appointment, choose the service and pick a time."); await click(button("New appointment")); await wait(1); await moveTo(640, 430); await spokenOut(); await click(button("Close", page.locator("dialog[open]")));
      await say("See the week, confirm a visit or mark it done."); await click(page.getByRole("button", { name: "Week" }).or(page.getByRole("tab", { name: "Week" })).first());
    },
    outro: async ({ say }) => { await say("Add a reminder, so fewer people miss their visit."); },
  },
  {
    id: "sales-pipeline", title: "Follow your deals", label: "Sales pipeline", person: "owner", start: "/dashboard",
    intro: async ({ say }) => { await say("In this lesson, you follow a deal from the first message to the payment."); },
    run: async ({ page, menu, settle, cut, wait, click, moveTo, say, spokenOut }) => {
      await say("Open Sales pipeline. Each card is a deal, and each column is a stage."); await menu("Audience & CRM", "Sales pipeline"); await cut(settle); await wait(0.8); await spokenOut();
      await say("Open a card to see the value, the owner and the next step."); await click(page.getByText("College fest hoodies, 60 pieces").first()); await wait(1); await spokenOut(); await page.keyboard.press("Escape"); await wait(0.4);
      await say("Move the card when the deal moves forward. The totals at the top change with it."); await moveTo(560, 210); await wait(1); await moveTo(760, 210);
    },
    outro: async ({ say }) => { await say("Look at the board every morning, and call the oldest deals first."); },
  },
  {
    id: "auto-reminders", title: "Set an automatic reminder", label: "Auto reminders", person: "owner", start: "/auto-reminders",
    intro: async ({ say }) => { await say("In this lesson, you set a reminder that sends itself."); },
    run: async ({ page, wait, point, click, moveTo, say, spokenOut }) => {
      await say("Press Start from a recipe."); await click(page.getByText("Start from a recipe").first()); await wait(0.7); await spokenOut();
      await say("Choose one, such as payment due, visit tomorrow or a plan to renew."); await point(page.getByText("Payment due").first()); await wait(0.8); await point(page.getByText("Renewal reminder").first()); await spokenOut();
      await say("Pick the date field and an approved template, then turn it on."); await click(page.getByText("Appointment reminder").first()); await wait(1); await spokenOut(); await page.keyboard.press("Escape"); await wait(0.5);
      await say("Reminders go only in your allowed hours, and stop when the customer acts."); await moveTo(1000, 330);
    },
    outro: async ({ say }) => { await say("See every reminder that was sent in the Log."); },
  },
  {
    id: "drip-sequences", title: "Create a follow-up series", label: "Drip sequences", person: "owner", start: "/drip-sequences",
    intro: async ({ say }) => { await say("In this lesson, you make a series of messages that goes out over days."); },
    run: async ({ page, button, wait, point, click, type, say, spokenOut }) => {
      await say("Press Create sequence and give it a name."); await click(button("Create sequence")); await wait(0.4); await type(page.getByLabel("Sequence name"), "Welcome new customers", 40); await spokenOut();
      await say("Choose who enters it: a list you add, every new contact, or people who get a tag."); await point(page.getByText("Contact created").first()); await wait(0.9); await point(page.getByText("Tag added").first()); await spokenOut();
      await say("Then add the steps. For example, a welcome today, and a tip after two days."); await point(button("Save draft and add steps"));
    },
    outro: async ({ say }) => { await say("Test it with your own number before you turn it on."); },
  },
  {
    id: "integrations", title: "Connect your other tools", label: "Integrations", person: "owner", start: "/integrations",
    intro: async ({ say }) => { await say("In this lesson, you connect the tools you already use."); },
    run: async ({ wait, wheel, moveTo, say, spokenOut }) => {
      await say("Open Integrations. Find your store, CRM, calendar, sheet or payment gateway."); await moveTo(720, 470); await wheel(1500, 4.5); await spokenOut();
      await say("Press Connect, sign in to that tool and allow access. Then you come back here."); await wait(1); await spokenOut();
      await say("After that, use its events in a chatbot, such as an order placed or a cart left behind."); await wheel(700, 2);
    },
    outro: async ({ say }) => { await say("If a tool is not listed, use an incoming webhook."); },
  },
  {
    id: "lead-sources", title: "Bring in leads from portals", label: "Lead sources", person: "owner", start: "/lead-sources",
    intro: async ({ say }) => { await say("In this lesson, you bring portal enquiries straight to WhatsApp."); },
    run: async ({ page, button, wait, point, click, type, say, spokenOut }) => {
      await say("Press Add lead source, and choose where the leads come from."); await click(button("Add lead source")); await wait(0.5); await click(page.getByText("IndiaMART").last()); await type(page.locator("dialog[open]").getByLabel("Name", { exact: true }), "IndiaMART enquiries", 40); await spokenOut();
      await say("Nexadly gives you an address. Paste it in that portal, or send it to their support team."); await point(button("Add", page.locator("dialog[open]"))); await spokenOut();
      await say("Every new enquiry becomes a contact. You can also send a first message and assign a person.");
    },
    outro: async ({ say }) => { await say("Send one test enquiry to check it."); },
  },
  {
    id: "growth-tools", title: "Add a WhatsApp button to your website", label: "Growth tools", person: "owner", start: "/chat-widgets",
    intro: async ({ say }) => { await say("In this lesson, you add a WhatsApp button to your website."); },
    run: async ({ page, button, point, type, say, spokenOut }) => {
      await say("Choose the number, the words on the button and the colour. The preview changes at once."); await type(page.getByPlaceholder("Button label"), "Chat with Urban Loom", 45); await spokenOut();
      await say("Press Create widget and copy the code. Paste it before the end of the body on your site."); await point(button("Create widget")); await spokenOut();
      await say("For a shop counter or a poster, make a click-to-chat link and QR code."); await point(page.getByText("Click-to-chat link & QR").first());
    },
    outro: async ({ say }) => { await say("Scan the code with your phone to test it."); },
  },
  {
    id: "reports", title: "Read your reports", label: "Reports", person: "owner", start: "/dashboard/analytics",
    intro: async ({ say }) => { await say("In this lesson, you learn to read your reports."); },
    run: async ({ wait, open, wheel, moveTo, say, spokenOut }) => {
      await say("Analytics shows messages sent, delivered and read for the days you choose."); await moveTo(720, 470); await wheel(560, 1.8); await spokenOut();
      await say("The agent report shows each person's chats and reply time."); await open("/reports/agents", true); await wait(1); await spokenOut();
      await say("The campaign report shows clicks and replies, so you know which offer worked."); await open("/reports/campaigns", true); await wait(0.8);
    },
    outro: async ({ say }) => { await say("Check these once a week, and change one thing at a time."); },
  },
  {
    id: "plans-billing", title: "Choose a plan and pay", label: "Billing", person: "owner", start: "/dashboard/billing",
    intro: async ({ say }) => { await say("In this lesson, you see your plan and change it."); },
    run: async ({ page, button, wait, open, click, wheel, moveTo, say, spokenOut }) => {
      await say("Billing shows your plan, its limits and the next renewal date."); await moveTo(720, 440); await wheel(420, 1.4); await spokenOut();
      await say("Choose monthly, quarterly or yearly. The longer you choose, the less you pay each month."); await open("/pricing", true); await wheel(330, 1); await click(button(/Yearly/)); await wait(0.8); await click(button(/Monthly/)); await spokenOut();
      await say("The price is for the software, before GST. WhatsApp message charges are paid to Meta."); await spokenOut();
      await say("Need one more seat or number? Request it under Paid add-ons."); await page.getByRole("heading", { name: "Paid add-ons" }).scrollIntoViewIfNeeded(); await wheel(260, 0.8);
    },
    outro: async ({ say }) => { await say("Your invoice is saved on this page."); },
  },
  {
    id: "support-ticket", title: "Raise a support ticket", label: "Support", person: "owner", start: "/dashboard/support",
    intro: async ({ say }) => { await say("In this lesson, you ask our support team for help."); },
    run: async ({ page, button, wait, point, click, type, say, spokenOut }) => {
      await say("First search here. Many questions have an answer already."); await point(page.getByLabel("Search product guides").first()); await spokenOut();
      await say("If you still need help, press New ticket."); await click(button("New ticket")); await wait(0.6); await spokenOut();
      await say("Write a short subject, choose how urgent it is, and explain what happened."); await type(page.getByLabel("Subject"), "Template is still in review", 40); await type(page.getByLabel("Message"), "new_year_offer has been in review since yesterday. Can you check?", 26); await spokenOut();
      await say("Press Submit ticket. The reply comes on this page, and you can answer it here."); await point(button("Submit ticket")); await spokenOut();
      await say("Never write your password, a PIN or a token in a ticket.");
    },
    outro: async ({ say }) => { await say("A clear message with the page name gets a faster answer."); },
  },
  {
    id: "developer-api", title: "Create an API key", label: "Developer", person: "owner", start: "/developer",
    intro: async ({ say }) => { await say("In this lesson, you connect your own software with an API key."); },
    run: async ({ page, button, point, type, wheel, say, spokenOut }) => {
      await say("Give the key a name, so you know where it is used."); await type(page.getByLabel("Key name").first(), "Billing software", 45); await spokenOut();
      await say("If your software only reads data, choose Read only."); await point(page.getByLabel("Access").first()); await spokenOut();
      await say("Create the key and copy it at once. It is shown only one time. Keep it on your server, never in a web page."); await point(button("Create API key")); await spokenOut();
      await say("The examples on this page show how to send a message."); await wheel(900, 2.4);
    },
    outro: async ({ say }) => { await say("If a key leaks, delete it here and make a new one."); },
  },
  {
    id: "partner-customers", title: "Partner: add a customer", label: "Partner portal", person: "partner", start: "/partner/dashboard",
    intro: async ({ say }) => { await say("This lesson is for partners. You add a customer account."); },
    run: async ({ page, button, wait, open, point, click, type, moveTo, say, spokenOut }) => {
      await say("Your dashboard shows your customers, and who needs help."); await moveTo(700, 440); await spokenOut();
      await say("Open Customers and press Add customer."); await open("/partner/customers", true); await click(button("Add customer")); await wait(0.6); await spokenOut();
      await say("Type the business, the admin's name and email, and choose a plan."); await type(page.getByLabel("Business name"), "Green Leaf Cafe", 45); await type(page.getByLabel("Admin name"), "Meera Pillai", 45); await type(page.getByLabel("Admin email"), "meera@greenleaf.example", 30); await point(page.getByLabel("Plan", { exact: true }).first()).catch(() => undefined); await spokenOut();
      await say("The yearly account cost is taken from your included accounts first, then from your partner wallet."); await point(button("Create customer")); await spokenOut();
      await say("The customer then connects their own WhatsApp number, and pays Meta directly.");
    },
    outro: async ({ say }) => { await say("You can open their account from this page to help them."); },
  },
  {
    id: "partner-pricing", title: "Partner: set your prices", label: "Customer pricing", person: "partner", start: "/partner/plan",
    intro: async ({ say }) => { await say("This lesson is for partners. You set the price your customers pay."); },
    run: async ({ wait, open, wheel, moveTo, say, spokenOut }) => {
      await say("Partner plan shows your tier, your cost for each account and how many are included."); await moveTo(700, 430); await wheel(300, 1.2); await spokenOut();
      await say("Open Customer pricing. The top shows what you pay us."); await open("/partner/pricing", true); await wait(0.5); await spokenOut();
      await say("Below, write your own name and price for each plan, then publish it."); await wheel(620, 1.8); await spokenOut();
      await say("To take payments online, connect your own gateway in Payment gateways."); await open("/partner/payment-gateways", true);
    },
    outro: async ({ say }) => { await say("The difference is your profit."); },
  },
  {
    id: "white-label", title: "White label: use your own brand", label: "White label", person: "partner", start: "/partner/whitelabel",
    intro: async ({ say }) => { await say("This lesson is for white-label partners. You put your own brand on the portal."); },
    run: async ({ page, button, wait, point, type, wheel, say, spokenOut }) => {
      await say("Open White-label setup. Add your logo and choose your colours. The preview changes as you type."); await type(page.getByLabel("Primary color hex value"), "#1d4ed8", 60); await wait(0.8); await spokenOut();
      await say("Next, write your brand name and the address your customers will use, such as app dot your domain."); await type(page.getByLabel("Brand name").first(), "Bright Digital", 45); await type(page.getByLabel("Customer portal domain"), "app.brightdigital.example", 34); await spokenOut();
      await say("Press Set up white label. You get the DNS records to add where you bought the domain."); await point(button("Set up white label")); await spokenOut();
      await say("Then add your support email, phone and sign-in words, so customers see only your brand."); await wheel(620, 1.8);
    },
    outro: async ({ say }) => { await say("Your brand is ready. Next, check the domain."); },
  },
  {
    id: "white-label-domain", title: "White label: connect your domain", label: "Domains", person: "partner", start: "/domains",
    intro: async ({ say }) => { await say("This lesson is for white-label partners. You connect your own domain."); },
    run: async ({ page, button, wait, click, type, camera, say, spokenOut }) => {
      await say("Type the address for your customer portal, and press Generate DNS records."); await type(page.getByLabel("Domain", { exact: true }).first(), "app.brightdigital.example", 40); await wait(0.4); await click(button("Generate DNS records")); await wait(1.6); await spokenOut();
      await say("You get two records: a CNAME, which points your address to us, and a TXT, which proves it is yours."); camera(1.3, 0.8, 0.35); await spokenOut(); camera();
      await say("Copy both to your domain company, such as GoDaddy or Cloudflare. In Cloudflare, keep the CNAME as DNS only."); await spokenOut();
      await say("We check again by ourselves. It can take a few minutes, or up to a day. The lock, called SSL, is added for you.");
    },
    outro: async ({ say }) => { await say("When it says Live, share the address with your customers."); },
  },
  {
    id: "partner-support", title: "Partner: answer customer tickets", label: "Support tickets", person: "partner", start: "/partner/tickets",
    intro: async ({ say }) => { await say("This lesson is for partners. You answer the tickets your customers raise."); },
    run: async ({ page, point, type, moveTo, say, spokenOut }) => {
      await say("Open Support tickets. New ones are at the top, with the customer's name."); await moveTo(520, 560); await spokenOut();
      await say("Open a ticket, read it, and write your answer."); await type(page.getByLabel("Ticket reply"), "Open WhatsApp numbers and press Add number. I can help you on a call.", 26); await spokenOut();
      await say("Tick Internal note to leave a message only your team can see."); await point(page.getByLabel(/Internal note/).first()); await spokenOut();
      await say("Change the status when it is solved. If you need our help, contact platform support from Help and Support."); await point(page.getByLabel("Ticket status").first());
    },
    outro: async ({ say }) => { await say("Quick answers keep customers with you."); },
  },
  {
    id: "quick-replies", title: "Save quick replies", label: "Quick replies", person: "owner", start: "/canned-replies",
    intro: async ({ say }) => { await say("In this lesson, you save answers your team types every day."); },
    run: async ({ button, page, wait, point, click, type, say, spokenOut }) => {
      await say("Open Quick replies and press New quick reply."); await click(button("New quick reply")); await wait(0.6); await spokenOut();
      await say("Give it a short name, then write the full answer."); await type(page.getByPlaceholder("Opening hours"), "Delivery time", 30); await type(page.getByLabel("Shortcut", { exact: true }), "delivery", 30); await type(page.getByLabel("Message 1", { exact: true }), "We deliver in 3 to 5 days. You get a tracking link on WhatsApp.", 30); await spokenOut();
      await say("In a chat, type a slash and the short name. The full answer appears, and you can change it before you send."); await spokenOut();
      await say("Have a list already? Import brings it in, and Export saves a copy."); await page.keyboard.press("Escape"); await wait(0.4); await point(button("Export")).catch(() => undefined);
    },
    outro: async ({ say }) => { await say("Start with your price, address and delivery answers."); },
  },
  {
    id: "business-hours", title: "Set hours and away messages", label: "Business hours", person: "owner", start: "/settings/business-hours",
    intro: async ({ say }) => { await say("In this lesson, you set your hours, and greet people when you are closed."); },
    run: async ({ page, wait, open, point, click, type, wheel, moveTo, say, spokenOut }) => {
      await say("Choose your time zone, and tick the days you are open."); await moveTo(560, 420); await wheel(200, 1); await spokenOut();
      await say("Add holidays below, so nobody waits for a reply on a closed day."); await wheel(620, 1.6); await spokenOut();
      await say("Now open Welcome and away messages. Write a welcome for people who message you the first time."); await open("/settings/auto-replies", true); await type(page.locator("textarea").first(), "Hi! Thanks for messaging Urban Loom. How can we help?", 34); await spokenOut();
      await say("Write an away message for closed hours, switch it on and save."); await type(page.locator("textarea").nth(1), "We are closed now. We reply after 9 in the morning.", 34); await click(page.getByRole("switch", { name: "Away message" })); await wait(0.3); await point(page.getByRole("button", { name: "Save away message" }));
    },
    outro: async ({ say }) => { await say("Customers now know when to expect you."); },
  },
  {
    id: "payment-links", title: "Take payments in a chat", label: "Payments", person: "owner", start: "/commerce/payments",
    intro: async ({ say }) => { await say("In this lesson, you connect a payment gateway and collect money in a chat."); },
    run: async ({ page, wait, point, wheel, moveTo, say, spokenOut }) => {
      await say("Open Commerce, then Payments. Choose the gateway you already use, and press Connect."); await wait(0.4); await point(page.getByRole("link", { name: /Connect/ }).first()); await spokenOut();
      await say("Use your own account. The customer pays you directly, and the money goes to your bank."); await moveTo(700, 420); await spokenOut();
      await say("After that, send a payment link from the inbox, or add a payment step to your chatbot."); await wheel(320, 1.4); await spokenOut();
      await say("With the payment webhook connected, the order changes to paid by itself.");
    },
    outro: async ({ say }) => { await say("Try it once with a small amount."); },
  },
  {
    id: "sms", title: "Send an SMS campaign", label: "SMS marketing", person: "owner", start: "/sms",
    intro: async ({ say }) => { await say("In this lesson, you send text messages from Nexadly."); },
    run: async ({ page, button, wait, click, type, wheel, say, spokenOut }) => {
      await say("Open Provider settings first, and connect the SMS company you use."); await click(button("Provider settings")); await wait(0.8); await spokenOut();
      await say("Go back to Compose, and send a test to your own phone."); await click(button("Compose SMS")); await wait(0.4); await type(page.getByLabel("SMS recipient"), "+919000099999", 45); await type(page.getByLabel("Test message"), "Urban Loom: your order is ready to collect.", 34); await spokenOut();
      await say("To reach many people, choose a segment and write your message below."); await wheel(420, 1.4); await spokenOut();
      await say("Save templates and plan a later time here. Message history shows the result."); await wheel(-420, 0.6); await click(button("Templates & schedule"));
    },
    outro: async ({ say }) => { await say("In India, use a sender name and template approved under D L T rules."); },
  },
  {
    id: "email", title: "Send an email campaign", label: "Email marketing", person: "owner", start: "/email-marketing",
    intro: async ({ say }) => { await say("In this lesson, you write and send an email campaign."); },
    run: async ({ page, button, wait, click, point, type, wheel, say, spokenOut }) => {
      await say("If the page says the sender is not ready, ask support to set it up. You can still save drafts."); await wait(0.6); await spokenOut();
      await say("Choose who gets it, then write a clear subject."); await wheel(300, 1); await type(page.getByLabel("Subject").first(), "New winter colours are here", 40); await spokenOut();
      await say("Write plain text, or choose Visual blocks to add pictures and buttons."); await point(page.getByLabel("Campaign format").first()); await spokenOut();
      await say("Send now or schedule it. Every email carries an unsubscribe link."); await point(button("Send campaign")); await spokenOut();
      await say("Campaign history shows the result."); await wheel(-600, 0.6); await click(button("Campaign history"));
    },
    outro: async ({ say }) => { await say("Send a draft to yourself before the big list."); },
  },
  {
    id: "social-posts", title: "Plan your social posts", label: "Social publishing", person: "owner", start: "/social",
    intro: async ({ say }) => { await say("In this lesson, you plan a post for Facebook and Instagram."); },
    run: async ({ page, button, wait, click, type, wheel, say, spokenOut }) => {
      await say("Connect your page and Instagram account once with Connect now. Then press Create New Post."); await click(button("Create New Post")); await wait(0.8); await spokenOut();
      await say("Write your caption and add a picture or a video."); await type(page.locator("textarea").first(), "Winter hoodies are back. Message us for your size.", 34); await spokenOut();
      await say("Save a draft, post at once, or choose a time."); await wheel(360, 1.4); await spokenOut();
      await say("The calendar shows what is planned. If a post fails, you see the reason."); await wheel(-1400, 0.8); await click(button("Calendar"));
    },
    outro: async ({ say }) => { await say("Plan one week at a time, and save yourself the daily work."); },
  },
  {
    id: "youtube", title: "Use YouTube with Nexadly", label: "YouTube", person: "owner", start: "/youtube",
    intro: async ({ say }) => { await say("In this lesson, you see what Nexadly can do for your YouTube channel."); },
    run: async ({ button, wait, point, click, say, spokenOut }) => {
      await say("Videos and Shorts lets you upload a video, add a title and choose a time."); await point(button("Videos & Shorts")); await spokenOut();
      await say("Comment chatbot answers comments that have your chosen words. You approve the replies first."); await click(button("Comment chatbot")); await wait(0.6); await spokenOut();
      await say("Live chat chatbot does the same while you are live."); await click(button("Live chat chatbot")); await wait(0.6); await spokenOut();
      await say("Each one asks for its own Google permission, so you stay in control.");
    },
    outro: async ({ say }) => { await say("Start with one video, then add replies."); },
  },
  {
    id: "whatsapp-calls", title: "Answer WhatsApp calls", label: "WhatsApp calls", person: "owner", start: "/whatsapp-numbers", steps: "Set up calls for your number",
    intro: async ({ say }) => { await say("In this lesson, you see how WhatsApp calls work. This feature is in beta."); },
    run: async ({ page, wait, open, point, moveTo, say, spokenOut }) => {
      await say("Meta decides which numbers can take calls. Open WhatsApp numbers and choose your number."); await point(page.getByRole("link", { name: "Open number" }).first()); await spokenOut();
      await say("In its calling tab, switch calls on, set your hours and choose who the call rings.", ["Switch calls on", "Set your hours", "Choose who it rings"]);
      await say("Your team answers from this page, on a computer or in the Android app."); await open("/whatsapp-calls", true); await wait(0.6); await moveTo(700, 400); await spokenOut();
      await say("To call a customer, ask for permission in the chat first. Meta connects the call only after they allow it.");
    },
    outro: async ({ say }) => { await say("If your number is not ready yet, keep chatting. Nothing else changes."); },
  },
  {
    id: "ai-apps", title: "Connect Claude or ChatGPT", label: "AI apps", person: "owner", start: "/ai-apps", steps: "Add Nexadly to Claude or ChatGPT",
    intro: async ({ say }) => { await say("In this lesson, you connect Claude or ChatGPT to your account."); },
    run: async ({ page, button, wait, point, moveTo, say, spokenOut }) => {
      await page.getByLabel("Your connector address").evaluate((input) => { input.value = "https://api.nexadly.com/mcp"; }); await wait(0.3);
      await say("Copy your connector address."); await point(button("Copy address")); await spokenOut();
      await say("In Claude or ChatGPT, open Settings, add a custom connector and paste the address.", ["Open Settings", "Add a custom connector", "Paste the address"]);
      await say("Sign in, and choose what the app may do. It never sees your chats or full phone numbers."); await moveTo(1080, 420); await spokenOut();
      await say("Now ask it things like, how did my last three campaigns do?");
    },
    outro: async ({ say }) => { await say("You can disconnect the app here at any time."); },
  },
  {
    id: "security", title: "Keep your account safe", label: "Security", person: "owner", start: "/security",
    intro: async ({ say }) => { await say("In this lesson, you add a second step to your sign-in."); },
    run: async ({ page, button, wait, open, point, wheel, moveTo, say, spokenOut }) => {
      await say("Open Security. Choose an authenticator app, or a code by email."); await wait(0.4); await point(button("Use authenticator app")); await wait(0.8); await point(button("Use email code")); await spokenOut();
      await say("Even if someone learns your password, they cannot sign in without the code."); await spokenOut();
      await say("Below, see your trusted devices and recent sign-ins. Remove anything you do not know."); await wheel(620, 1.8); await spokenOut();
      await say("The audit log shows who changed what in your account."); await open("/audit-logs", true); await wait(0.4); await moveTo(700, 420);
    },
    outro: async ({ say }) => { await say("Ask every teammate to turn this on."); },
  },
  {
    id: "safe-sending", title: "Check a message before sending", label: "Compliance", person: "owner", start: "/compliance",
    intro: async ({ say }) => { await say("In this lesson, you check a message, so your number stays healthy."); },
    run: async ({ page, button, wait, point, type, moveTo, say, spokenOut }) => {
      await say("Paste your message here and press Run check. It looks for words and claims that can cause trouble."); await type(page.getByLabel("Content").first(), "Winter offer: 15% off hoodies till Sunday. Reply STOP to opt out.", 30); await wait(0.3); await point(button("Run check")); await spokenOut();
      await say("Manual only records the result. Assisted asks you to approve a doubtful message. Autopilot sends only what passes."); await point(button("Manual")); await wait(0.8); await point(button("Assisted")); await wait(0.8); await point(button("Autopilot")); await spokenOut();
      await say("Recent checks show the result and the reason."); await moveTo(900, 470); await spokenOut();
      await say("People who reply Stop are left out of your campaigns.");
    },
    outro: async ({ say }) => { await say("Fewer complaints keep your number's quality high."); },
  },
];
