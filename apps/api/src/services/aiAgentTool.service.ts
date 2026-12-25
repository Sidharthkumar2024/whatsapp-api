import { enqueueBusinessWhatsAppAlert } from "./businessWhatsAppAlerts.service";
import { prisma, LeadStatus } from "@nexaflow/db";
import { assertSlotBookable, getBookingSettings, withBookingLock } from "./booking.service";
import { zonedToUtc } from "./bookingSlots";
import { pickNextAgent } from "./routing.service";
import { getOrder } from "./order.service";

// T-052 slice 3: AI Agent tool dispatch.
//
// The runner (slice 2) returns `toolCalls: [{tool, arguments}]` without
// executing anything. This service is the bridge: given a tool key +
// arguments, it calls the appropriate existing service or writes the
// appropriate Prisma record. It NEVER bypasses the agent's allowlist —
// the caller MUST pass `allowedTools` (from `agent.tools`) and we
// reject anything outside it as defense in depth, even though the
// runner already filters.
//
// Design — every handler:
//   - Is tenant-scoped (only writes to ctx.tenantId; refuses if the
//     requested entity belongs to a different tenant)
//   - Returns `{ok: true, result}` or `{ok: false, error: string}`
//     — no throws into the caller. The flow node catches this and
//     puts the result into a flow variable so downstream nodes can
//     branch on success/failure.
//   - Is side-effect-only on the happy path. We don't currently send
//     WhatsApp messages from tools (the agent's text reply handles
//     the "what we say"; tools handle the "what we do"). SEND_TEMPLATE
//     is the lone exception and intentionally minimal.
//
// Adding a new tool: extend `ALLOWED_TOOLS` in aiAgent.service AND add
// a case below. Failing to do both yields a "Tool X is not in the
// agent's allowlist" error from this dispatcher, surfacing the gap
// at write-time rather than at run-time.

export interface ToolDispatchContext {
  tenantId: string;
  contactId: string | null;
  conversationId: string | null;
  allowedTools: string[];
  /** Tells chatbots about a new lead, tag or booking. Off inside a chatbot, so a bot cannot start itself again. */
  startsChatbots?: boolean;
}

function startChatbots(ctx: ToolDispatchContext, event: { trigger: "lead_created" | "tag_added" | "appointment_booked"; tag?: string; initialVars?: Record<string, unknown> }) {
  if (!ctx.startsChatbots) return;
  // Loaded on use: the trigger service itself starts the AI agent.
  void import("./flow/flowTrigger.service")
    .then(({ dispatchFlowTriggers }) => dispatchFlowTriggers({ tenantId: ctx.tenantId, contactId: ctx.contactId, conversationId: ctx.conversationId, ...event }))
    .catch((err) => console.error("[ai-agent] chatbot trigger failed", err));
}

export interface ToolDispatchInput {
  tool: string;
  arguments: Record<string, unknown>;
}

export interface ToolDispatchSuccess {
  ok: true;
  tool: string;
  result: Record<string, unknown>;
}

export interface ToolDispatchFailure {
  ok: false;
  tool: string;
  error: string;
}

export type ToolDispatchResult = ToolDispatchSuccess | ToolDispatchFailure;

function readString(args: Record<string, unknown>, key: string): string | null {
  const v = args[key];
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  return trimmed.length ? trimmed : null;
}

function fail(tool: string, error: string): ToolDispatchFailure {
  return { ok: false, tool, error };
}
function ok(tool: string, result: Record<string, unknown>): ToolDispatchSuccess {
  return { ok: true, tool, result };
}

// --------------------------------------------------------------------------
// Tool implementations
// --------------------------------------------------------------------------

async function createLead(
  ctx: ToolDispatchContext,
  args: Record<string, unknown>,
): Promise<ToolDispatchResult> {
  if (!ctx.contactId) {
    return fail("CREATE_LEAD", "No contact in context.");
  }
  const title = readString(args, "title") ?? "Lead from AI agent";
  // Schema uses `description`, not `notes` — accept either arg name
  // from the model since training data leans on "notes".
  const description = readString(args, "description") ?? readString(args, "notes");
  try {
    const lead = await prisma.lead.create({
      data: {
        tenantId: ctx.tenantId,
        contactId: ctx.contactId,
        title,
        status: LeadStatus.NEW,
        ...(description ? { description } : {}),
      },
    });
    startChatbots(ctx, { trigger: "lead_created", initialVars: { leadId: lead.id, leadTitle: lead.title, source: "ai_agent" } });
    return ok("CREATE_LEAD", { leadId: lead.id, title: lead.title });
  } catch (err) {
    return fail(
      "CREATE_LEAD",
      err instanceof Error ? err.message : "Failed to create lead.",
    );
  }
}

async function addTag(
  ctx: ToolDispatchContext,
  args: Record<string, unknown>,
): Promise<ToolDispatchResult> {
  if (!ctx.contactId) return fail("ADD_TAG", "No contact in context.");
  const tag = readString(args, "tag");
  if (!tag) return fail("ADD_TAG", "Missing 'tag' argument.");
  // Reuse the contact model directly (mirrors flow ADD_TAG handler).
  const contact = await prisma.contact.findFirst({
    where: { id: ctx.contactId, tenantId: ctx.tenantId },
  });
  if (!contact) return fail("ADD_TAG", "Contact not found in tenant scope.");
  if (contact.tags.includes(tag)) {
    return ok("ADD_TAG", { tag, alreadyPresent: true });
  }
  await prisma.contact.update({
    where: { id: contact.id },
    data: { tags: [...contact.tags, tag] },
  });
  startChatbots(ctx, { trigger: "tag_added", tag });
  return ok("ADD_TAG", { tag, alreadyPresent: false });
}

async function bookAppointment(
  ctx: ToolDispatchContext,
  args: Record<string, unknown>,
): Promise<ToolDispatchResult> {
  if (!ctx.contactId) {
    return fail("BOOK_APPOINTMENT", "No contact in context.");
  }
  const serviceId = readString(args, "serviceId");
  // Accept both arg names: schema uses `scheduledAt`, but the model
  // training data biases toward `startAt`. Either is fine.
  const scheduledAtRaw =
    readString(args, "scheduledAt") ?? readString(args, "startAt");
  if (!serviceId) {
    return fail("BOOK_APPOINTMENT", "Missing 'serviceId' argument.");
  }
  if (!scheduledAtRaw) {
    return fail("BOOK_APPOINTMENT", "Missing 'scheduledAt' (or 'startAt') argument.");
  }
  // A time without an offset is the business's local time, not the server's.
  const local = scheduledAtRaw.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  const scheduledAt = local
    ? zonedToUtc(local[1], local[2], (await getBookingSettings(ctx.tenantId)).timezone)
    : new Date(scheduledAtRaw);
  if (Number.isNaN(scheduledAt.getTime())) {
    return fail("BOOK_APPOINTMENT", "'scheduledAt' must be an ISO datetime.");
  }
  // Tenant-scope check — the service must belong to the same tenant or
  // the agent could book against another tenant's services.
  const service = await prisma.service.findFirst({
    where: { id: serviceId, tenantId: ctx.tenantId, isActive: true },
  });
  if (!service) {
    return fail(
      "BOOK_APPOINTMENT",
      "Service not found or belongs to another tenant.",
    );
  }
  // The service sets the length; the model can't stretch or shrink a booking.
  const durationMinutes = service.durationMinutes;
  const contactId = ctx.contactId;
  try {
    // Same guard as every other booking path (ADR-091): under the tenant's
    // booking lock, only a free time is taken, and with booking staff it goes
    // to the fairest free person. A refusal goes back to the model as an error
    // so it can offer another time.
    const appointment = await withBookingLock(ctx.tenantId, async (tx) => {
      const { staffUserId } = await assertSlotBookable(tx, ctx.tenantId, {
        startsAt: scheduledAt, durationMinutes, serviceId: service.id,
      });
      return tx.appointment.create({
        data: {
          tenantId: ctx.tenantId,
          contactId,
          serviceId: service.id,
          scheduledAt,
          durationMinutes,
          status: "PENDING",
          source: "WHATSAPP_FLOW",
          assignedAgentId: staffUserId,
          notes: readString(args, "notes") ?? undefined,
        },
      });
    });
    void enqueueBusinessWhatsAppAlert({
      tenantId: ctx.tenantId,
      eventType: "APPOINTMENT_BOOKED",
      referenceId: appointment.id,
      details: `${service.name} · ${appointment.scheduledAt.toISOString()}`,
    });
    startChatbots(ctx, {
      trigger: "appointment_booked",
      initialVars: { appointmentId: appointment.id, serviceName: service.name, scheduledAt: appointment.scheduledAt.toISOString() },
    });
    return ok("BOOK_APPOINTMENT", {
      appointmentId: appointment.id,
      scheduledAt: appointment.scheduledAt.toISOString(),
      durationMinutes: appointment.durationMinutes,
    });
  } catch (err) {
    return fail(
      "BOOK_APPOINTMENT",
      err instanceof Error ? err.message : "Failed to create appointment.",
    );
  }
}

async function transferToHuman(
  ctx: ToolDispatchContext,
  _args: Record<string, unknown>,
): Promise<ToolDispatchResult> {
  if (!ctx.conversationId) {
    return fail("TRANSFER_TO_HUMAN", "No conversation in context.");
  }
  const agentId = await pickNextAgent(ctx.tenantId, { conversationId: ctx.conversationId });
  if (!agentId) {
    return fail("TRANSFER_TO_HUMAN", "No eligible human agent available.");
  }
  await prisma.conversation.update({
    where: { id: ctx.conversationId, tenantId: ctx.tenantId },
    data: { agentId },
  });
  return ok("TRANSFER_TO_HUMAN", { assignedAgentId: agentId });
}

async function lookupContact(
  ctx: ToolDispatchContext,
  args: Record<string, unknown>,
): Promise<ToolDispatchResult> {
  const phone = readString(args, "phone");
  const email = readString(args, "email");
  if (!phone && !email) {
    return fail("LOOKUP_CONTACT", "Provide 'phone' or 'email'.");
  }
  const contact = await prisma.contact.findFirst({
    where: {
      tenantId: ctx.tenantId,
      ...(phone ? { phoneNumber: phone } : {}),
      ...(email ? { email } : {}),
    },
    select: {
      id: true,
      name: true,
      phoneNumber: true,
      email: true,
      tags: true,
    },
  });
  if (!contact) return ok("LOOKUP_CONTACT", { found: false });
  return ok("LOOKUP_CONTACT", { found: true, ...contact });
}

async function lookupOrder(
  ctx: ToolDispatchContext,
  args: Record<string, unknown>,
): Promise<ToolDispatchResult> {
  const orderId = readString(args, "orderId");
  if (!orderId) return fail("LOOKUP_ORDER", "Missing 'orderId' argument.");
  let order;
  try {
    order = await getOrder(ctx.tenantId, orderId);
  } catch {
    // Not found or belongs to another tenant — mask both as "not found"
    // rather than leaking which case it was.
    return ok("LOOKUP_ORDER", { found: false });
  }
  // Privacy boundary: a customer-facing agent may only see its own contact's
  // orders, even though the order is tenant-scoped-valid. This stops the
  // model from being tricked into disclosing another customer's order by ID
  // guess within the same tenant.
  if (ctx.contactId && order.contactId && order.contactId !== ctx.contactId) {
    return ok("LOOKUP_ORDER", { found: false });
  }
  return ok("LOOKUP_ORDER", {
    found: true,
    orderId: order.id,
    status: order.status,
    currency: order.currency,
    total: order.total,
    itemCount: order.itemCount,
    items: order.items.map((i) => ({
      title: i.title,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
    })),
    createdAt: order.createdAt,
  });
}

async function sendTemplate(
  ctx: ToolDispatchContext,
  args: Record<string, unknown>,
): Promise<ToolDispatchResult> {
  const templateName = readString(args, "templateName");
  if (!templateName) {
    return fail("SEND_TEMPLATE", "Missing 'templateName' argument.");
  }
  // Tool dispatch only verifies the template exists for this tenant.
  // Actually firing the WhatsApp template send is handled by the
  // existing SEND_TEMPLATE flow node — operators wire AI_AGENT → SEND_TEMPLATE
  // when they want the agent to trigger one. Doing the send here would
  // duplicate the WABA / throttle / wallet plumbing.
  const template = await prisma.whatsAppTemplate.findFirst({
    where: { tenantId: ctx.tenantId, name: templateName },
    select: { id: true, name: true, status: true },
  });
  if (!template) {
    return fail("SEND_TEMPLATE", `Template "${templateName}" not found.`);
  }
  return ok("SEND_TEMPLATE", {
    templateId: template.id,
    templateName: template.name,
    status: template.status,
    sent: false,
    note: "Template resolved but NOT sent; wire AI_AGENT → SEND_TEMPLATE flow node to actually send.",
  });
}

// --------------------------------------------------------------------------
// Public dispatcher
// --------------------------------------------------------------------------

const TOOL_REGISTRY: Record<
  string,
  (ctx: ToolDispatchContext, args: Record<string, unknown>) => Promise<ToolDispatchResult>
> = {
  CREATE_LEAD: createLead,
  ADD_TAG: addTag,
  BOOK_APPOINTMENT: bookAppointment,
  TRANSFER_TO_HUMAN: transferToHuman,
  LOOKUP_CONTACT: lookupContact,
  LOOKUP_ORDER: lookupOrder,
  SEND_TEMPLATE: sendTemplate,
};

export async function dispatchAgentTool(
  ctx: ToolDispatchContext,
  input: ToolDispatchInput,
): Promise<ToolDispatchResult> {
  const toolKey = input.tool.toUpperCase();

  // Defense-in-depth: even though the runner filters tool calls against
  // the agent's allowlist, the dispatcher independently rejects anything
  // not on `ctx.allowedTools`. The two layers exist so an operator who
  // calls dispatchAgentTool directly (e.g. from a custom flow node)
  // can't accidentally bypass the agent's permissions.
  if (!ctx.allowedTools.includes(toolKey)) {
    return fail(toolKey, `Tool ${toolKey} is not in the agent's allowlist.`);
  }
  const impl = TOOL_REGISTRY[toolKey];
  if (!impl) {
    return fail(toolKey, `Tool ${toolKey} has no registered handler.`);
  }
  try {
    return await impl(ctx, input.arguments ?? {});
  } catch (err) {
    return fail(toolKey, err instanceof Error ? err.message : String(err));
  }
}

export const __test__ = { TOOL_REGISTRY };
