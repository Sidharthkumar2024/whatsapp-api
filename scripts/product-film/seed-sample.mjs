// Fills a throwaway copy of the local database with a made-up shop, so the
// product tour can be recorded from the real app. Never points at a database
// people use: the name must end in "_tour" and the host must be this computer.
//   TOUR_DATABASE_URL=postgresql://…/nexaflow_tour node seed-sample.mjs
import { createRequire } from "node:module";
const { PrismaClient } = createRequire(new URL("../../packages/db/package.json", import.meta.url))("@prisma/client");
const url = new URL(process.env.TOUR_DATABASE_URL ?? "");
if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.endsWith("_tour")) throw new Error("Refusing to run: use a local database whose name ends in _tour");
const db = new PrismaClient({ datasources: { db: { url: url.href } } });
const SITE = process.env.FILM_SITE ?? "http://localhost:3300";
const owner = await db.user.findFirstOrThrow({ where: { OR: [{ email: "business@medscub.in" }, { email: "riya@urbanloom.example" }] } });
const tenantId = owner.tenantId;
const lead = await db.user.findFirstOrThrow({ where: { tenantId, role: "TEAM_LEAD" } });
const agent = await db.user.findFirstOrThrow({ where: { tenantId, role: "AGENT" } });
const team = await db.team.findFirstOrThrow({ where: { tenantId } });

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (list) => list[Math.floor(rand() * list.length)];
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, now = Date.now();
const ago = (ms) => new Date(now - ms);

// The partner above this shop, for the reseller and white-label lessons.
const partner = await db.user.findFirst({ where: { role: "WHITE_LABEL_ADMIN", status: "ACTIVE", tenant: { type: "WHITE_LABEL" } } });
if (partner) {
  await db.tenant.update({ where: { id: partner.tenantId }, data: { name: "Bright Digital" } });
  await db.user.update({ where: { id: partner.id }, data: { name: "Kabir Sethi", email: "kabir@brightdigital.example" } });
  const tier = await db.partnerTier.findUnique({ where: { code: "PAID_WHITE_LABEL" } });
  if (tier) await db.tenant.update({ where: { id: partner.tenantId }, data: { partnerTierId: tier.id, partnerTierSince: ago(40 * DAY), partnerTierPaidUntil: ago(-325 * DAY), partnerFirstTermPaymentRequired: false } });
  await db.domain.deleteMany({ where: { tenantId: partner.tenantId } });
  await db.supportTicket.deleteMany({ where: { tenantId } });
  await db.supportTicket.create({ data: { tenantId, subject: "How do I add a second WhatsApp number?", priority: "MEDIUM", createdByUserId: owner.id, createdAt: ago(3 * HOUR),
    messages: { create: [{ senderType: "CUSTOMER", senderUserId: owner.id, content: "We opened a new shop and want its number in the same inbox.", createdAt: ago(3 * HOUR) }] } } });
}

// A clean start: only this workspace, only in the throwaway copy.
for (const model of ["appointment", "campaign", "lead", "conversation", "contact", "chatbotFlow", "whatsAppTemplate", "service", "label", "contactGroup", "contactGroupMember", "order", "catalogProduct", "commerceCatalog", "knowledgeBaseEntry", "aiAgent", "wabaNumber", "csatResponse", "bookingSettings"]) await db[model].deleteMany({ where: { tenantId } });

await db.tenant.update({ where: { id: tenantId }, data: { name: "Urban Loom", industry: "Clothing", wabaBusinessName: "Urban Loom", wabaDisplayPhoneNumber: "+91 90000 00101", wabaQualityRating: "GREEN", wabaMessagingLimitTier: "TIER_10K", wabaAccountStatus: "CONNECTED", wabaLastSyncedAt: ago(9 * MIN) } });
await db.user.update({ where: { id: owner.id }, data: { name: "Riya Kapoor", email: "riya@urbanloom.example" } });
await db.user.update({ where: { id: lead.id }, data: { name: "Arjun Nair", email: "arjun@urbanloom.example" } });
await db.user.update({ where: { id: agent.id }, data: { name: "Neha Joshi", email: "neha@urbanloom.example" } });
await db.team.update({ where: { id: team.id }, data: { name: "Sales" } });
const number = await db.wabaNumber.create({ data: { tenantId, phoneNumberId: "sample-number-1", displayPhoneNumber: "+91 90000 00101", label: "Main shop", wabaId: "sample-waba", qualityRating: "GREEN", messagingLimitTier: "TIER_10K", accountStatus: "CONNECTED", isPrimary: true } });

for (const [name, color] of [["New order", "#15803d"], ["Exchange", "#b45309"], ["Bulk enquiry", "#1d4ed8"], ["Payment pending", "#be123c"]]) await db.label.create({ data: { tenantId, name, color } });

const FIRST = "Aarav Priya Rohan Sneha Vikram Ananya Karan Meera Aditya Kavya Rahul Isha Nikhil Pooja Sameer Divya Manav Tara Yash Nisha Farhan Zoya Imran Ayesha Joel Maria Harpreet Simran Dev Lata".split(" ");
const LAST = "Sharma Mehta Iyer Reddy Khan Gupta Das Menon Singh Patel Bose Rao Jain Thomas Kulkarni".split(" ");
const contacts = [];
for (let i = 0; i < 240; i++) {
  const name = `${FIRST[i % FIRST.length]} ${LAST[(i * 7 + Math.floor(i / 30)) % LAST.length]}`;
  const stage = pick(["LEAD", "LEAD", "PROSPECT", "CUSTOMER", "CUSTOMER", "REPEAT_CUSTOMER", "VIP"]);
  const joined = Math.floor(rand() * 60) * DAY + Math.floor(rand() * 20) * HOUR;
  contacts.push(await db.contact.create({ data: { tenantId, name, phoneNumber: `+9190000${String(10000 + i)}`, email: `${name.toLowerCase().replace(" ", ".")}@example.com`, tags: [...new Set([stage === "VIP" ? "vip" : pick(["mumbai", "delhi", "pune", "bengaluru"]), pick(["hoodies", "winter-sale", "new-arrivals", "wholesale"])])], lifecycleStage: stage, optedInAt: ago(joined), optInSource: pick(["Website form", "Store counter", "WhatsApp chat"]), source: pick(["WEBSITE", "WHATSAPP", "INSTAGRAM", "REFERRAL"]), lastInteractionAt: ago(Math.floor(rand() * 9 * 24) * HOUR), optedOut: i % 60 === 59, optedOutAt: i % 60 === 59 ? ago(3 * DAY) : null, createdAt: ago(joined) } }));
}
const vip = await db.contactGroup.create({ data: { tenantId, name: "VIP customers", description: "Bought three times or more", color: "#15803d" } });
await db.contactGroupMember.createMany({ data: contacts.filter((c) => c.lifecycleStage === "VIP" && !c.optedOut).map((c) => ({ tenantId, groupId: vip.id, contactId: c.id })) });

// The chats at the top of the inbox are written out; the rest give the reports some history.
const CHATS = [
  { channel: "WEBCHAT", who: lead, minutes: 4, labels: ["New order"], lines: [["in", "Hi! Is the olive hoodie available in medium?"], ["out", "Hello! Yes, medium is in stock. Would you like it delivered or picked up from the store?"], ["in", "Delivered please, to Pune. How long will it take?"]] },
  { channel: "WHATSAPP", who: agent, minutes: 11, labels: ["Exchange"], lines: [["in", "I got size L but I need XL. Can I exchange it?"], ["out", "Of course. Please keep the tag on. We will send the pickup partner tomorrow."], ["in", "Thank you, that was quick"]] },
  { channel: "INSTAGRAM", who: null, minutes: 19, labels: [], lines: [["in", "Saw your reel. Price of the charcoal travel hoodie?"], ["out", "It is ₹1,899 with free delivery. Shall I send you the size chart?"], ["in", "Yes please"]] },
  { channel: "WHATSAPP", who: lead, minutes: 34, labels: ["Bulk enquiry"], lines: [["in", "We need 60 hoodies with our college logo by 15 January. Is that possible?"], ["out", "Yes, it is. I am preparing a quote with two fabric options."], ["in", "Great, waiting for it"]] },
  { channel: "WHATSAPP", who: agent, minutes: 52, labels: ["Payment pending"], lines: [["out", "Your order is ready. You can pay ₹2,499 with the link we sent."], ["in", "Paying in five minutes"]] },
  { channel: "FACEBOOK", who: agent, minutes: 75, labels: [], lines: [["in", "What time does the store close on Sunday?"], ["out", "We are open until 9 in the evening on Sundays."], ["in", "Perfect"]] },
  { channel: "WHATSAPP", who: lead, minutes: 110, labels: ["New order"], lines: [["in", "Can you deliver a gift wrapped order to Bengaluru?"], ["out", "Yes. Gift wrapping is free this week."], ["in", "Lovely, I will order tonight"]] },
];
const ASK = ["Is this available in black?", "When will my order arrive?", "Do you have a size chart?", "Can I pay on delivery?", "I want to return one item", "Is the winter offer still on?"];
const TELL = ["Yes, it is available. I am sending the link now.", "It is out for delivery and should reach you today.", "Here is the size chart. Most people take their usual size.", "Yes, cash on delivery is available for your area."];
let sent = 0;
const chat = async ({ channel, who, minutes, labels, lines }, contact, gap = 3) => {
  const end = minutes * MIN, begin = end + (lines.length - 1) * gap * MIN;
  const at = (index) => ago(begin - index * gap * MIN);
  const lastIn = lines.map(([way]) => way).lastIndexOf("in"), lastOut = lines.map(([way]) => way).lastIndexOf("out");
  if (channel !== "WHATSAPP") await db.contact.update({ where: { id: contact.id }, data: { channel } });
  await db.conversation.create({ data: { tenantId, contactId: contact.id, channel, channelUserId: channel === "WHATSAPP" ? null : `sample-${contact.id}`, wabaNumberId: channel === "WHATSAPP" ? number.id : null, agentId: who?.id ?? null, teamId: team.id, labels, lastMessageAt: at(lines.length - 1), lastInboundAt: lastIn < 0 ? null : at(lastIn), lastOutboundAt: lastOut < 0 ? null : at(lastOut), firstResponseSeconds: lines[0][0] === "in" ? 40 + Math.floor(rand() * 200) : null, createdAt: at(0), messages: { create: lines.map(([way, content], index) => ({ direction: way === "in" ? "INBOUND" : "OUTBOUND", status: way === "in" ? "DELIVERED" : "READ", content, createdAt: at(index), deliveredAt: at(index), readAt: way === "in" && index === lines.length - 1 && minutes < 40 ? null : at(index), metaMessageId: channel === "WHATSAPP" ? `sample-${sent++}` : null, inboxHumanReply: way === "out" ? true : null })) } } });
};
for (const [index, item] of CHATS.entries()) await chat(item, contacts[index]);
for (let index = CHATS.length; index < 90; index++) {
  const lines = [["in", pick(ASK)], ["out", pick(TELL)], ["in", pick(["Thank you", "Okay, noted", "Great", "Sounds good"])]];
  await chat({ channel: pick(["WHATSAPP", "WHATSAPP", "WHATSAPP", "WEBCHAT", "INSTAGRAM"]), who: pick([lead, agent]), minutes: 150 + Math.floor(rand() * 13.5 * 24 * 60), labels: rand() > 0.6 ? [pick(["New order", "Exchange", "Payment pending"])] : [], lines }, contacts[index]);
}
const rated = await db.conversation.findMany({ where: { tenantId, agentId: { not: null } }, take: 46, include: { contact: true } });
await db.csatResponse.createMany({ data: rated.map((c) => ({ tenantId, conversationId: c.id, contactName: c.contact.name, agentId: c.agentId, agentName: c.agentId === lead.id ? "Arjun Nair" : "Neha Joshi", rating: pick([5, 5, 5, 4, 4, 3]), createdAt: c.lastMessageAt })) });

const template = (name, category, bodyText, buttons) => db.whatsAppTemplate.create({ data: { tenantId, name, category, language: "en", status: "APPROVED", bodyText, footerText: category === "MARKETING" ? "Reply STOP to opt out" : null, buttons, metaTemplateId: `sample-${name}`, samples: { body: ["Priya", "20%"] } } });
const offer = await template("winter_offer", "MARKETING", "Hi {{1}}, our winter hoodies are here. Take {{2}} off your order until Sunday.", [{ type: "QUICK_REPLY", text: "Show me hoodies" }]);
const update = await template("order_update", "UTILITY", "Hi {{1}}, your order {{2}} is on its way.", undefined);
await template("visit_reminder", "UTILITY", "Hi {{1}}, a reminder about your visit on {{2}}.", undefined);
for (const [name, templateId, days, total, read, clicks] of [["Winter hoodie launch", offer.id, 2, 212, 0.81, 0.29], ["Diwali early access", offer.id, 41, 186, 0.77, 0.24], ["Delivery updates, week 51", update.id, 5, 94, 0.92, 0.12]]) {
  const delivered = Math.round(total * 0.97);
  await db.campaign.create({ data: { tenantId, name, type: "BROADCAST", status: "COMPLETED", templateId, targetContacts: JSON.stringify(contacts.slice(0, total).map((c) => c.id)), totalContacts: total, sentCount: total, deliveredCount: delivered, readCount: Math.round(delivered * read), clickCount: Math.round(delivered * clicks), conversionCount: Math.round(delivered * clicks * 0.4), startedAt: ago(days * DAY), completedAt: ago(days * DAY - 12 * MIN), createdAt: ago(days * DAY + 2 * HOUR) } });
}

const catalog = await db.commerceCatalog.create({ data: { tenantId, name: "Winter collection" } });
const goods = [];
for (const [retailerId, title, price, picture] of [["HD-OLV", "Olive utility hoodie", 249900, "olive-utility-hoodie"], ["HD-CHR", "Charcoal travel hoodie", 189900, "charcoal-travel-hoodie"]]) goods.push(await db.catalogProduct.create({ data: { tenantId, catalogId: catalog.id, retailerId, title, price, imageUrl: `${SITE}/demo/sidhita/${picture}.png`, description: "Warm cotton fleece, regular fit." } }));
for (const [index, status] of ["PLACED", "PAID", "PACKED", "SHIPPED", "SHIPPED", "DELIVERED", "DELIVERED", "DELIVERED", "DELIVERED", "PAID", "DELIVERED", "DELIVERED"].entries()) {
  const item = goods[index % 2], quantity = 1 + (index % 3 === 0 ? 1 : 0);
  await db.order.create({ data: { tenantId, contactId: contacts[index].id, status, source: "WHATSAPP", subtotal: item.price * quantity, total: item.price * quantity, createdAt: ago(index * 9 * HOUR + 25 * MIN), items: { create: { productId: item.id, retailerId: item.retailerId, title: item.title, unitPrice: item.price, quantity } } } });
}

const services = [];
for (const [name, durationMinutes, priceInPaisa] of [["Style consultation", 30, 0], ["Custom fitting", 45, 49900], ["Bulk order meeting", 60, 0]]) services.push(await db.service.create({ data: { tenantId, name, durationMinutes, priceInPaisa, description: "At the Bandra store" } }));
const open = { open: true, ranges: [{ start: "10:00", end: "19:00" }] };
await db.bookingSettings.create({ data: { tenantId, weekly: [{ open: false, ranges: [] }, open, open, open, open, open, open], defaultServiceId: services[0].id } });
const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
for (let index = 0; index < 22; index++) {
  const service = services[index % 3], day = Math.floor(index / 3) - 1, scheduledAt = new Date(midnight.getTime() + day * DAY + (10 + (index % 3) * 3) * HOUR);
  if (scheduledAt.getDay() === 0) continue;
  await db.appointment.create({ data: { tenantId, contactId: contacts[20 + index].id, serviceId: service.id, assignedAgentId: index % 2 ? agent.id : lead.id, scheduledAt, durationMinutes: service.durationMinutes, status: day < 0 ? "COMPLETED" : index % 5 === 4 ? "PENDING" : "CONFIRMED", source: "WHATSAPP_FLOW" } });
}

for (const [title, category, content] of [["Delivery times", "FAQ", "Orders placed before 4 pm leave the same day. Metro cities take 2 to 3 days. Other cities take 4 to 6 days."], ["Exchange policy", "POLICY", "You can exchange an unused item within 10 days. Keep the tag on. Pickup is free."], ["Store hours", "HOURS", "The Bandra store is open from 10 am to 9 pm, Monday to Sunday."], ["Size guide", "PRODUCT", "Hoodies are regular fit. Chest: S 38, M 40, L 42, XL 44 inches."]]) await db.knowledgeBaseEntry.create({ data: { tenantId, title, category, content, status: "PUBLISHED", publishedAt: ago(6 * DAY) } });
await db.aiAgent.create({ data: { tenantId, name: "Shop helper", description: "Answers delivery, size and exchange questions", persona: "You are a friendly helper for Urban Loom, a clothing shop. Answer from the shop's documents. If you are not sure, pass the chat to a person.", provider: "anthropic", model: "claude-haiku-5-5", status: "ACTIVE", publishedAt: ago(6 * DAY), isDefault: true } });

const stages = await db.pipelineStage.findMany({ where: { tenantId }, orderBy: { sortOrder: "asc" } });
for (const [index, title] of ["College fest hoodies, 60 pieces", "Office winter gifts", "Café staff uniforms", "Gym merchandise", "School house hoodies", "Startup welcome kits", "Wedding party set", "Running club order", "Hotel staff jackets", "Film crew hoodies"].entries()) {
  const stage = stages[[0, 0, 1, 1, 1, 2, 2, 3, 4, 4][index]];
  await db.lead.create({ data: { tenantId, contactId: contacts[index + 3].id, title, value: [84000, 125000, 38000, 56000, 97000, 142000, 24000, 45000, 110000, 63000][index], probability: stage.winPercent / 100, status: stage.status, pipelineId: stage.pipelineId, stageId: stage.id, stageEnteredAt: ago(index * 11 * HOUR), assigneeId: index % 2 ? agent.id : lead.id, teamId: team.id, closedAt: stage.kind === "WON" ? ago(2 * DAY) : null, closedWonAt: stage.kind === "WON" ? ago(2 * DAY) : null, createdAt: ago((index + 2) * DAY) } });
}

const starter = await db.flowTemplate.findUniqueOrThrow({ where: { slug: "ecommerce-order-tracking" } });
console.log(`Sample shop ready: ${contacts.length} contacts, ${await db.conversation.count({ where: { tenantId } })} chats. Chatbot starter on hand: ${starter.name}`);
await db.$disconnect();
