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
    bodyText: 1024,
    footerText: 60,
    buttonText: 20,
    sections: 10,
    sectionTitle: 24,
    rowsTotal: 10,
    rowTitle: 24,
    rowDescription: 72,
  },
  buttons: {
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
