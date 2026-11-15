import { IntegrationProvider, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { requestPublicUrl } from "./flow/flowHttp";
import { parseCsv } from "./googleSheetsSync.service";
import { getConnectorCredential } from "./integrationCredential.service";

const MAX_CONTACTS = 1_000;
const MAX_COLUMNS = 100;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 12_000;
const SHEETS_ORIGIN = "https://docs.google.com";
const sheetId = "[a-zA-Z0-9_-]{10,200}";
const sheetPath = new RegExp(`^/spreadsheets/d/(e/)?(${sheetId})(?:/(edit|view|export|pub|pubhtml|preview))?/?$`);
const downloadHost = /^doc-[a-z0-9-]+-(?:sheets|spreadsheets)\.googleusercontent\.com$/;

function bad(message: string): never {
  throw new ApiError(ErrorCodes.BAD_REQUEST, 400, message);
}

function publicExportUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return bad("Enter a full Google Sheets link.");
  }
  const match = url.origin === SHEETS_ORIGIN && !url.username && !url.password && url.pathname.match(sheetPath);
  if (!match) return bad("Enter a Google Sheets link from docs.google.com.");
  const [, published, id] = match;
  const tab = url.searchParams.get("gid") ?? new URLSearchParams(url.hash.slice(1)).get("gid");
  if (tab !== null && !/^\d{1,12}$/.test(tab)) return bad("The sheet link has an invalid tab ID.");
  const output = new URL(`/spreadsheets/d/${published ? "e/" : ""}${id}/${published ? "pub" : "export"}`, SHEETS_ORIGIN);
  output.searchParams.set(published ? "output" : "format", "csv");
  if (tab !== null) {
    output.searchParams.set("gid", tab);
    if (published) output.searchParams.set("single", "true");
  }
  return output;
}

function validatedRows(rows: string[][]): string[][] {
  if (rows.length < 2) return bad("The sheet needs a header row and at least one data row.");
  if (rows.length > MAX_CONTACTS + 1) return bad(`Use at most ${MAX_CONTACTS.toLocaleString("en-US")} data rows per import.`);
  if (rows.some((row) => row.length > MAX_COLUMNS)) return bad(`Use at most ${MAX_COLUMNS} columns per import.`);
  return rows;
}

export async function previewPublicContactSheet(link: string): Promise<{ rows: string[][] }> {
  let url = publicExportUrl(link);
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    const response = await requestPublicUrl(url.href, {
      method: "GET", headers: { accept: "text/csv" }, signal, maxResponseBytes: MAX_RESPONSE_BYTES, redirect: "manual",
    }).catch(() => bad("Google Sheets could not be reached. Try again."));
    if (response.location) {
      try {
        url = new URL(response.location, url);
      } catch {
        return bad("Google returned an invalid download link.");
      }
      if (url.protocol !== "https:" || url.port || url.username || url.password || !downloadHost.test(url.hostname)) {
        return bad("This sheet is unavailable through a shared link. Use an existing Google Sheets connection for a private sheet.");
      }
      continue;
    }
    if (response.status < 200 || response.status >= 300 || !/^(?:text\/(?:csv|plain|tab-separated-values)|application\/(?:csv|octet-stream|vnd\.ms-excel))(?:;|$)/i.test(response.contentType)) {
      return bad("This sheet is unavailable through a shared link. Use an existing Google Sheets connection for a private sheet.");
    }
    if (response.body === null) return bad("The sheet export is too large or could not be read. Use a smaller tab.");
    return { rows: validatedRows(parseCsv(response.body.replace(/^\uFEFF/, ""), MAX_CONTACTS + 2)) };
  }
  return bad("The Google Sheets export redirected too many times.");
}

export async function previewConnectedContactSheet(tenantId: string, integrationId: string, range?: string): Promise<{ rows: string[][] }> {
  const connection = await prisma.integration.findFirst({
    where: { id: integrationId, tenantId, provider: IntegrationProvider.GOOGLE_SHEETS, authMethod: "OAUTH", status: "CONNECTED" },
    select: { id: true },
  });
  if (!connection) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Connected Google Sheets integration not found in this workspace.");
  const { token, config, provider } = await getConnectorCredential(tenantId, connection.id);
  if (provider !== IntegrationProvider.GOOGLE_SHEETS) return bad("This connection is no longer a Google Sheets integration.");
  const id = typeof config.spreadsheetId === "string" ? config.spreadsheetId.trim() : "";
  if (!new RegExp(`^${sheetId}$`).test(id)) return bad("Set a spreadsheet ID in the Google Sheets connection settings.");
  const selection = range || (typeof config.range === "string" ? config.range.trim() : "") || "Contacts!A:D";
  const url = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${id}/values/${encodeURIComponent(selection)}`);
  url.searchParams.set("majorDimension", "ROWS");
  url.searchParams.set("valueRenderOption", "FORMATTED_VALUE");
  const response = await requestPublicUrl(url.href, {
    method: "GET", headers: { accept: "application/json", authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(TIMEOUT_MS), maxResponseBytes: MAX_RESPONSE_BYTES, redirect: "manual",
  }).catch(() => bad("Google Sheets could not be reached. Try again."));
  if (response.status === 401 || response.status === 403) return bad("Google did not allow this connection to read the sheet. Check the connection and its sheet access.");
  if (response.location || response.status < 200 || response.status >= 300) return bad("Google could not read this spreadsheet or range. Check the connection settings.");
  if (response.body === null) return bad("The selected range is too large or could not be read. Use a smaller range.");
  let result: { values?: unknown } | null;
  try {
    result = JSON.parse(response.body) as { values?: unknown } | null;
  } catch {
    return bad("Google returned an invalid spreadsheet response.");
  }
  const values = Array.isArray(result?.values) ? result.values : [];
  if (values.length > MAX_CONTACTS + 1) return bad(`Use at most ${MAX_CONTACTS.toLocaleString("en-US")} data rows per import.`);
  return { rows: validatedRows(values.map((row: unknown) => Array.isArray(row) ? row.map((value: unknown) => String(value ?? "")) : [])) };
}
