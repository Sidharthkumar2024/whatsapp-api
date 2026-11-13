// =====================================================================
// Google Sheets: send a WhatsApp template for each new row (ADR-084).
//
// Settings live on the GOOGLE_SHEETS integration (config.rowSend). The
// sheet is read the same way as the contact import: with Google sign-in
// (OAuth) or from a published CSV link.
//
// Safety rules:
//   - Turning it on records how many data rows exist; only rows after that
//     are ever sent. Existing rows are never messaged.
//   - Each row is claimed in SheetRowSend (unique per row content) before
//     sending, so it is sent at most once even with several workers or if
//     rows shift.
//   - Sends go through sendTemplateToPhone (opt-out, compliance, wallet,
//     throttle; debit after WhatsApp accepts).
//   - Out of credit (402) or throttled (429): stop this run, release the
//     claim, and try that row again next run. Other failures are logged
//     and skipped.
// =====================================================================
import crypto from "node:crypto";
import { Worker } from "bullmq";
import { prisma, IntegrationProvider, IntegrationStatus, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, TemplateStatus } from "@nexaflow/shared";
import { getQueueConnection, getSheetRowSendQueue, QueueNames, trackWorker } from "../lib/queue";
import { downloadCsv, parseCsv } from "./googleSheetsSync.service";
import { readSheetValuesOAuth } from "./googleWorkspaceSync.service";
import { sendTemplateToPhone } from "./templateSend.service";
import { bodyOnlyTemplateHeaderError, variableNumbers } from "./whatsappTemplate.service";

export const MAX_ROWS_PER_RUN = 50;
const SWEEP_EVERY_MS = 2 * 60 * 1000;
const SWEEP_JOB = "sheet-row-send-sweep";

export interface RowSendSettings {
  enabled: boolean;
  templateId: string;
  phoneColumn: string;
  nameColumn?: string | null;
  paramColumns: string[];
  range?: string | null; // OAuth only, e.g. "Orders" or "Orders!A:H"
  /** Data rows (below the header) already present or handled. */
  lastRow: number;
  enabledAt: string;
}

const key = (h: string) => h.trim().toLowerCase().replace(/\s+/g, "_");

export function normalizeSheetPhone(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "").replace(/^\+/, "");
  return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
}

export function rowFingerprint(cells: string[]): string {
  return crypto.createHash("sha256").update(JSON.stringify(cells.map((c) => c.trim()))).digest("hex");
}

export interface PlannedRow {
  rowNumber: number; // 1-based sheet row (header is row 1)
  phone: string | null;
  name: string | null;
  params: Array<string | null>;
  fingerprint: string;
}

/**
 * Pure: the header row → column positions, and every data row after
 * `afterRow` turned into what we would send.
 */
export function planRows(values: string[][], settings: Pick<RowSendSettings, "phoneColumn" | "nameColumn" | "paramColumns">, afterRow: number) {
  const headers = (values[0] ?? []).map(key);
  const col = (name: string) => headers.indexOf(key(name));
  const phoneAt = col(settings.phoneColumn);
  const nameAt = settings.nameColumn ? col(settings.nameColumn) : -1;
  const paramAt = settings.paramColumns.map(col);
  const missing = [
    ...(phoneAt < 0 ? [settings.phoneColumn] : []),
    ...(settings.nameColumn && nameAt < 0 ? [settings.nameColumn] : []),
    ...settings.paramColumns.filter((_, i) => paramAt[i] < 0),
  ];
  const data = values.slice(1);
  const rows: PlannedRow[] = [];
  data.forEach((cells, i) => {
    if (i < afterRow) return;
    if (cells.every((c) => !c?.trim())) return; // blank row
    const cell = (at: number) => (at >= 0 ? (cells[at] ?? "").trim() || null : null);
    rows.push({
      rowNumber: i + 2,
      phone: phoneAt >= 0 ? normalizeSheetPhone(cell(phoneAt) ?? "") : null,
      name: cell(nameAt),
      params: paramAt.map(cell),
      fingerprint: rowFingerprint(cells),
    });
  });
  return { headers: values[0] ?? [], missingColumns: missing, dataRows: data.length, rows };
}

type SheetIntegration = { id: string; tenantId: string; authMethod: string; config: Prisma.JsonValue };

async function readValues(row: SheetIntegration, settings: Pick<RowSendSettings, "range">): Promise<string[][]> {
  if (row.authMethod === "OAUTH") return readSheetValuesOAuth(row.tenantId, row.id, settings.range ?? undefined);
  const csvUrl = typeof (row.config as Record<string, unknown> | null)?.csvUrl === "string" ? String((row.config as Record<string, unknown>).csvUrl) : "";
  if (!csvUrl) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect the sheet with Google or add its published CSV link first.");
  return parseCsv(await downloadCsv(csvUrl));
}

async function ownSheet(tenantId: string, id: string) {
  const row = await prisma.integration.findFirst({ where: { id, tenantId, provider: IntegrationProvider.GOOGLE_SHEETS } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Google Sheets connection not found.");
  return row;
}

function settingsOf(config: Prisma.JsonValue): RowSendSettings | null {
  const rs = (config as Record<string, unknown> | null)?.rowSend;
  return rs && typeof rs === "object" ? (rs as RowSendSettings) : null;
}

export async function getRowSend(tenantId: string, id: string) {
  const row = await ownSheet(tenantId, id);
  const recent = await prisma.sheetRowSend.findMany({ where: { tenantId, integrationId: id }, orderBy: { createdAt: "desc" }, take: 50 });
  return { integration: { id: row.id, label: row.label, authMethod: row.authMethod, status: row.status }, settings: settingsOf(row.config), recent };
}

/**
 * Turn on (or change) sending for new rows. Reads the sheet now to check
 * the columns and to mark every existing row as already handled.
 */
export async function enableRowSend(tenantId: string, id: string, input: { templateId: string; phoneColumn: string; nameColumn?: string | null; paramColumns: string[]; range?: string | null }) {
  const row = await ownSheet(tenantId, id);
  const template = await prisma.whatsAppTemplate.findFirst({
    where: { id: input.templateId, tenantId },
    select: { status: true, bodyText: true, templateType: true, headerType: true },
  });
  if (!template) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Template not found.");
  if (template.status !== TemplateStatus.APPROVED) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a template approved by Meta.");
  if (template.templateType === "LIMITED_TIME_OFFER") throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Limited-time offers can only be sent from broadcasts.");
  const unsupportedHeader = bodyOnlyTemplateHeaderError(template.headerType);
  if (unsupportedHeader) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, unsupportedHeader);
  const needed = variableNumbers(template.bodyText).length;
  if (needed !== input.paramColumns.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `This template has ${needed} variable${needed === 1 ? "" : "s"}; choose a column for each.`);

  const values = await readValues(row, input);
  const plan = planRows(values, input, Number.MAX_SAFE_INTEGER);
  if (plan.missingColumns.length) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `These columns aren't in the sheet's first row: ${plan.missingColumns.join(", ")}.`);
  }
  const previous = settingsOf(row.config);
  const settings: RowSendSettings = {
    enabled: true,
    templateId: input.templateId,
    phoneColumn: input.phoneColumn.trim(),
    nameColumn: input.nameColumn?.trim() || null,
    paramColumns: input.paramColumns.map((c) => c.trim()),
    range: input.range?.trim() || null,
    // Existing rows are never sent: start after what is there now (or keep
    // the earlier position if it was already further along).
    lastRow: Math.max(plan.dataRows, previous?.lastRow ?? 0),
    enabledAt: new Date().toISOString(),
  };
  await prisma.integration.update({
    where: { id: row.id },
    data: { config: { ...((row.config as Record<string, unknown>) ?? {}), rowSend: settings } as unknown as Prisma.InputJsonValue },
  });
  return { settings, headers: plan.headers, existingRows: plan.dataRows };
}

export async function disableRowSend(tenantId: string, id: string) {
  const row = await ownSheet(tenantId, id);
  const settings = settingsOf(row.config);
  if (!settings) return;
  await prisma.integration.update({
    where: { id: row.id },
    data: { config: { ...((row.config as Record<string, unknown>) ?? {}), rowSend: { ...settings, enabled: false } } as unknown as Prisma.InputJsonValue },
  });
}

const masked = (phone: string | null) => (phone ? `+${"•".repeat(Math.max(phone.length - 5, 1))}${phone.slice(-4)}` : null);

/** One pass over one sheet. Returns how many rows were handled. */
export async function runRowSend(integrationId: string, send = sendTemplateToPhone) {
  const row = await prisma.integration.findFirst({
    where: { id: integrationId, provider: IntegrationProvider.GOOGLE_SHEETS, status: IntegrationStatus.CONNECTED, tenant: { status: "ACTIVE" } },
  });
  const settings = row ? settingsOf(row.config) : null;
  if (!row || !settings?.enabled) return { handled: 0, sent: 0, stopped: null as string | null };
  const template = await prisma.whatsAppTemplate.findFirst({ where: { id: settings.templateId, tenantId: row.tenantId }, select: { name: true, language: true, status: true, headerType: true } });
  const unsupportedHeader = bodyOnlyTemplateHeaderError(template?.headerType);
  if (!template || template.status !== TemplateStatus.APPROVED || unsupportedHeader) {
    await prisma.integration.update({ where: { id: row.id }, data: { error: unsupportedHeader ?? "The template for new rows is missing or no longer approved." } });
    return { handled: 0, sent: 0, stopped: "template" };
  }

  const plan = planRows(await readValues(row, settings), settings, settings.lastRow);
  let lastRow = settings.lastRow;
  let handled = 0;
  let sent = 0;
  let stopped: string | null = null;
  for (const r of plan.rows.slice(0, MAX_ROWS_PER_RUN)) {
    const base = { tenantId: row.tenantId, integrationId: row.id, fingerprint: r.fingerprint, rowNumber: r.rowNumber, phone: masked(r.phone) };
    let claim: { id: string } | null = null;
    try {
      claim = await prisma.sheetRowSend.create({ data: { ...base, outcome: "sending" }, select: { id: true } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        lastRow = r.rowNumber - 1; // same content already handled
        handled += 1;
        continue;
      }
      throw err;
    }
    const finish = (outcome: string, extra: { messageId?: string; detail?: string } = {}) =>
      prisma.sheetRowSend.update({ where: { id: claim!.id }, data: { outcome, messageId: extra.messageId ?? null, detail: extra.detail?.slice(0, 300) ?? null } });

    const missing = settings.paramColumns.filter((_, i) => !r.params[i]);
    if (!r.phone || missing.length) {
      await finish("invalid_row", { detail: !r.phone ? `No valid phone number in "${settings.phoneColumn}".` : `Empty: ${missing.join(", ")}.` });
    } else {
      try {
        const out = await send({
          tenantId: row.tenantId, phoneNumber: r.phone, templateName: template.name, languageCode: template.language,
          bodyParams: r.params as string[], contactName: r.name ?? undefined, reason: `Google Sheets row ${r.rowNumber}: ${row.label}`.slice(0, 200),
          contactSource: "GOOGLE_SHEETS",
        });
        await finish("sent", { messageId: out.messageId });
        sent += 1;
      } catch (err) {
        const status = err instanceof ApiError ? err.statusCode : 0;
        if (status === 402 || status === 429) {
          // Can't send right now: release the row and try again next run.
          await prisma.sheetRowSend.delete({ where: { id: claim.id } });
          stopped = status === 402 ? "wallet" : "throttle";
          break;
        }
        const message = err instanceof Error ? err.message : "Sending failed.";
        await finish(/opted out/i.test(message) ? "opted_out" : "not_sent", { detail: message });
      }
    }
    lastRow = r.rowNumber - 1;
    handled += 1;
  }

  // Save progress (never move backwards).
  const fresh = await prisma.integration.findUnique({ where: { id: row.id }, select: { config: true } });
  const current = settingsOf(fresh?.config ?? null);
  if (current && lastRow > current.lastRow) {
    await prisma.integration.update({
      where: { id: row.id },
      data: {
        lastSyncedAt: new Date(),
        error: stopped === "wallet" ? "Paused: not enough wallet credit. New rows will send after a top-up." : null,
        config: { ...((fresh!.config as Record<string, unknown>) ?? {}), rowSend: { ...current, lastRow } } as unknown as Prisma.InputJsonValue,
      },
    });
  } else if (stopped === "wallet") {
    await prisma.integration.update({ where: { id: row.id }, data: { error: "Paused: not enough wallet credit. New rows will send after a top-up." } });
  }
  return { handled, sent, stopped };
}

export async function sweepRowSends(): Promise<{ sheets: number; sent: number }> {
  const rows = await prisma.integration.findMany({
    where: {
      provider: IntegrationProvider.GOOGLE_SHEETS,
      status: IntegrationStatus.CONNECTED,
      tenant: { status: "ACTIVE" },
      config: { path: ["rowSend", "enabled"], equals: true },
    },
    select: { id: true },
    take: 200,
  });
  let sent = 0;
  for (const r of rows) {
    try {
      sent += (await runRowSend(r.id)).sent;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sheet could not be read.";
      await prisma.integration.update({ where: { id: r.id }, data: { error: message.slice(0, 300) } }).catch(() => undefined);
    }
  }
  return { sheets: rows.length, sent };
}

let worker: Worker | null = null;

export async function startSheetRowSendWorker(): Promise<void> {
  if (worker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
    const q = getSheetRowSendQueue();
    await q.upsertJobScheduler(SWEEP_JOB, { every: SWEEP_EVERY_MS }, { name: SWEEP_JOB, data: { kind: "sweep" } });
  } catch (err) {
    console.warn("[sheet-row-send] not started:", (err as Error).message);
    return;
  }
  worker = new Worker(
    QueueNames.SHEET_ROW_SEND,
    async () => {
      const r = await sweepRowSends();
      if (r.sent) console.log(`[sheet-row-send] sheets=${r.sheets} sent=${r.sent}`);
    },
    { connection: getQueueConnection(), concurrency: 1 },
  );
  worker.on("failed", (job, err) => console.error(`[sheet-row-send] job ${job?.id} failed:`, err?.message));
  trackWorker(worker);
}

export function stopSheetRowSendWorker(): void {
  if (worker) {
    void worker.close();
    worker = null;
  }
}
