// The full product tour. record-app.mjs runs it when no LESSON is given.
export default async function tour({ page, site, scene, wanted, chapter, say, spokenOut, menu, button, settle, cut, wait, open, look, point, click, type, wheel, moveTo, camera }) {
  chapter("Welcome"); await say("Welcome to Nexadly. We will create an account, connect WhatsApp, and see what each feature is for.");
  await cut(async () => { await page.goto(`${site}/signup`); await settle(); }); await spokenOut();

  if (wanted("account")) await scene("account", async () => {
    chapter("Create an account"); await say("Start with a free account. Type your name, your business, your work email and a password.");
    await type(page.locator("#signup-name"), "Riya Kapoor", 45);
    await type(page.locator("#signup-company"), "Urban Loom", 45);
    await type(page.locator("#signup-email"), "riya@urbanloom.example", 30);
    await type(page.locator("#signup-password"), "sample-password", 30);
    await point(button("Create account", page.locator("form")));
    await say("We email you a link. Open it once, and your account is ready."); await spokenOut();
  });

  chapter("Sign in"); await cut(async () => { await page.goto(`${site}/login`); await settle(); });
  await say("Now sign in with the same email.");
  await type(page.locator("input[type=email]"), "riya@urbanloom.example", 26);
  await type(page.locator("input[type=password]"), process.env.TOUR_PASSWORD, 26);
  await click(page.locator("button[type=submit]"));
  await wait(0.4);
  await cut(async () => { await page.waitForURL((url) => !/login/.test(url.pathname), { timeout: 30000 }); await settle(); await page.getByText("Keep default").click({ timeout: 2500 }).catch(() => undefined); await settle(); });
  await say("Home is where the day starts. It shows what needs you, your plan, your credits and quick shortcuts.");
  await wait(0.8); await look(520); await spokenOut();

  if (wanted("meta")) await scene("meta", async () => {
    chapter("Connect WhatsApp"); await say("Next, connect your WhatsApp number with Meta, the company that runs WhatsApp. Open WhatsApp setup.");
    await menu("Account", "WhatsApp setup"); await cut(async () => { await settle(); await button("Connect now").waitFor(); }); await wait(0.5);
    await button("Connect now").scrollIntoViewIfNeeded(); await wait(0.4);
    await say("For a new number, press Connect now. If you use the WhatsApp Business app, you can keep it on your phone too.");
    await point(button("Connect now")); await wait(2.6); await point(button("Connect Business app number"));
    await say("A secure Meta window opens. Sign in to Facebook, choose your business, choose your number, and type the code Meta sends.", ["Sign in to Facebook", "Choose your business", "Choose your number", "Type Meta's code"]);
    await say("Nexadly then registers the number for you. There is no key or token to copy.", ["Number registered", "Messages reach your inbox", "No keys to copy"]);
    await say("You pay Meta directly for WhatsApp messages. Verify your business with Meta to reach more people each day.", ["Pay Meta directly", "Verify your business", "Reach more people"]);
    await spokenOut();
  });

  if (wanted("inbox")) await scene("inbox", async () => {
    chapter("Team inbox"); await say("The team inbox keeps WhatsApp, Instagram, Facebook and website chats in one list, so no customer is missed.");
    await menu("Conversations", "Inbox"); await cut(settle);
    await wait(1.2);
    await click(page.getByText("Aarav Sharma").first()); await wait(0.6);
    await say("Read the chat and reply. The customer sees it in the app they wrote from.");
    camera(1.45, 0.75, 0.9);
    await type(page.getByPlaceholder("Type a message"), "It takes 2 to 3 days to Pune, and delivery is free.");
    await wait(0.4); await page.keyboard.press("Enter"); await wait(1.4);
    camera(); await wait(0.4);
    await say("Open the customer to assign the chat, plan a follow-up or start a deal.");
    await click(page.getByText("Sneha Das").first()); await wait(0.7);
    await click(button("Contact details")); await wait(0.5);
    camera(1.35, 0.95, 0.4); await spokenOut(); camera();
    await click(page.getByRole("complementary", { name: "Contact details" }).getByRole("button", { name: /close/i }).first()); await wait(0.4);
  });

  if (wanted("contacts")) await scene("contacts", async () => {
    chapter("Contacts"); await say("Contacts is your customer book. Import a sheet, add tags, and see who agreed to receive messages.");
    await menu("Audience & CRM", "Contacts"); await cut(settle);
    await wait(0.8); await look(); await spokenOut();
    await open("/contact-groups");
    await say("Put customers in groups, such as VIP customers, and message only that group."); await wait(0.6); await moveTo(640, 300); await spokenOut();
  });

  if (wanted("templates")) await scene("templates", async () => {
    chapter("Templates"); await say("When you write to a customer first, WhatsApp needs an approved template. Write it here and send it to Meta for review.");
    await menu("Marketing", "Templates"); await cut(settle); await wait(0.8);
    await point(page.getByText("winter_offer").first()); await wait(1.5); await point(page.getByText("New template").first()); await spokenOut();
  });

  if (wanted("campaigns")) await scene("campaigns", async () => {
    chapter("Campaigns"); await say("Campaigns send one offer to many customers, now or at a time you choose.");
    await menu("Marketing", "Campaigns"); await cut(settle); await wait(1);
    await open("/broadcast/create");
    await type(page.getByLabel("Campaign name"), "New Year hoodie offer", 36);
    await click(button("Continue to audience")); await wait(0.5);
    await click(page.getByText("All contacts", { exact: true }).first()); await wait(0.6);
    await say("People who did not agree to messages are left out for you."); camera(1.25, 0.6, 1); await spokenOut(); camera();
    await click(button("Continue to message")); await wait(0.5);
    await click(page.getByText("Pick an approved template").first()); await wait(0.6);
    await click(page.locator("dialog[open]").getByText("winter_offer").first()); await wait(0.6);
    await say("Choose the template, fill in the words, and see it as the customer will.");
    await type(page.getByLabel("Text for {{1}}"), "there", 50);
    await type(page.getByLabel("Text for {{2}}"), "15%", 60);
    camera(1.4, 0.98, 0.45); await spokenOut(); camera(); await wait(0.3);
    await open("/campaigns");
    await click(page.getByRole("link", { name: /report|Winter/i }).first()); await cut(async () => { await page.waitForURL(/report/); await settle(); });
    await say("Later, the report shows how many people received it, read it and clicked."); await wait(0.4); camera(1.3, 0.6, 0.45); await spokenOut(); camera(); await wait(0.3);
  });

  if (wanted("chatbot")) await scene("chatbot", async () => {
    chapter("Chatbot"); await say("A chatbot answers common questions, day and night. Start from a ready one, sorted by business.");
    await menu("AI & Automation", "Chatbots & flows"); await cut(settle); await wait(0.6);
    await click(button("Templates")); await wait(0.6);
    await type(page.getByLabel("Search templates"), "clothing", 60); await wait(0.6);
    await click(button(/Preview template: Catalog and quote/)); await wait(0.5);
    camera(1.3, 0.95, 0.5); await spokenOut(); await wait(0.6);
    camera(); await click(button("Use this template"));
    await cut(async () => { await page.waitForURL(/flows\/.*edit/); await settle(); await page.locator(".react-flow__node").first().waitFor(); await wait(0.8); });
    await say("This is the builder. Each box is a step, and each line shows where the chat goes next.");
    camera(1.6, 0.42, 0.42); await spokenOut();
    await click(page.locator(".react-flow__node", { hasText: "Send reply buttons" })); await wait(0.4);
    await say("Click a step to change its words. The preview changes as you type."); camera(1.5, 0.98, 0.6);
    await type(page.getByLabel("Body text"), "Hi! Welcome to Urban Loom. Browse the hoodies or ask for a quote?", 30); await wait(0.8);
    camera(); await say("Add more steps: send a picture, ask a question, book a visit or take a payment.");
    await click(button("Add step")); await wait(0.5);
    camera(1.35, 0.02, 0.35);
    await type(page.getByLabel("Search bot actions"), "payment", 70); await wait(1);
    await page.keyboard.press("ControlOrMeta+a"); await page.keyboard.press("Backspace"); await wait(0.4);
    await moveTo(110, 520); await wheel(700, 1.8);
    camera(); await say("Test the chat as a customer before you publish. Nothing is sent.");
    await click(button("Test chatbot")); await wait(0.5);
    const test = page.locator("dialog[open]");
    camera(1.45, 0.5, 0.45);
    await type(test.getByLabel("Sample incoming message"), "catalog", 60);
    await click(button("Start", test)); await wait(1.4);
    await click(button("Get a quote", test)); await wait(1.2);
    await type(test.getByPlaceholder("Reply as the customer"), "60 olive hoodies for our college fest", 32);
    await click(button("Send test reply", test)); await wait(1.8);
    camera(); await click(button("Close", test)); await wait(0.4);
  });

  if (wanted("forms")) await scene("forms", async () => {
    chapter("WhatsApp forms"); await say("WhatsApp forms collect details without leaving the chat, such as a booking request, a quote or feedback.");
    await open("/whatsapp-forms", true); await wait(0.6);
    await click(page.getByRole("button", { name: /Form library/ }).or(page.getByRole("link", { name: /Form library/ })).first()); await cut(settle); await wait(1); await spokenOut();
  });

  if (wanted("ai")) await scene("ai", async () => {
    chapter("AI agent"); await say("The AI agent answers from your own documents. Add your prices, policies and timings, then ask a question to check.");
    await open("/knowledge-base", true);
    await click(page.getByText("Other sources").first()); await wait(0.5);
    camera(1.35, 0.6, 0.6);
    await type(page.getByPlaceholder("What are your opening hours?"), "Can I exchange a hoodie?", 40);
    await click(page.getByRole("button", { name: "Search", exact: true }).first()); await wait(1.6); await spokenOut(); camera();
    await say("Set how it speaks, and when it should hand the chat to a person.");
    await menu("AI & Automation", "AI Agents"); await cut(settle); await wait(0.5);
    await click(button("Edit bot")); await spokenOut(); await wait(0.6);
    await click(button("Cancel", page.locator("dialog[open]"))); await wait(0.3);
    await open("/dashboard");
    await say("Vani is your own assistant. Ask her, by voice or text, who to call today or how a campaign did.");
    await click(page.getByRole("button", { name: /Ask Vani/ }).first()); await wait(0.4); await click(page.getByRole("button", { name: "English", exact: true }).last()).catch(() => undefined); await wait(0.6); await spokenOut();
    await page.keyboard.press("Escape"); await wait(0.3);
  });

  if (wanted("receptionist")) await scene("receptionist", async () => {
    chapter("AI receptionist"); await say("The AI receptionist greets each customer, answers questions, books the visit, and asks for a review afterwards.");
    await open("/ai-receptionist", true); await look(360); await spokenOut();
  });

  if (wanted("instagram")) await scene("instagram", async () => {
    chapter("Comment to message"); await say("When someone comments a keyword on your Instagram post, they can get a private reply, and you get a new lead.");
    await menu("AI & Automation", "Comment to DM"); await cut(settle); await wait(0.8); await look(360); await spokenOut();
  });

  if (wanted("orders")) await scene("orders", async () => {
    chapter("Catalog and orders"); await say("Show your products in WhatsApp. Add them here, connect your Facebook catalog, and send them to Meta.");
    await menu("Commerce & Growth", "Commerce"); await cut(settle); await wait(0.6);
    await open("/commerce"); await look(320); await spokenOut();
    await open("/commerce/orders");
    await say("Orders from chat arrive here. Open one to see the items and the total, then update the customer.");
    await click(button(/^View/)); await spokenOut(); await page.keyboard.press("Escape"); await wait(0.4);
  });

  if (wanted("bookings")) await scene("bookings", async () => {
    chapter("Bookings"); await say("Customers choose a free time and book a visit. Your team sees the whole week.");
    await menu("Audience & CRM", "Appointments"); await cut(settle); await wait(0.7);
    await click(page.getByRole("button", { name: "Week" }).or(page.getByRole("tab", { name: "Week" })).first()); await wait(0.6);
    camera(1.25, 0.6, 0.7); await spokenOut(); camera(); await wait(0.3);
  });

  if (wanted("sales")) await scene("sales", async () => {
    chapter("Sales pipeline"); await say("The sales pipeline follows every deal, from the first message to the payment, so you know who to call next.");
    await menu("Audience & CRM", "Sales pipeline"); await cut(settle); await wait(1.2);
    await click(page.getByText("College fest hoodies, 60 pieces").first()); await spokenOut(); await page.keyboard.press("Escape"); await wait(0.4);
  });

  if (wanted("reminders")) await scene("reminders", async () => {
    chapter("Reminders"); await say("Auto reminders bring people back: a payment that is due, a visit tomorrow, or a plan to renew.");
    await menu("AI & Automation", "Auto reminders"); await cut(settle); await wait(0.6);
    await click(page.getByText("Start from a recipe").first()); await wait(0.8); await spokenOut(); await page.keyboard.press("Escape");
  });

  if (wanted("more")) await scene("more", async () => {
    chapter("More ways to reach people"); await say("Drip sequences send a series of messages, such as a welcome today and a tip after two days.");
    await open("/drip-sequences", true); await point(page.getByText("Create sequence").first()); await spokenOut();
    await open("/review-requests"); await say("Ask happy customers for a review, with your review link."); await moveTo(640, 480); await wheel(420, 1); await spokenOut();
    await open("/email-marketing"); await say("You can also send email and SMS, and plan social posts, from the same workspace."); await moveTo(640, 420); await wait(2);
    await open("/social");
  });

  if (wanted("connect")) await scene("connect", async () => {
    chapter("Integrations"); await say("Connect the tools you already use, such as your online store, your sheets, your calendar and your payment gateway.");
    await menu("Commerce & Growth", "Integrations"); await cut(settle); await wait(0.6); await moveTo(720, 470); await wheel(1500, 4); await spokenOut();
    await open("/lead-sources");
    await say("Lead sources bring enquiries from property portals, directories and your website form straight into your contacts."); await wait(0.5); await point(page.getByText("Add lead source").first()); await spokenOut();
    await open("/chat-widgets");
    await say("Growth tools add a WhatsApp button to your website, or a QR code for your shop counter."); await wait(0.5); await moveTo(940, 520); await spokenOut();
  });

  if (wanted("ads")) await scene("ads", async () => {
    chapter("Ads"); await say("Connect Meta Ads to run ads that open a WhatsApp chat, and see which ad brought each customer.");
    await menu("Ads & growth", "WhatsApp Ads"); await cut(settle); await wait(0.8); await moveTo(700, 420); await spokenOut();
  });

  if (wanted("team")) await scene("team", async () => {
    chapter("Team and roles"); await say("Invite your team and choose what each person can see and do.");
    await menu("Conversations", "Agents & roles"); await cut(settle); await wait(0.6); await point(page.getByText("Arjun Nair").first()); await spokenOut();
  });

  if (wanted("reports")) await scene("reports", async () => {
    chapter("Reports"); await say("Reports show your messages, your reply time and the work of each person, so you can see what to improve.");
    await menu("Overview", "Analytics & Reports"); await cut(settle); await wait(0.6);
    await moveTo(720, 470); await wheel(560, 1.6); await wait(1);
    await open("/reports/agents"); await wait(1.4);
  });

  if (wanted("developer")) await scene("developer", async () => {
    chapter("For developers"); await say("Developers can create an API key and connect their own software.");
    await menu("Account", "Developer"); await cut(settle); await wait(0.6); await moveTo(700, 400); await spokenOut();
  });

  if (wanted("billing")) await scene("billing", async () => {
    chapter("Billing"); await say("Billing shows your plan and your credits. WhatsApp message charges are paid to Meta, not to us.");
    await open("/dashboard/billing", true); await look(420); await spokenOut();
  });

  if (wanted("app")) await scene("app", async () => {
    chapter("Mobile app"); await say("Reply from anywhere with the Android app, or add the inbox to your iPhone Home Screen.");
    await open("/mobile", true); await wait(0.6); await look(420); await spokenOut();
  });

  chapter("Start"); await say("That is Nexadly. Create your free account, and connect your number when you are ready.");
}
