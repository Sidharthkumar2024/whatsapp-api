import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  intFindFirst: vi.fn(), intFindUnique: vi.fn(), intUpdate: vi.fn(), tplFindFirst: vi.fn(),
  claims: new Map<string, { id: string; outcome: string }>(), updates: [] as Array<{ id: string; outcome: string }>,
  csv: vi.fn(),
}));
vi.mock("@nexaflow/db", async () => {
  const actual = await vi.importActual<typeof import("@nexaflow/db")>("@nexaflow/db");
  return {
    Prisma: actual.Prisma,
    IntegrationProvider: { GOOGLE_SHEETS: "GOOGLE_SHEETS" },
    IntegrationStatus: { CONNECTED: "CONNECTED" },
    prisma: {
      integration: { findFirst: m.intFindFirst, findUnique: m.intFindUnique, update: m.intUpdate },
      whatsAppTemplate: { findFirst: m.tplFindFirst },
      sheetRowSend: {
        create: async ({ data }: { data: { integrationId: string; fingerprint: string } }) => {
          const k = `${data.integrationId}:${data.fingerprint}`;
          if (m.claims.has(k)) throw new actual.Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
          const row = { id: `c${m.claims.size + 1}`, outcome: "sending" };
          m.claims.set(k, row);
          return { id: row.id };
        },
        update: async ({ where, data }: { where: { id: string }; data: { outcome: string } }) => { m.updates.push({ id: where.id, outcome: data.outcome }); },
        delete: async ({ where }: { where: { id: string } }) => { for (const [k, v] of m.claims) if (v.id === where.id) m.claims.delete(k); },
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

import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { enableRowSend, planRows, runRowSend } from "./sheetRowSend.service";

const SHEET = "Name,Phone,Order\nAsha,+91 98765 43210,1001\nRavi,9876500000,1002\n";
const settings = { phoneColumn: "Phone", nameColumn: "Name", paramColumns: ["Order"] };
let config: Record<string, unknown>;
const sheet = () => ({ id: "gs1", tenantId: "t1", label: "Orders sheet", authMethod: "CSV", status: "CONNECTED", config });

beforeEach(() => {
  vi.clearAllMocks();
  m.claims.clear();
  m.updates.length = 0;
  config = { csvUrl: "https://docs.google.com/x.csv" };
  m.intFindFirst.mockImplementation(async () => sheet());
  m.intFindUnique.mockImplementation(async () => ({ config }));
  m.intUpdate.mockImplementation(async ({ data }: { data: { config?: Record<string, unknown> } }) => { if (data.config) config = data.config; return sheet(); });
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
  it("fingerprints by content, not position", () => {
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
  it.each(["LOCATION", "GIF"])("refuses a %s header before activating row sends", async (headerType) => {
    m.tplFindFirst.mockResolvedValue({ status: "APPROVED", bodyText: "Order {{1}} is ready", headerType });
    await expect(enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings })).rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(/require/i) });
    expect(m.csv).not.toHaveBeenCalled();
    expect(config.rowSend).toBeUndefined();
  });
  it("refuses a template with a different number of variables, or missing columns", async () => {
    await expect(enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings, paramColumns: [] })).rejects.toThrow(/1 variable/);
    await expect(enableRowSend("t1", "gs1", { templateId: "tpl1", ...settings, phoneColumn: "Mobile" })).rejects.toThrow(/Mobile/);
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
  it("does not resend a row whose content was already handled, even if the position changed", async () => {
    const send = vi.fn().mockResolvedValue({ messageId: "m1" });
    await runRowSend("gs1", send);
    (config.rowSend as { lastRow: number }).lastRow = 2; // e.g. progress lost
    await runRowSend("gs1", send);
    expect(send).toHaveBeenCalledTimes(1);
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
