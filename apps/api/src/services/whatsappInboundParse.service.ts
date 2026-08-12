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
    default:
      return null;
  }
}
