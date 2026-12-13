import { AppointmentStatus, Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getConnectorCredential } from "./integrationCredential.service";
import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";

const MAX_CONTACTS = 5_000;
const MAX_APPOINTMENTS = 500;

function normalizedPhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[^\d+]/g, "").replace(/^\+/, "");
  return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
}

function sheetSettings(config: Record<string, unknown>) {
  const spreadsheetId = typeof config.spreadsheetId === "string"
    ? config.spreadsheetId.trim()
    : "";
  if (!/^[A-Za-z0-9_-]{10,}$/.test(spreadsheetId)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A valid Google spreadsheetId is required.");
  }
  const range = typeof config.range === "string" && config.range.trim()
    ? config.range.trim()
    : "Contacts!A:D";
  return { spreadsheetId, range };
}

async function googleJson(tenantId: string, integrationId: string, provider: "GOOGLE_SHEETS" | "GOOGLE_CALENDAR", url: string, token: string, init?: RequestInit) {
  await assertOwnedIntegrationDispatchAllowed(tenantId, integrationId, provider);
  const response = await fetch(url, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const nested = body.error as { message?: string } | undefined;
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      502,
      `Google connector failed: ${nested?.message ?? `HTTP ${response.status}`}`,
    );
  }
  return body;
}

function rowValue(row: unknown[], index: number): string {
  const value = row[index];
  return typeof value === "string" ? value.trim() : String(value ?? "").trim();
}

/** Raw cell values of the connected sheet (OAuth), for "send per new row" (ADR-084). */
export async function readSheetValuesOAuth(tenantId: string, integrationId: string, range?: string): Promise<string[][]> {
  const { token, config } = await getConnectorCredential(tenantId, integrationId);
  const settings = sheetSettings({ ...config, ...(range ? { range } : {}) });
  const body = await googleJson(tenantId, integrationId, "GOOGLE_SHEETS",
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(settings.spreadsheetId)}/values/${encodeURIComponent(settings.range)}`,
    token,
  );
  const values = Array.isArray(body.values) ? (body.values as unknown[][]) : [];
  return values.map((row) => (Array.isArray(row) ? row.map((v) => (typeof v === "string" ? v : String(v ?? ""))) : []));
}

/**
 * Append one row (flow step "Google Sheets: add row", ADR-085). RAW input so
 * a customer's text like "=HYPERLINK(...)" is stored as text, not run as a
 * formula.
 */
export async function appendSheetRowOAuth(tenantId: string, integrationId: string, tab: string | null, cells: string[]): Promise<void> {
  const { token, config, provider } = await getConnectorCredential(tenantId, integrationId);
  if (provider !== "GOOGLE_SHEETS") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "That connection isn't a Google sheet.");
  const { spreadsheetId } = sheetSettings(config);
  const range = tab?.trim() || "A1";
  await googleJson(tenantId, integrationId, "GOOGLE_SHEETS",
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    token,
    { method: "POST", body: JSON.stringify({ majorDimension: "ROWS", values: [cells] }) },
  );
}

export async function syncGoogleSheetsOAuth(
  tenantId: string,
  integrationId: string,
  direction: "IMPORT" | "EXPORT",
) {
  const { token, config } = await getConnectorCredential(tenantId, integrationId);
  const { spreadsheetId, range } = sheetSettings(config);
  const endpoint = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}`;

  if (direction === "EXPORT") {
    const contacts = await prisma.contact.findMany({
      where: { tenantId, mergedIntoId: null },
      select: { name: true, phoneNumber: true, email: true, tags: true },
      orderBy: { createdAt: "asc" },
      take: MAX_CONTACTS,
    });
    await googleJson(tenantId, integrationId, "GOOGLE_SHEETS", `${endpoint}?valueInputOption=RAW`, token, {
      method: "PUT",
      body: JSON.stringify({
        range,
        majorDimension: "ROWS",
        values: [
          ["Name", "Phone", "Email", "Tags"],
          ...contacts.map((contact) => [
            contact.name,
            contact.phoneNumber,
            contact.email ?? "",
            contact.tags.join(","),
          ]),
        ],
      }),
    });
    return { direction, exported: contacts.length, range };
  }

  const body = await googleJson(tenantId, integrationId, "GOOGLE_SHEETS", endpoint, token);
  const values = Array.isArray(body.values) ? body.values as unknown[][] : [];
  if (values.length < 2) return { direction, imported: 0, created: 0, updated: 0, skipped: 0 };
  const headers = values[0].map((value) => String(value).trim().toLowerCase().replace(/\s+/g, "_"));
  const phoneIndex = headers.findIndex((header) => ["phone", "phone_number", "mobile", "whatsapp"].includes(header));
  if (phoneIndex < 0) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The sheet needs a phone column.");
  const nameIndex = headers.findIndex((header) => ["name", "full_name", "contact_name"].includes(header));
  const emailIndex = headers.indexOf("email");
  const tagsIndex = headers.findIndex((header) => ["tag", "tags"].includes(header));
  const parsed = values.slice(1, MAX_CONTACTS + 1).map((row) => ({
    phoneNumber: normalizedPhone(rowValue(row, phoneIndex)),
    name: nameIndex >= 0 ? rowValue(row, nameIndex) : "",
    email: emailIndex >= 0 ? rowValue(row, emailIndex) : "",
    tags: tagsIndex >= 0
      ? rowValue(row, tagsIndex).split(/[;,|]/).map((tag) => tag.trim()).filter(Boolean).slice(0, 20)
      : [],
  }));
  const phones = parsed.flatMap((row) => row.phoneNumber ? [row.phoneNumber] : []);
  const existing = await prisma.contact.findMany({
    where: { tenantId, phoneNumber: { in: phones } },
    select: { id: true, phoneNumber: true, tags: true },
  });
  const byPhone = new Map(existing.map((contact) => [contact.phoneNumber, contact]));
  let created = 0;
  let updated = 0;
  let skipped = 0;
  const operations: Prisma.PrismaPromise<unknown>[] = [];
  for (const row of parsed) {
    if (!row.phoneNumber) {
      skipped += 1;
      continue;
    }
    const match = byPhone.get(row.phoneNumber);
    if (match) {
      updated += 1;
      operations.push(prisma.contact.update({
        where: { id: match.id },
        data: {
          ...(row.name ? { name: row.name } : {}),
          ...(row.email ? { email: row.email } : {}),
          tags: Array.from(new Set([...match.tags, ...row.tags])),
        },
      }));
    } else {
      created += 1;
      operations.push(prisma.contact.create({
        data: {
          tenantId,
          phoneNumber: row.phoneNumber,
          name: row.name || row.phoneNumber,
          email: row.email || null,
          tags: row.tags,
          source: "GOOGLE_SHEETS",
        },
      }));
    }
  }
  if (operations.length) await prisma.$transaction(operations);
  return { direction, imported: parsed.length - skipped, created, updated, skipped };
}

function calendarSettings(config: Record<string, unknown>) {
  const calendarId = typeof config.calendarId === "string" && config.calendarId.trim()
    ? config.calendarId.trim()
    : "primary";
  return { calendarId };
}

function googleEventEndpoint(calendarId: string, eventId?: string) {
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  return eventId ? `${base}/${encodeURIComponent(eventId)}` : base;
}

export async function syncGoogleCalendarOAuth(
  tenantId: string,
  integrationId: string,
  direction: "IMPORT" | "EXPORT",
) {
  const { token, config } = await getConnectorCredential(tenantId, integrationId);
  const { calendarId } = calendarSettings(config);
  if (direction === "IMPORT") {
    const params = new URLSearchParams({
      maxResults: "2500",
      singleEvents: "true",
      showDeleted: "true",
      timeMin: new Date(Date.now() - 366 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const response = await googleJson(tenantId, integrationId, "GOOGLE_CALENDAR", `${googleEventEndpoint(calendarId)}?${params}`, token);
    const items = Array.isArray(response.items) ? response.items as Array<Record<string, unknown>> : [];
    const remoteIds = items.flatMap((event) => typeof event.id === "string" ? [event.id] : []);
    const links = await prisma.integrationObjectLink.findMany({
      where: { tenantId, integrationId, objectType: "APPOINTMENT", remoteId: { in: remoteIds } },
    });
    const byRemote = new Map(links.map((link) => [link.remoteId, link]));
    const operations: Prisma.PrismaPromise<unknown>[] = [];
    let imported = 0;
    for (const event of items) {
      const remoteId = typeof event.id === "string" ? event.id : "";
      const link = byRemote.get(remoteId);
      if (!link) continue;
      const start = event.start as { dateTime?: string } | undefined;
      const status = event.status === "cancelled" ? AppointmentStatus.CANCELLED : undefined;
      const scheduledAt = start?.dateTime ? new Date(start.dateTime) : null;
      if (scheduledAt && !Number.isNaN(scheduledAt.getTime()) || status) {
        operations.push(prisma.appointment.updateMany({
          where: { id: link.localId, tenantId },
          data: {
            ...(scheduledAt && !Number.isNaN(scheduledAt.getTime()) ? { scheduledAt } : {}),
            ...(status ? { status, cancelledAt: new Date() } : {}),
          },
        }));
        imported += 1;
      }
    }
    if (operations.length) await prisma.$transaction(operations);
    return { direction, imported, inspected: items.length };
  }

  const appointments = await prisma.appointment.findMany({
    where: { tenantId },
    include: {
      contact: { select: { name: true, phoneNumber: true, email: true } },
      service: { select: { name: true } },
    },
    orderBy: { scheduledAt: "asc" },
    take: MAX_APPOINTMENTS,
  });
  const links = await prisma.integrationObjectLink.findMany({
    where: { tenantId, integrationId, objectType: "APPOINTMENT", localId: { in: appointments.map((item) => item.id) } },
  });
  const byLocal = new Map(links.map((link) => [link.localId, link]));
  let created = 0;
  let updated = 0;
  for (const appointment of appointments) {
    const end = new Date(appointment.scheduledAt.getTime() + appointment.durationMinutes * 60_000);
    const event = {
      summary: `${appointment.service.name} · ${appointment.contact.name}`,
      description: [appointment.contact.phoneNumber, appointment.contact.email, appointment.notes].filter(Boolean).join("\n"),
      start: { dateTime: appointment.scheduledAt.toISOString() },
      end: { dateTime: end.toISOString() },
      status: appointment.status === AppointmentStatus.CANCELLED ? "cancelled" : "confirmed",
      extendedProperties: { private: { nexaflowAppointmentId: appointment.id } },
    };
    const link = byLocal.get(appointment.id);
    const response = await googleJson(tenantId, integrationId, "GOOGLE_CALENDAR",
      googleEventEndpoint(calendarId, link?.remoteId),
      token,
      { method: link ? "PATCH" : "POST", body: JSON.stringify(event) },
    );
    const remoteId = typeof response.id === "string" ? response.id : link?.remoteId;
    if (!remoteId) throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, "Google Calendar event id missing.");
    await prisma.integrationObjectLink.upsert({
      where: { integrationId_objectType_localId: { integrationId, objectType: "APPOINTMENT", localId: appointment.id } },
      create: { tenantId, integrationId, objectType: "APPOINTMENT", localId: appointment.id, remoteId },
      update: { remoteId, remoteUpdatedAt: new Date() },
    });
    if (link) updated += 1;
    else created += 1;
  }
  return { direction, created, updated };
}
