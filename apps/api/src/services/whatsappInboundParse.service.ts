// Pure parsers for the non-media inbound WhatsApp message types — location,
// contacts and reactions. The webhook stores the *bytes* of media (see
// whatsappMediaDownload.service); these types carry their payload inline, so
// there's nothing to download — we just need to read them out of the Meta
// message and turn them into something the inbox can show.
//
// `describeInbound` produces the human-readable `content` string to store when
// there's no dedicated column (location coords etc.), so an incoming location
// stops rendering as a bare "[location]" placeholder. Everything here is pure
// and side-effect free so the webhook can call it inline.

export interface InboundLocation {
  latitude: number;
  longitude: number;
  name?: string;
  address?: string;
}

export interface InboundContact {
  name: string;
  phone: string | null;
}

export interface InboundReaction {
  messageId: string;
  /** null when the customer *removed* their reaction (Meta sends empty emoji). */
  emoji: string | null;
}

interface MetaInbound {
  type: string;
  location?: { latitude?: number; longitude?: number; name?: string; address?: string };
  contacts?: Array<{
    name?: { formatted_name?: string; first_name?: string; last_name?: string };
    phones?: Array<{ phone?: string; wa_id?: string }>;
  }>;
  reaction?: { message_id?: string; emoji?: string };
  order?: {
    catalog_id?: string;
    text?: string;
    product_items?: Array<{ product_retailer_id?: string; quantity?: number | string; item_price?: number | string; currency?: string }>;
  };
}

export interface InboundCart {
  catalogId: string | null;
  note: string | null;
  currency: string;
  items: Array<{ retailerId: string; quantity: number; unitPrice: number }>; // unitPrice in minor units
}

/** A cart the customer sent from the catalog. Bad lines are skipped; at most 100. */
export function extractInboundCart(msg: MetaInbound): InboundCart | null {
  if (msg.type !== "order" || !msg.order) return null;
  const items: InboundCart["items"] = [];
  let currency = "";
  for (const p of msg.order.product_items ?? []) {
    const retailerId = typeof p.product_retailer_id === "string" ? p.product_retailer_id.trim().slice(0, 100) : "";
    const quantity = Math.floor(Number(p.quantity));
    const price = Number(p.item_price);
    if (!retailerId || !Number.isFinite(quantity) || quantity < 1 || quantity > 1000 || !Number.isFinite(price) || price < 0) continue;
    if (!currency && typeof p.currency === "string") currency = p.currency.trim().toUpperCase().slice(0, 3);
    items.push({ retailerId, quantity, unitPrice: Math.round(price * 100) });
    if (items.length >= 100) break;
  }
  if (!items.length) return null;
  return {
    catalogId: typeof msg.order.catalog_id === "string" ? msg.order.catalog_id.slice(0, 64) : null,
    note: typeof msg.order.text === "string" && msg.order.text.trim() ? msg.order.text.trim().slice(0, 1000) : null,
    currency: /^[A-Z]{3}$/.test(currency) ? currency : "INR",
    items,
  };
}

export function mapsLink(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}

export function extractInboundLocation(msg: MetaInbound): InboundLocation | null {
  const l = msg.location;
  if (!l || typeof l.latitude !== "number" || typeof l.longitude !== "number") return null;
  return {
    latitude: l.latitude,
    longitude: l.longitude,
    ...(l.name ? { name: l.name } : {}),
    ...(l.address ? { address: l.address } : {}),
  };
}

export function extractInboundContacts(msg: MetaInbound): InboundContact[] | null {
  if (!msg.contacts || msg.contacts.length === 0) return null;
  return msg.contacts.map((c) => {
    const name =
      c.name?.formatted_name?.trim() ||
      [c.name?.first_name, c.name?.last_name].filter(Boolean).join(" ").trim() ||
      "Unknown contact";
    const phone = c.phones?.[0]?.phone ?? c.phones?.[0]?.wa_id ?? null;
    return { name, phone };
  });
}

export function extractInboundReaction(msg: MetaInbound): InboundReaction | null {
  const r = msg.reaction;
  if (!r || !r.message_id) return null;
  return { messageId: r.message_id, emoji: r.emoji && r.emoji.length > 0 ? r.emoji : null };
}

/**
 * A display string for an inline (non-media) message type, for the `content`
 * column. Returns null for types this module doesn't own (text/media/etc.).
 */
export function describeInbound(msg: MetaInbound): string | null {
  switch (msg.type) {
    case "location": {
      const loc = extractInboundLocation(msg);
      if (!loc) return null;
      const label = loc.name || loc.address || "Location";
      return `📍 ${label}\n${mapsLink(loc.latitude, loc.longitude)}`;
    }
    case "contacts": {
      const contacts = extractInboundContacts(msg);
      if (!contacts) return null;
      return contacts
        .map((c) => `👤 ${c.name}${c.phone ? ` (${c.phone})` : ""}`)
        .join("\n");
    }
    case "reaction": {
      const rx = extractInboundReaction(msg);
      if (!rx) return null;
      return rx.emoji ? `Reacted ${rx.emoji}` : "Removed a reaction";
    }
    case "order": {
      const cart = extractInboundCart(msg);
      if (!cart) return "🛒 Sent a cart";
      const count = cart.items.reduce((n, i) => n + i.quantity, 0);
      const total = cart.items.reduce((n, i) => n + i.unitPrice * i.quantity, 0) / 100;
      return `🛒 Sent a cart: ${count} item${count === 1 ? "" : "s"}, ${cart.currency} ${total.toLocaleString("en-IN", { maximumFractionDigits: 2 })}${cart.note ? `\n${cart.note}` : ""}`;
    }
    default:
      return null;
  }
}
