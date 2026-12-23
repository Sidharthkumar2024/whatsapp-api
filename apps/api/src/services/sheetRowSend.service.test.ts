import { beforeEach, describe, expect, it, vi } from "vitest";

type Claim = { id: string; tenantId: string; integrationId: string; rowNumber: number; fingerprint: string; outcome: string; createdAt?: Date; updatedAt: Date; detail?: string | null };
type ClaimWhere = Partial<Omit<Claim, "outcome" | "rowNumber" | "createdAt">> & {
  outcome?: string | { in: string[] }; rowNumber?: number | { lte: number }; createdAt?: { gte: Date };
};
function matchesClaim(row: Claim, where: ClaimWhere): boolean {
  return Object.entries(where).every(([key, value]) => {
    const actual = row[key as keyof Claim];
    if (value && typeof value === "object" && "in" in value) return value.in.includes(actual as string);
    if (value && typeof value === "object" && "lte" in value) return typeof actual === "number" && actual <= value.lte;
    if (value && typeof value === "object" && "gte" in value) return actual instanceof Date && actual >= value.gte;
    return actual === value;
  });
}

const m = vi.hoisted(() => ({
  intFindFirst: vi.fn(), intUpdate: vi.fn(), tplFindFirst: vi.fn(), features: vi.fn(),
  claims: new Map<string, Claim>(), updates: [] as Array<{ id: string; outcome: string }>,
  csv: vi.fn(), persistFailure: vi.fn(),
}));
vi.mock("@nexaflow/db", async () => {
  const actual = await vi.importActual<typeof import("@nexaflow/db")>("@nexaflow/db");
  return {
    Prisma: actual.Prisma,
    IntegrationProvider: { GOOGLE_SHEETS: "GOOGLE_SHEETS" },
    IntegrationStatus: { CONNECTED: "CONNECTED" },
    prisma: {
      integration: { findFirst: m.intFindFirst, updateMany: m.intUpdate },
      whatsAppTemplate: { findFirst: m.tplFindFirst },
      sheetRowSend: {
        create: async ({ data }: { data: Omit<Claim, "id" | "updatedAt"> }) => {
          const k = `${data.integrationId}:${data.fingerprint}`;
          if (m.claims.has(k)) throw new actual.Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
          const row = { ...data, id: `c${m.claims.size + 1}`, createdAt: new Date(), updatedAt: new Date() };
          m.claims.set(k, row);
          return { id: row.id };
        },
        findFirst: async ({ where }: { where: ClaimWhere }) => [...m.claims.values()].find((row) => matchesClaim(row, where)) ?? null,
        updateMany: async ({ where, data }: { where: ClaimWhere; data: Partial<Claim> }) => {
          const entry = [...m.claims.entries()].find(([, row]) => matchesClaim(row, where));
          if (!entry) return { count: 0 };
          const [key, row] = entry;
          m.persistFailure(data);
          if (data.outcome) m.updates.push({ id: row.id, outcome: data.outcome });
          m.claims.delete(key);
          m.claims.set(`${row.integrationId}:${data.fingerprint ?? row.fingerprint}`, { ...row, ...data, updatedAt: new Date() });
          return { count: 1 };
        },
        deleteMany: async ({ where }: { where: { id: string } }) => { for (const [k, v] of m.claims) if (v.id === where.id) m.claims.delete(k); },
        findMany: async () => [],
      },
    },
  };
});
vi.mock("../lib/queue", () => ({ getQueueConnection: vi.fn(), getSheetRowSendQueue: vi.fn(), QueueNames: {}, trackWorker: vi.fn() }));
vi.mock("bullmq", () => ({ Worker: vi.fn() }));
vi.mock("./googleSheetsSync.service", async () => {
  const actual = await vi.importActual<typeof import("./googleSheetsSync.service")>("./googleSheetsSync.service");
  return { parseCsv: actual.parseCsv, downloadCsv: m.csv };
});
vi.mock("./googleWorkspaceSync.service", () => ({ readSheetValuesOAuth: vi.fn() }));
vi.mock("./templateSend.service", () => ({ sendTemplateToPhone: vi.fn() }));
vi.mock("./features.service", () => ({ getTenantFeatures: m.features }));

vi.mock("./planIntegrationAccess.service", () => ({ assertIntegrationDispatchAllowed: vi.fn(async () => undefined), assertOwnedIntegrationDispatchAllowed: vi.fn(async () => undefined) }));

import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { acknowledgeUnconfirmedRow, disableRowSend, enableRowSend, planRows, runRowSend } from "./sheetRowSend.service";

const SHEET = "Name,Phone,Order\nAsha,+91 98765 43210,1001\nRavi,9876500000,1002\n";
const settings = { phoneColumn: "Phone", nameColumn: "Name", paramColumns: ["Order"] };
let config: Record<string, unknown>;
const sheet = () => ({ id: "gs1", tenantId: "t1", label: "Orders sheet", authMethod: "CSV", status: "CONNECTED", config });

beforeEach(() => {
  vi.clearAllMocks();
  m.claims.clear();
  m.updates.length = 0;
  config = { csvUrl: "https://docs.google.com/x.csv" };
  m.features.mockResolvedValue({ integrations: true });
  m.intFindFirst.mockImplementation(async () => sheet());
  m.intUpdate.mockImplementation(async ({ where, data }: { where: { config?: { equals: unknown } }; data: { config?: Record<string, unknown> } }) => {
    if (where.config && where.config.equals !== config) return { count: 0 };
    if (data.config) config = data.config;
    return { count: 1 };
  });
  m.tplFindFirst.mockResolvedValue({ name: "order_ready", language: "en", status: "APPROVED", bodyText: "Order {{1}} is ready", templateType: "CUSTOM" });
  m.csv.mockResolvedValue(SHEET);
});

describe("planRows", () => {
  const values = [["Name", "Phone", "Order"], ["Asha", "+91 98765 43210", "1001"], ["", "", ""], ["Ravi", "bad", "1002"]];
  it("maps columns by title, skips blank rows and starts after the given row", () => {
    const plan = planRows(values, settings, 0);
    expect(plan.missingColumns).toEqual([]);
    expect(plan.dataRows).toBe(3);
    expect(plan.rows.map((r) => [r.rowNumber, r.phone, r.name, r.params[0]])).toEqual([[2, "+919876543210", "Asha", "1001"], [4, null, "Ravi", "1002"]]);
    expect(planRows(values, settings, 1).rows.map((r) => r.rowNumber)).toEqual([4]);
  });
  it("names missing columns", () => {
    expect(planRows(values, { phoneColumn: "Mobile", nameColumn: "Full name", paramColumns: ["Order", "Total"] }, 0).missingColumns).toEqual(["Mobile", "Full name", "Total"]);
  });
  it("retains the old content hash to reconcile claims from before the upgrade", () => {
    const a = planRows([["Phone"], ["9876543210"]], { phoneColumn: "Phone", paramColumns: [] }, 0).rows[0];
    const b = planRows([["Phone"], ["111"], ["9876543210"]], { phoneColumn: "Phone", paramColumns: [] }, 0).rows[1];
    expect(a.fingerprint).toBe(b.fingerprint);
  });
});

describe("turning it on", () => {
  it("never messages rows already in the sheet", async () => {
    const out = await enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings });
    expect(out.existingRows).toBe(2);
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(2);
    const send = vi.fn();
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 0, sent: 0 });
    expect(send).not.toHaveBeenCalled();
  });
  it("refuses a template with a different number of variables, or missing columns", async () => {
    await expect(enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings, paramColumns: [] })).rejects.toThrow(/1 variable/);
    await expect(enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings, phoneColumn: "Mobile" })).rejects.toThrow(/Mobile/);
  });
  it.each(["LOCATION", "GIF"])("refuses a %s header before activating row sends", async (headerType) => {
    m.tplFindFirst.mockResolvedValue({ status: "APPROVED", bodyText: "Order {{1}} is ready", headerType });
    await expect(enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings })).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/require/i) });
    expect(m.csv).not.toHaveBeenCalled();
    expect(config.rowSend).toBeUndefined();
  });
});

describe("new rows", () => {
  beforeEach(async () => {
    await enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings });
    m.csv.mockResolvedValue(`${SHEET}Meera,+919800000101,1003\nNoPhone,,1004\n`);
  });
  it("keeps new rows untouched if the configured template syncs with a location header", async () => {
    m.tplFindFirst.mockResolvedValue({ name: "order_ready", language: "en", status: "APPROVED", headerType: "LOCATION" });
    const send = vi.fn();
    expect(await runRowSend("gs1", send)).toEqual({ handled: 0, sent: 0, stopped: "template" });
    expect(m.intUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ data: { error: expect.stringContaining("coordinates") } }));
    expect(send).not.toHaveBeenCalled();
    expect(m.claims.size).toBe(0);
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(2);
  });
  it("sends each new row once and moves on past bad rows", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "m1" });
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 2, sent: 1 });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", phoneNumber: "+919800000101", templateName: "order_ready", bodyParams: ["1003"], contactName: "Meera", contactSource: "GOOGLE_SHEETS" }));
    expect(m.updates.map((u) => u.outcome)).toEqual(["sent", "invalid_row"]);
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(4);
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 0 });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("does not resend rows if the delivery was logged but its cursor write was interrupted", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "m1" });
    m.intUpdate.mockResolvedValueOnce({ count: 0 });
    await runRowSend("gs1", send);
    await runRowSend("gs1", send);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("stops if an already claimed row changed before its cursor write", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "m1" });
    m.intUpdate.mockResolvedValueOnce({ count: 0 });
    await runRowSend("gs1", send);
    m.csv.mockResolvedValue(`${SHEET}Changed,+919800000102,1003\nNoPhone,,1004\n`);
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 0, stopped: "sheet_changed" });
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(2);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("sends separately for two identical appended rows", async () => {
    m.csv.mockResolvedValue(`${SHEET}Meera,+919800000101,1003\nMeera,+919800000101,1003\n`);
    const send = vi.fn().mockResolvedValue({ messageId: "m1" });
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 2, sent: 2 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(m.claims.size).toBe(2);
  });
  it("pauses when processed rows are reordered, without claiming the new row", async () => {
    m.csv.mockResolvedValue("Name,Phone,Order\nRavi,9876500000,1002\nAsha,+91 98765 43210,1001\nMeera,+919800000101,1003\n");
    const send = vi.fn();
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 0, stopped: "sheet_changed" });
    expect(send).not.toHaveBeenCalled();
    expect(m.claims.size).toBe(0);
  });
  it("preserves the cursor when the same rule is edited, and resets it when deliberately re-enabled", async () => {
    await enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings });
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(2);
    await disableRowSend("t1", "gs1");
    await enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings });
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(4);
  });
  it("honors legacy claims only for the same row in an existing activation", async () => {
    delete (config.rowSend as { generation?: string }).generation;
    const rows = [["Name", "Phone", "Order"], ["Meera", "+919800000101", "1003"]];
    const fingerprint = planRows(rows, settings, 0).rows[0].fingerprint;
    m.claims.set(`gs1:${fingerprint}`, { id: "old", tenantId: "t1", integrationId: "gs1", fingerprint, rowNumber: 4, outcome: "sent", updatedAt: new Date() });
    m.csv.mockResolvedValue(`${SHEET}Meera,+919800000101,1003\nMeera,+919800000101,1003\n`);
    const send = vi.fn().mockResolvedValue({ messageId: "m1" });
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 2, sent: 1 });
    expect(send).toHaveBeenCalledTimes(1);
    expect([...m.claims.values()].find((row) => row.id === "old")?.fingerprint).not.toBe(fingerprint);
  });
  it("surfaces an unfinished legacy send already behind the stored cursor", async () => {
    const rowSend = config.rowSend as { startRow?: number; generation?: string; enabledAt: string };
    delete rowSend.startRow;
    delete rowSend.generation;
    rowSend.enabledAt = new Date(Date.now() - 30 * 60_000).toISOString();
    const claimAt = new Date(Date.now() - 15 * 60_000);
    m.claims.set("gs1:old-content", { id: "stranded", tenantId: "t1", integrationId: "gs1", fingerprint: "old-content", rowNumber: 3,
      outcome: "sending", createdAt: claimAt, updatedAt: claimAt });
    const send = vi.fn().mockResolvedValue({ messageId: "m1" });
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 0, stopped: "unconfirmed" });
    expect(send).not.toHaveBeenCalled();
    await acknowledgeUnconfirmedRow("t1", "gs1", "stranded");
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 2, sent: 1 });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("holds the cursor for an in-flight send, then recovers without resending a stale claim", async () => {
    m.persistFailure.mockImplementationOnce(() => { throw new Error("interrupted while persisting provider acceptance"); });
    const send = vi.fn().mockResolvedValue({ messageId: "m1" });
    await expect(runRowSend("gs1", send)).rejects.toThrow(/interrupted/);
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 0, stopped: "sending" });
    const claim = [...m.claims.values()][0];
    claim.updatedAt = new Date(Date.now() - 15 * 60_000);
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 0, stopped: "unconfirmed" });
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(2);
    await expect(acknowledgeUnconfirmedRow("other", "gs1", claim.id)).rejects.toMatchObject({ statusCode: 409 });
    await acknowledgeUnconfirmedRow("t1", "gs1", claim.id);
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 2, sent: 0 });
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(4);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("releases an unsent claim if the settings change before delivery", async () => {
    m.intFindFirst.mockResolvedValueOnce(sheet()).mockResolvedValueOnce(null);
    const send = vi.fn();
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 0, stopped: "settings_changed" });
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(2);
    expect(m.claims.size).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
  it("stops on low wallet without losing the row", async () => {
    const send = vi.fn().mockRejectedValueOnce(new ApiError(ErrorCodes.QUOTA_EXCEEDED, 402, "Insufficient wallet balance")).mockResolvedValue({ messageId: "m2" });
    expect(await runRowSend("gs1", send)).toMatchObject({ handled: 0, stopped: "wallet" });
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(2);
    expect(await runRowSend("gs1", send)).toMatchObject({ sent: 1 });
    expect(send).toHaveBeenCalledTimes(2);
  });
  it("skips a contact who opted out and continues", async () => {
    const send = vi.fn().mockRejectedValue(new ApiError(ErrorCodes.BAD_REQUEST, 400, "Contact has opted out; cannot send."));
    await runRowSend("gs1", send);
    expect(m.updates[0].outcome).toBe("opted_out");
    expect((config.rowSend as { lastRow: number }).lastRow).toBe(4);
  });
  it("sends nothing when the template is no longer approved", async () => {
    m.tplFindFirst.mockResolvedValueOnce({ name: "x", language: "en", status: "REJECTED" });
    const send = vi.fn();
    expect(await runRowSend("gs1", send)).toMatchObject({ stopped: "template" });
    expect(send).not.toHaveBeenCalled();
  });
});
