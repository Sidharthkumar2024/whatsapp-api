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
//   - Each appended position is claimed before sending. A checksum of the
//     handled prefix detects reordered or deleted rows. Matching values on
//     separate appended rows are separate sends.
//   - Sends go through sendTemplateToPhone (opt-out, compliance, wallet,
//     throttle; debit after WhatsApp accepts).
//   - Out of credit (402) or throttled (429): stop this run, release the
//     claim, and try that row again next run. Unknown delivery outcomes
//     pause the cursor for review before more rows can be processed.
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
import { getTenantFeatures } from "./features.service";
import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";

export const MAX_ROWS_PER_RUN = 50;
const SWEEP_EVERY_MS = 2 * 60 * 1000;
const SWEEP_JOB = "sheet-row-send-sweep";
const STALE_CLAIM_MS = 10 * 60 * 1000;
const ROW_SENDING = "sending";
const ROW_UNCONFIRMED = "unconfirmed";
const UNCONFIRMED_DETAIL = "WhatsApp may have accepted this row before the send was interrupted. Check its conversation before continuing.";
const activeSheet = {
  provider: IntegrationProvider.GOOGLE_SHEETS,
  status: IntegrationStatus.CONNECTED,
  tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] },
} satisfies Prisma.IntegrationWhereInput;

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
  /** Existing rows at activation. Older settings only record enabledAt. */
  startRow?: number;
  generation?: string;
  prefixFingerprint?: string;
}

const key = (h: string) => h.trim().toLowerCase().replace(/\s+/g, "_");

export function normalizeSheetPhone(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "").replace(/^\+/, "");
  return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
}

function digest(value: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function rowFingerprint(cells: string[]): string {
  return digest(cells.map((c) => c.trim()));
}

function encodeDeliveryDetail(content: string, detail?: string): string {
  // Keep the unique claim key stable across edits. The private content digest
  // detects edits between a delivery and its cursor write without a migration.
  return `row-content:${content}:${detail?.slice(0, 300) ?? ""}`;
}

function readDeliveryDetail(value: string | null): { content: string | null; detail: string | null } {
  const marked = /^row-content:([0-9a-f]{64}):([\s\S]*)$/.exec(value ?? "");
  return marked ? { content: marked[1], detail: marked[2] || null } : { content: null, detail: value };
}

function prefixFingerprint(values: string[][], lastRow: number): string {
  return digest(values.slice(0, lastRow + 1).map((cells) => {
    const normalized = cells.map((cell) => cell.trim());
    while (normalized.at(-1) === "") normalized.pop();
    return normalized;
  }));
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

function comparableConfig(config: Prisma.JsonValue) {
  return config === null ? Prisma.AnyNull : config as Prisma.InputJsonValue;
}

function settingsOf(config: Prisma.JsonValue): RowSendSettings | null {
  const rs = (config as Record<string, unknown> | null)?.rowSend;
  return rs && typeof rs === "object" ? (rs as RowSendSettings) : null;
}

export async function getRowSend(tenantId: string, id: string) {
  const row = await ownSheet(tenantId, id);
  const scope = { tenantId, integrationId: id };
  const [needsReview, recent] = await Promise.all([
    prisma.sheetRowSend.findMany({ where: { ...scope, outcome: ROW_UNCONFIRMED }, orderBy: { rowNumber: "asc" }, take: 50 }),
    prisma.sheetRowSend.findMany({ where: { ...scope, outcome: { not: ROW_UNCONFIRMED } }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return {
    integration: { id: row.id, label: row.label, authMethod: row.authMethod, status: row.status },
    settings: settingsOf(row.config),
    recent: [...needsReview, ...recent].slice(0, 50).map(({ fingerprint: _fingerprint, ...delivery }) => ({ ...delivery, detail: readDeliveryDetail(delivery.detail).detail })),
  };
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
  const range = input.range?.trim() || null;
  const continuing = previous?.enabled && (previous.range ?? null) === range ? previous : null;
  const lastRow = continuing?.lastRow ?? plan.dataRows;
  const generation = continuing ? continuing.generation : crypto.randomUUID();
  const settings: RowSendSettings = {
    enabled: true,
    templateId: input.templateId,
    phoneColumn: input.phoneColumn.trim(),
    nameColumn: input.nameColumn?.trim() || null,
    paramColumns: input.paramColumns.map((c) => c.trim()),
    range,
    lastRow,
    enabledAt: continuing?.enabledAt ?? new Date().toISOString(),
    ...(!continuing ? { startRow: plan.dataRows } : continuing.startRow !== undefined ? { startRow: continuing.startRow } : {}),
    ...(generation ? { generation } : {}),
    prefixFingerprint: continuing?.prefixFingerprint ?? prefixFingerprint(values, lastRow),
  };
  const updated = await prisma.integration.updateMany({
    where: { id: row.id, tenantId, config: { equals: comparableConfig(row.config) } },
    data: { config: { ...((row.config as Record<string, unknown>) ?? {}), rowSend: settings } as unknown as Prisma.InputJsonValue, error: null },
  });
  if (!updated.count) throw new ApiError(ErrorCodes.CONFLICT, 409, "The sheet settings changed. Reload and try again.");
  return { settings, headers: plan.headers, existingRows: plan.dataRows };
}

export async function disableRowSend(tenantId: string, id: string) {
  const row = await ownSheet(tenantId, id);
  const settings = settingsOf(row.config);
  if (!settings) return;
  const updated = await prisma.integration.updateMany({
    where: { id: row.id, tenantId, config: { equals: comparableConfig(row.config) } },
    data: { config: { ...((row.config as Record<string, unknown>) ?? {}), rowSend: { ...settings, enabled: false } } as unknown as Prisma.InputJsonValue },
  });
  if (!updated.count) throw new ApiError(ErrorCodes.CONFLICT, 409, "The sheet settings changed. Reload and try again.");
}

const masked = (phone: string | null) => (phone ? `+${"•".repeat(Math.max(phone.length - 5, 1))}${phone.slice(-4)}` : null);

async function pendingDeliveryState(
  scope: { tenantId: string; integrationId: string },
  delivery: { id: string; outcome: string; detail: string | null; updatedAt: Date },
): Promise<string | null> {
  if (delivery.outcome === ROW_UNCONFIRMED) return ROW_UNCONFIRMED;
  if (delivery.outcome !== ROW_SENDING) return null;
  if (Date.now() - delivery.updatedAt.getTime() < STALE_CLAIM_MS) return ROW_SENDING;
  const { content } = readDeliveryDetail(delivery.detail);
  const result = await prisma.sheetRowSend.updateMany({
    where: { ...scope, id: delivery.id, outcome: ROW_SENDING },
    data: { outcome: ROW_UNCONFIRMED, detail: content ? encodeDeliveryDetail(content, UNCONFIRMED_DETAIL) : UNCONFIRMED_DETAIL },
  });
  return result.count ? ROW_UNCONFIRMED : ROW_SENDING;
}

export async function acknowledgeUnconfirmedRow(tenantId: string, integrationId: string, deliveryId: string) {
  await ownSheet(tenantId, integrationId);
  const where = { id: deliveryId, tenantId, integrationId, outcome: ROW_UNCONFIRMED };
  const delivery = await prisma.sheetRowSend.findFirst({ where, select: { detail: true } });
  if (!delivery) throw new ApiError(ErrorCodes.CONFLICT, 409, "This row no longer needs review. Reload the sheet's results.");
  const { content } = readDeliveryDetail(delivery.detail);
  const detail = "Delivery was unconfirmed. An operator chose to continue without resending.";
  const updated = await prisma.sheetRowSend.updateMany({
    where,
    data: { outcome: "acknowledged", detail: content ? encodeDeliveryDetail(content, detail) : detail },
  });
  if (!updated.count) throw new ApiError(ErrorCodes.CONFLICT, 409, "This row no longer needs review. Reload the sheet's results.");
}

/** One pass over one sheet. Returns how many rows were handled. */
export async function runRowSend(integrationId: string, send = sendTemplateToPhone) {
  const row = await prisma.integration.findFirst({
    where: { id: integrationId, ...activeSheet },
  });
  const settings = row ? settingsOf(row.config) : null;
  if (!row || !settings?.enabled) return { handled: 0, sent: 0, stopped: null as string | null };
  if (!(await getTenantFeatures(row.tenantId)).integrations) return { handled: 0, sent: 0, stopped: "feature" };
  await assertOwnedIntegrationDispatchAllowed(row.tenantId, row.id, "GOOGLE_SHEETS");
  const originalConfig = comparableConfig(row.config);
  const updateSnapshot = (data: Prisma.IntegrationUpdateManyMutationInput) => prisma.integration.updateMany({
    where: { id: row.id, tenantId: row.tenantId, ...activeSheet, config: { equals: originalConfig } }, data,
  });
  const template = await prisma.whatsAppTemplate.findFirst({ where: { id: settings.templateId, tenantId: row.tenantId }, select: { name: true, language: true, status: true, headerType: true } });
  const unsupportedHeader = bodyOnlyTemplateHeaderError(template?.headerType);
  if (!template || template.status !== TemplateStatus.APPROVED || unsupportedHeader) {
    await updateSnapshot({ error: unsupportedHeader ?? "The template for new rows is missing or no longer approved." });
    return { handled: 0, sent: 0, stopped: "template" };
  }

  const deliveryScope = { tenantId: row.tenantId, integrationId: row.id };
  const deliveryFields = { id: true, outcome: true, updatedAt: true, detail: true } as const;
  const values = await readValues(row, settings);
  const plan = planRows(values, settings, settings.lastRow);
  const currentPrefix = prefixFingerprint(values, settings.lastRow);
  if (plan.dataRows < settings.lastRow || (settings.prefixFingerprint && settings.prefixFingerprint !== currentPrefix)) {
    await updateSnapshot({ error: "Processed rows changed. Restore their original order and values, or turn off and re-enable this rule to start after the current rows." });
    return { handled: 0, sent: 0, stopped: "sheet_changed" };
  }
  if (plan.missingColumns.length) {
    await updateSnapshot({ error: `These columns aren't in the sheet's first row: ${plan.missingColumns.join(", ")}.` });
    return { handled: 0, sent: 0, stopped: "columns" };
  }
  if (settings.startRow === undefined && settings.lastRow > 0) {
    // Older workers could advance past another worker's in-flight row. Keep
    // the existing cursor, but surface those sends before processing more rows.
    const pending = await prisma.sheetRowSend.findFirst({
      where: {
        ...deliveryScope, rowNumber: { lte: settings.lastRow + 1 }, createdAt: { gte: new Date(settings.enabledAt) },
        outcome: { in: [ROW_SENDING, ROW_UNCONFIRMED] },
      },
      orderBy: { rowNumber: "asc" }, select: deliveryFields,
    });
    if (pending) {
      const stopped = await pendingDeliveryState(deliveryScope, pending);
      if (stopped === ROW_UNCONFIRMED) await updateSnapshot({ error: "Paused: review the unconfirmed delivery in Recent rows." });
      return { handled: 0, sent: 0, stopped };
    }
  }
  const generation = settings.generation ?? settings.enabledAt;
  let lastRow = settings.lastRow;
  let handled = 0;
  let sent = 0;
  let stopped: string | null = null;
  for (const r of plan.rows.slice(0, MAX_ROWS_PER_RUN)) {
    const fingerprint = digest([generation, r.rowNumber]);
    const base = { tenantId: row.tenantId, integrationId: row.id, fingerprint, rowNumber: r.rowNumber, phone: masked(r.phone), detail: encodeDeliveryDetail(r.fingerprint) };
    const rowScope = { ...deliveryScope, rowNumber: r.rowNumber };
    const currentClaim = await prisma.sheetRowSend.findFirst({ where: { ...rowScope, fingerprint }, select: deliveryFields });
    if (currentClaim && readDeliveryDetail(currentClaim.detail).content !== r.fingerprint) { stopped = "sheet_changed"; break; }
    // Upgrade the existing stream in place. Earlier activations reused
    // content-only fingerprints, so they must not affect a new generation.
    let existing = currentClaim;
    if (!existing && !settings.generation) {
      const legacy = await prisma.sheetRowSend.findFirst({ where: { ...rowScope, fingerprint: r.fingerprint }, select: deliveryFields });
      if (legacy) {
        const detail = encodeDeliveryDetail(r.fingerprint, legacy.detail ?? undefined);
        const adopted = await prisma.sheetRowSend.updateMany({
          where: { ...rowScope, id: legacy.id, fingerprint: r.fingerprint },
          data: { fingerprint, detail },
        }).catch((err: unknown) => {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { count: 0 };
          throw err;
        });
        if (!adopted.count) { stopped = ROW_SENDING; break; }
        existing = { ...legacy, detail };
      }
    }
    if (existing) {
      stopped = await pendingDeliveryState(deliveryScope, existing);
      if (stopped) break;
      lastRow = r.rowNumber - 1;
      handled += 1;
      continue;
    }
    const claim = await prisma.sheetRowSend.create({ data: { ...base, outcome: ROW_SENDING }, select: { id: true } }).catch((err: unknown) => {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null;
      throw err;
    });
    if (!claim) { stopped = ROW_SENDING; break; }
    const claimScope = { id: claim.id, tenantId: row.tenantId, integrationId: row.id };
    const pendingClaim = { ...claimScope, outcome: { in: [ROW_SENDING, ROW_UNCONFIRMED] } };
    // Stop this snapshot when an operator changed settings or another worker
    // committed newer progress. This row has not been sent, so release it.
    const stillCurrent = await prisma.integration.findFirst({
      where: { id: row.id, tenantId: row.tenantId, ...activeSheet, config: { equals: originalConfig } }, select: { id: true },
    });
    if (!stillCurrent) {
      await prisma.sheetRowSend.deleteMany({ where: pendingClaim });
      stopped = "settings_changed";
      break;
    }
    const finish = (outcome: string, extra: { messageId?: string; detail?: string } = {}) =>
      prisma.sheetRowSend.updateMany({
        where: pendingClaim,
        data: { outcome, messageId: extra.messageId ?? null, detail: encodeDeliveryDetail(r.fingerprint, extra.detail) },
      });

    const missing = settings.paramColumns.filter((_, i) => !r.params[i]);
    let finished: { count: number };
    if (!r.phone || missing.length) {
      finished = await finish("invalid_row", { detail: !r.phone ? `No valid phone number in "${settings.phoneColumn}".` : `Empty: ${missing.join(", ")}.` });
    } else {
      let out: Awaited<ReturnType<typeof sendTemplateToPhone>> | null = null;
      let sendError: unknown;
      try {
        out = await send({
          tenantId: row.tenantId, phoneNumber: r.phone, templateName: template.name, languageCode: template.language,
          bodyParams: r.params as string[], contactName: r.name ?? undefined, reason: `Google Sheets row ${r.rowNumber}: ${row.label}`.slice(0, 200),
          contactSource: "GOOGLE_SHEETS",
          beforeSend: async () => {
            await assertOwnedIntegrationDispatchAllowed(row.tenantId, row.id, "GOOGLE_SHEETS");
            const active = await prisma.integration.findFirst({ where: { id: row.id, tenantId: row.tenantId, ...activeSheet, config: { equals: originalConfig } }, select: { id: true } });
            if (!active) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "The sheet automation settings changed before sending.");
          },
        });
      } catch (err) {
        sendError = err;
      }
      if (out) {
        // A failure saving acceptance must keep the original claim for review.
        finished = await finish("sent", { messageId: out.messageId });
        if (finished.count) sent += 1;
      } else {
        const err = sendError;
        const status = err instanceof ApiError ? err.statusCode : 0;
        if (status === 402 || status === 429) {
          await prisma.sheetRowSend.deleteMany({ where: pendingClaim });
          stopped = status === 402 ? "wallet" : "throttle";
          break;
        }
        if (!status || status >= 500 || status === 408) {
          await finish(ROW_UNCONFIRMED, { detail: UNCONFIRMED_DETAIL });
          stopped = ROW_UNCONFIRMED;
          break;
        }
        const message = err instanceof Error ? err.message : "Sending failed.";
        finished = await finish(/opted out/i.test(message) ? "opted_out" : "not_sent", { detail: message });
      }
    }
    if (!finished.count) {
      stopped = ROW_UNCONFIRMED;
      break;
    }
    lastRow = r.rowNumber - 1;
    handled += 1;
  }

  const error = stopped === "wallet" ? "Paused: not enough wallet credit. New rows will send after a top-up."
    : stopped === ROW_UNCONFIRMED ? "Paused: review the unconfirmed delivery in Recent rows."
    : stopped === "sheet_changed" ? "Paused: a previously claimed row changed. Restore the row before continuing." : null;
  if (stopped !== "settings_changed") await updateSnapshot({
    lastSyncedAt: new Date(),
    error,
    config: {
      ...(row.config as Record<string, unknown>),
      rowSend: { ...settings, generation, lastRow, prefixFingerprint: prefixFingerprint(values, lastRow) },
    } as unknown as Prisma.InputJsonValue,
  });
  return { handled, sent, stopped };
}

export async function sweepRowSends(): Promise<{ sheets: number; sent: number }> {
  const rows = await prisma.integration.findMany({
    where: {
      ...activeSheet,
      config: { path: ["rowSend", "enabled"], equals: true },
    },
    select: { id: true, tenantId: true },
    take: 200,
  });
  let sent = 0;
  for (const r of rows) {
    try {
      sent += (await runRowSend(r.id)).sent;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Sheet could not be read.";
      await prisma.integration.updateMany({ where: { id: r.id, tenantId: r.tenantId, ...activeSheet }, data: { error: message.slice(0, 300) } }).catch(() => undefined);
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
