// =====================================================================
// WhatsApp Cloud API interactive-message component limits (Meta policy).
// Single source of truth for builder character counters + server-side
// validation, so the chatbot/message builder can never produce a payload Meta
// will reject. Refs: Meta Cloud API "Interactive messages" (list, reply
// buttons, cta_url) and text message body.
// =====================================================================

export const WA_LIMITS = {
  text: { body: 4096 },
  list: {
    headerText: 60,
    bodyText: 4096,
    footerText: 60,
    buttonText: 20,
    sections: 10,
    sectionTitle: 24,
    rowsTotal: 10,
    rowTitle: 24,
    rowDescription: 72,
  },
  buttons: {
    headerText: 60,
    bodyText: 1024,
    footerText: 60,
    buttons: 3,
    buttonTitle: 20,
  },
  ctaUrl: {
    headerText: 60,
    bodyText: 1024,
    footerText: 60,
    buttonText: 20,
  },
} as const;

function over(label: string, value: string | undefined | null, max: number): string | null {
  const len = (value ?? "").length;
  return len > max ? `${label} is ${len}/${max} characters (max ${max}).` : null;
}

export interface WaListMessage {
  headerText?: string;
  bodyText: string;
  footerText?: string;
  buttonText: string;
  sections: { title?: string; rows: { title: string; description?: string }[] }[];
}

/** Pure: returns human-readable violation messages ([] = valid) for a list message. */
export function validateListMessage(m: WaListMessage): string[] {
  const errs: string[] = [];
  const L = WA_LIMITS.list;
  for (const e of [
    over("List header", m.headerText, L.headerText),
    over("List body", m.bodyText, L.bodyText),
    over("List footer", m.footerText, L.footerText),
    over("List button text", m.buttonText, L.buttonText),
  ]) {
    if (e) errs.push(e);
  }
  if (!m.bodyText?.trim()) errs.push("List body is required.");
  if (!m.buttonText?.trim()) errs.push("List button text is required.");
  if (m.sections.length > L.sections) {
    errs.push(`Too many sections (${m.sections.length}/${L.sections}).`);
  }
  const totalRows = m.sections.reduce((n, s) => n + s.rows.length, 0);
  if (totalRows > L.rowsTotal) errs.push(`Too many list options (${totalRows}/${L.rowsTotal}).`);
  if (totalRows === 0) errs.push("Add at least one list option.");
  m.sections.forEach((s, si) => {
    const t = over(`Section ${si + 1} title`, s.title, L.sectionTitle);
    if (t) errs.push(t);
    s.rows.forEach((r, ri) => {
      if (!r.title?.trim()) errs.push(`Option ${si + 1}.${ri + 1} title is required.`);
      const rt = over(`Option ${si + 1}.${ri + 1} title`, r.title, L.rowTitle);
      if (rt) errs.push(rt);
      const rd = over(`Option ${si + 1}.${ri + 1} description`, r.description, L.rowDescription);
      if (rd) errs.push(rd);
    });
  });
  return errs;
}

/**
 * Pure: the first thing Meta would reject in a chatbot's interactive step, or
 * null. The builder and the publish check both use this, so they agree.
 * Text with {{variables}} is measured when it is sent, not here.
 */
export function interactiveStepProblem(type: string, config: Record<string, unknown>): string | null {
  const spec = type === "BUTTONS" ? WA_LIMITS.buttons : type === "LIST" ? WA_LIMITS.list : type === "CTA_URL" ? WA_LIMITS.ctaUrl : null;
  if (!spec) return null;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const tooLong = (label: string, value: unknown, max: number) => {
    const current = text(value);
    return !current.includes("{{") && current.length > max ? `Shorten the ${label} to ${max} characters (now ${current.length}).` : null;
  };
  if (!text(config.body)) return "Write the message text.";
  const shared = tooLong("message text", config.body, spec.bodyText) ??
    tooLong("header", config.header, spec.headerText) ?? tooLong("footer", config.footer, spec.footerText);
  if (shared) return shared;
  const items = (value: unknown) => (Array.isArray(value) ? value : []) as Array<{ title?: unknown; description?: unknown } | null>;

  if (type === "BUTTONS") {
    const buttons = items(config.buttons);
    if (buttons.length < 1 || buttons.length > WA_LIMITS.buttons.buttons) return `Use 1 to ${WA_LIMITS.buttons.buttons} reply buttons.`;
    const seen = new Set<string>();
    for (const [index, button] of buttons.entries()) {
      const title = text(button?.title);
      if (!title) return `Add a title to button ${index + 1}.`;
      const long = tooLong(`title of button ${index + 1}`, title, WA_LIMITS.buttons.buttonTitle);
      if (long) return long;
      if (seen.has(title)) return `Give each button a different title ("${title}" is used twice).`;
      seen.add(title);
    }
    return null;
  }
  if (type === "LIST") {
    const rows = items(config.rows);
    if (rows.length < 1 || rows.length > WA_LIMITS.list.rowsTotal) return `Use 1 to ${WA_LIMITS.list.rowsTotal} list choices.`;
    for (const [index, row] of rows.entries()) {
      if (!text(row?.title)) return `Add a title to choice ${index + 1}.`;
      const long = tooLong(`title of choice ${index + 1}`, row?.title, WA_LIMITS.list.rowTitle) ??
        tooLong(`description of choice ${index + 1}`, row?.description, WA_LIMITS.list.rowDescription);
      if (long) return long;
    }
    return tooLong("list button", config.buttonLabel, WA_LIMITS.list.buttonText) ??
      tooLong("section title", config.sectionTitle, WA_LIMITS.list.sectionTitle);
  }
  const url = text(config.url);
  if (!url.includes("{{") && !/^https?:\/\/[^\s/]+/.test(url)) return "Add the full web address, starting with https://.";
  return tooLong("button text", config.displayText, WA_LIMITS.ctaUrl.buttonText);
}

export interface WaButtonsMessage {
  bodyText: string;
  footerText?: string;
  buttons: { title: string }[];
}

/** Pure: returns violation messages ([] = valid) for a reply-buttons message. */
export function validateButtonsMessage(m: WaButtonsMessage): string[] {
  const errs: string[] = [];
  const B = WA_LIMITS.buttons;
  const e1 = over("Body", m.bodyText, B.bodyText);
  if (e1) errs.push(e1);
  const e2 = over("Footer", m.footerText, B.footerText);
  if (e2) errs.push(e2);
  if (!m.bodyText?.trim()) errs.push("Body is required.");
  if (m.buttons.length === 0) errs.push("Add at least one button.");
  if (m.buttons.length > B.buttons) errs.push(`Too many buttons (${m.buttons.length}/${B.buttons}).`);
  m.buttons.forEach((b, i) => {
    if (!b.title?.trim()) errs.push(`Button ${i + 1} title is required.`);
    const t = over(`Button ${i + 1} title`, b.title, B.buttonTitle);
    if (t) errs.push(t);
  });
  return errs;
}

/** Pure: returns violation messages ([] = valid) for a plain text message. */
export function validateTextMessage(body: string): string[] {
  const errs: string[] = [];
  if (!body?.trim()) errs.push("Message text is required.");
  const e = over("Message text", body, WA_LIMITS.text.body);
  if (e) errs.push(e);
  return errs;
}

// ---------------------------------------------------------------------
// Media (Meta Cloud API media policy): allowed MIME types + max size per
// media kind. Used to validate uploads for Image/Video/Document/Audio nodes
// before they are stored / sent.
// ---------------------------------------------------------------------

export const WA_MEDIA = {
  image: { maxBytes: 5 * 1024 * 1024, mime: ["image/jpeg", "image/png"] },
  video: { maxBytes: 16 * 1024 * 1024, mime: ["video/mp4", "video/3gpp"] },
  audio: {
    maxBytes: 16 * 1024 * 1024,
    mime: ["audio/aac", "audio/mp4", "audio/mpeg", "audio/amr", "audio/ogg"],
  },
  document: {
    maxBytes: 100 * 1024 * 1024,
    mime: [
      "application/pdf",
      "application/msword",
      "application/vnd.ms-excel",
      "application/vnd.ms-powerpoint",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "text/plain",
    ],
  },
  sticker: { maxBytes: 100 * 1024, mime: ["image/webp"] },
} as const;

export type WaMediaKind = keyof typeof WA_MEDIA;

function humanBytes(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1048576).toFixed(bytes % 1048576 === 0 ? 0 : 1)}MB`
    : `${Math.round(bytes / 1024)}KB`;
}

/** Pure: returns violation messages ([] = valid) for a media upload. */
export function validateMediaUpload(
  kind: WaMediaKind,
  mimeType: string,
  sizeBytes: number,
): string[] {
  const errs: string[] = [];
  const spec = WA_MEDIA[kind];
  if (!spec) {
    return [`Unknown media kind "${kind}".`];
  }
  if (!(spec.mime as readonly string[]).includes(mimeType)) {
    errs.push(`${kind} type "${mimeType}" is not allowed. Allowed: ${spec.mime.join(", ")}.`);
  }
  if (sizeBytes <= 0) {
    errs.push("File is empty.");
  } else if (sizeBytes > spec.maxBytes) {
    errs.push(`${kind} is ${humanBytes(sizeBytes)} (max ${humanBytes(spec.maxBytes)}).`);
  }
  return errs;
}

export const WA_TEMPLATE_BUTTON_LIMITS = {
  total: 10,
  carouselCard: 2,
  QUICK_REPLY: 10,
  URL: 2,
  PHONE_NUMBER: 1,
  COPY_CODE: 1,
  OTP: 1,
  CATALOG: 1,
  MPM: 1,
  ORDER_DETAILS: 1,
} as const;

export function hasGroupedTemplateButtons(buttons: readonly { type: string }[]): boolean {
  let transitions = 0;
  for (let index = 1; index < buttons.length; index++) {
    if ((buttons[index].type === "QUICK_REPLY") !== (buttons[index - 1].type === "QUICK_REPLY")) transitions++;
  }
  return transitions <= 1;
}
