// ============================================================================
// Google Sheets contact import (Phase 3).
//
// Zero-OAuth slice: the tenant publishes their sheet to the web
// (File → Share → Publish → CSV) and pastes the CSV URL into the
// integration's config as `csvUrl`. "Sync now" fetches the CSV and
// upserts contacts. Column mapping is by header name, case-insensitive:
//   phone | phone_number | mobile | whatsapp   → phoneNumber (required)
//   name | full_name | contact_name            → name
//   email                                      → email
//   tags (";" / "|" / "," separated)           → tags (merged)
//
// A full OAuth-backed live sync can replace the fetch layer later
// without touching the parsing/upsert logic.
// ============================================================================

import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { requestPublicUrl } from "./flow/flowHttp";
import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";

const MAX_CSV_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_CSV_REDIRECTS = 5;
const CSV_DOWNLOAD_TIMEOUT_MS = 15_000;
const MAX_ROWS = 5000;

/** RFC-4180-ish CSV parser: quoted fields, escaped quotes, CRLF. */
export function parseCsv(text: string, maxRows = Infinity): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      // Skip fully empty trailing rows.
      if (row.some((c) => c.trim() !== "")) {
        rows.push(row);
        if (rows.length >= maxRows) return rows;
      }
      row = [];
    } else {
      field += ch;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

const PHONE_HEADERS = ["phone", "phone_number", "phonenumber", "mobile", "whatsapp"];
const NAME_HEADERS = ["name", "full_name", "fullname", "contact_name"];
const EMAIL_HEADERS = ["email"];
const TAGS_HEADERS = ["tags", "tag"];

function findColumn(headers: string[], candidates: string[]): number {
  return headers.findIndex((h) =>
    candidates.includes(h.trim().toLowerCase().replace(/\s+/g, "_")),
  );
}

function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "").replace(/^\+/, "");
  if (!/^[1-9]\d{6,14}$/.test(digits)) return null;
  return `+${digits}`;
}

export async function downloadCsv(url: string, beforeRequest?: () => Promise<void>): Promise<string> {
  const signal = AbortSignal.timeout(CSV_DOWNLOAD_TIMEOUT_MS);
  const options = { method: "GET", headers: {}, signal, maxResponseBytes: MAX_CSV_BYTES, redirect: "manual" as const };
  try {
    for (let redirects = 0; ; redirects += 1) {
      const response = await requestPublicUrl(url, { ...options, beforeRequest });
      signal.throwIfAborted();
      if (response.location) {
        if (redirects === MAX_CSV_REDIRECTS) throw new Error("Sheet link redirected too many times.");
        url = new URL(response.location, url).href;
        continue;
      }
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`Sheet fetch returned HTTP ${response.status}`);
      }
      if (response.body === null) {
        throw new Error("Sheet CSV could not be read or exceeds the 5 MB import limit.");
      }
      return response.body;
    }
  } catch (error) {
    if (signal.aborted) throw new Error("Sheet download timed out.");
    throw error;
  }
}

export interface SheetsSyncResult {
  rows: number;
  created: number;
  updated: number;
  skipped: number;
}

export async function syncGoogleSheetContacts(
  tenantId: string,
  integrationId: string,
): Promise<SheetsSyncResult> {
  const integration = await prisma.integration.findFirst({
    where: { id: integrationId, tenantId, provider: "GOOGLE_SHEETS" },
  });
  if (!integration) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Integration not found.");
  }
  await assertOwnedIntegrationDispatchAllowed(tenantId, integrationId, "GOOGLE_SHEETS");
  const config = (integration.config ?? {}) as Record<string, unknown>;
  const csvUrl = typeof config.csvUrl === "string" ? config.csvUrl.trim() : "";
  if (!csvUrl) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Set config.csvUrl to the sheet's published CSV link (File → Share → Publish to web → CSV).",
    );
  }

  let text: string;
  try {
    text = await downloadCsv(csvUrl, () => assertOwnedIntegrationDispatchAllowed(tenantId, integrationId, "GOOGLE_SHEETS"));
  } catch (err) {
    const message = err instanceof Error ? err.message : "fetch failed";
    await prisma.integration.update({
      where: { id: integration.id },
      data: { status: "ERROR", error: message.slice(0, 500) },
    });
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Could not fetch the sheet: ${message}`,
    );
  }

  const rows = parseCsv(text);
  if (rows.length < 2) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Sheet needs a header row and at least one data row.",
    );
  }

  const headers = rows[0];
  const phoneCol = findColumn(headers, PHONE_HEADERS);
  if (phoneCol === -1) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "No phone column found — add a header named phone / mobile / whatsapp.",
    );
  }
  const nameCol = findColumn(headers, NAME_HEADERS);
  const emailCol = findColumn(headers, EMAIL_HEADERS);
  const tagsCol = findColumn(headers, TAGS_HEADERS);

  const result: SheetsSyncResult = {
    rows: Math.min(rows.length - 1, MAX_ROWS),
    created: 0,
    updated: 0,
    skipped: 0,
  };

  for (const row of rows.slice(1, MAX_ROWS + 1)) {
    await assertOwnedIntegrationDispatchAllowed(tenantId, integrationId, "GOOGLE_SHEETS");
    const phoneNumber = normalizePhone(row[phoneCol] ?? "");
    if (!phoneNumber) {
      result.skipped += 1;
      continue;
    }
    const name = nameCol >= 0 ? (row[nameCol] ?? "").trim() : "";
    const email = emailCol >= 0 ? (row[emailCol] ?? "").trim() : "";
    const tags =
      tagsCol >= 0
        ? (row[tagsCol] ?? "")
            .split(/[;|,]/)
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 20)
        : [];

    const existing = await prisma.contact.findUnique({
      where: { tenantId_phoneNumber: { tenantId, phoneNumber } },
      select: { id: true, tags: true },
    });
    if (existing) {
      const mergedTags = Array.from(new Set([...existing.tags, ...tags]));
      await prisma.contact.update({
        where: { id: existing.id },
        data: {
          ...(name ? { name } : {}),
          ...(email ? { email } : {}),
          ...(mergedTags.length !== existing.tags.length
            ? { tags: mergedTags }
            : {}),
        },
      });
      result.updated += 1;
    } else {
      await prisma.contact.create({
        data: {
          tenantId,
          phoneNumber,
          name: name || phoneNumber,
          email: email || null,
          tags,
          source: "GOOGLE_SHEETS",
        },
      });
      result.created += 1;
    }
  }

  await prisma.integration.update({
    where: { id: integration.id },
    data: { status: "CONNECTED", lastSyncedAt: new Date(), error: null },
  });

  return result;
}
