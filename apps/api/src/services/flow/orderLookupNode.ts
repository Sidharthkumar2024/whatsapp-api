import { prisma } from "@nexaflow/db";
import { orderRef } from "../order.service";
import { interpolate } from "./interpolate";
import { FlowRuntimeError, type NodeHandler } from "./types";

const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
const SHORT_REFERENCE = /^#?([a-z0-9]{6})$/i;
const FULL_ORDER_ID = /^[a-z0-9_-]{7,80}$/i;

export const orderLookupHandler: NodeHandler = {
  type: "LOOKUP_ORDER",
  label: "Look up order status",
  async run(node, ctx) {
    const saveAs = String(node.config.saveAs ?? "").trim() || "order";
    if (!VARIABLE_NAME.test(saveAs)) {
      throw new FlowRuntimeError("Order status needs a variable name of letters, digits or underscores.", node.id);
    }

    const notFound = {
      nextNodeId: node.branches?.not_found ?? null,
      vars: { [saveAs]: { found: false, reference: null, status: null } },
      trail: { outcome: "not_found" },
    };
    if (!ctx.contactId || !ctx.conversationId) return notFound;

    const referenceTemplate = String(node.config.orderReference ?? "").trim();
    const reference = interpolate(referenceTemplate, ctx.vars).trim();
    const shortReference = reference.match(SHORT_REFERENCE)?.[1];
    const useLatest = !referenceTemplate;
    if (!useLatest && !shortReference && !FULL_ORDER_ID.test(reference)) return notFound;

    const conversation = await prisma.conversation.findFirst({
      where: {
        id: ctx.conversationId,
        tenantId: ctx.tenantId,
        contactId: ctx.contactId,
        contact: { tenantId: ctx.tenantId },
        channel: "WHATSAPP",
      },
      select: { id: true },
    });
    if (!conversation) return notFound;

    const matches = await prisma.order.findMany({
      where: {
        tenantId: ctx.tenantId,
        contactId: ctx.contactId,
        ...(useLatest ? {} : { id: shortReference ? { endsWith: shortReference, mode: "insensitive" } : reference }),
      },
      select: { id: true, status: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: shortReference ? 2 : 1,
    });
    if (matches.length !== 1) return notFound;

    const [order] = matches;
    return {
      nextNodeId: node.branches?.found ?? null,
      vars: { [saveAs]: { found: true, reference: orderRef(order.id), status: order.status } },
      trail: { outcome: "found" },
    };
  },
};
