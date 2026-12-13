import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findLabel: vi.fn(), findRules: vi.fn(), createLabel: vi.fn(), createRule: vi.fn(), audit: vi.fn(), transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", async (original) => {
  const actual = await original<typeof import("@nexaflow/db")>();
  return { ...actual, prisma: { $transaction: mocks.transaction } };
});

import { Prisma } from "@nexaflow/db";
import { AUTO_LABEL_PRESETS, autoLabelPresetCatalog, installAutoLabelPreset } from "./autoLabelPresets.service";
import { computeConversationUpdate, ruleMatches } from "./automationEngine";

const tx = {
  label: { findUnique: mocks.findLabel, create: mocks.createLabel },
  automationRule: { findMany: mocks.findRules, create: mocks.createRule },
  auditLog: { create: mocks.audit },
};
let created: Array<Record<string, any>>;

beforeEach(() => {
  vi.resetAllMocks();
  created = [];
  mocks.transaction.mockImplementation(async (work) => work(tx));
  mocks.findLabel.mockResolvedValue(null);
  mocks.findRules.mockResolvedValue([]);
  mocks.createLabel.mockImplementation(async ({ data }) => ({ id: "label-a", ...data }));
  mocks.createRule.mockImplementation(async ({ data }) => {
    const rule = { id: `rule-${created.length}`, ...data };
    created.push(rule);
    return { id: rule.id, name: rule.name, active: rule.active };
  });
  mocks.audit.mockResolvedValue({ id: "audit-a" });
});

describe("automatic label preset installation", () => {
  it("installs the new-enquiry rule and label atomically for only the selected workspace", async () => {
    const result = await installAutoLabelPreset("tenant-a", "owner-a", "new-enquiry");
    expect(result.createdRules).toBe(1);
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.findLabel).toHaveBeenCalledWith({ where: { tenantId_name: { tenantId: "tenant-a", name: "New enquiry" } } });
    expect(mocks.findRules.mock.calls[0][0].where.tenantId).toBe("tenant-a");
    expect(created[0]).toMatchObject({ tenantId: "tenant-a", eventType: "CONVERSATION_CREATED", active: true, actions: [{ type: "ADD_LABEL", value: "New enquiry" }] });
    expect(mocks.audit.mock.calls[0][0].data).toMatchObject({ tenantId: "tenant-a", userId: "owner-a", resource: "AutomaticLabelPreset", resourceId: "tenant-a:new-enquiry" });
    expect(ruleMatches(created[0].conditions, { channel: "whatsapp" })).toBe(true);
    expect(ruleMatches(created[0].conditions, { channel: "telegram" })).toBe(false);
  });

  it.each(AUTO_LABEL_PRESETS.map((preset) => [preset.key]))("%s only installs additive labels, never sends or assigns", async (key) => {
    await installAutoLabelPreset("tenant-a", "owner-a", key);
    for (const rule of created) {
      expect(rule.actions).toHaveLength(1);
      expect(rule.actions[0].type).toBe("ADD_LABEL");
      const computed = computeConversationUpdate({ labels: ["VIP"], agentId: "agent-a", teamId: "team-a", isActive: true }, rule.actions);
      expect(computed.data.labels).toEqual(["VIP", rule.actions[0].value]);
      expect(computed.data.agentId).toBeUndefined();
      expect(computed.messaging).toEqual([]);
    }
  });

  it("matches English case and Hindi price words while leaving unrelated texts alone", async () => {
    await installAutoLabelPreset("tenant-a", "owner-a", "pricing-enquiry");
    const matches = (body: string, channel = "whatsapp") => created.some((rule) => ruleMatches(rule.conditions, { body, channel }));
    expect(matches("What is the PRICE?")).toBe(true);
    expect(matches("इसकी कीमत बताएं")).toBe(true);
    expect(matches("Please send a quote")).toBe(true);
    expect(matches("Thank you")).toBe(false);
    expect(matches("price?", "sms")).toBe(false);
  });

  it("does not duplicate rules, change custom label colors or reactivate a paused rule", async () => {
    await installAutoLabelPreset("tenant-a", "owner-a", "new-enquiry");
    mocks.findLabel.mockResolvedValue({ id: "custom-label", name: "New enquiry", color: "#be123c" });
    mocks.findRules.mockResolvedValue([{ ...created[0], active: false }]);
    mocks.createRule.mockClear(); mocks.createLabel.mockClear(); mocks.audit.mockClear();
    const result = await installAutoLabelPreset("tenant-a", "owner-a", "new-enquiry");
    expect(result).toMatchObject({ createdRules: 0, labelCreated: false, label: { color: "#be123c" }, rules: [{ active: false }] });
    expect(mocks.createRule).not.toHaveBeenCalled();
    expect(mocks.createLabel).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("refuses a same-name customized action before writing anything", async () => {
    const preset = autoLabelPresetCatalog()[0];
    mocks.findRules.mockResolvedValue([{ id: "custom", name: preset.ruleNames[0], eventType: "CONVERSATION_CREATED", conditions: [], actions: [{ type: "SEND_MESSAGE", value: "Custom reply" }], active: true }]);
    await expect(installAutoLabelPreset("tenant-a", "owner-a", preset.key)).rejects.toThrow(/customized/);
    expect(mocks.createLabel).not.toHaveBeenCalled();
    expect(mocks.createRule).not.toHaveBeenCalled();
  });

  it("reuses matching JSON regardless of object property order and creates only missing rules", async () => {
    await installAutoLabelPreset("tenant-a", "owner-a", "pricing-enquiry");
    const first = created[0];
    mocks.findRules.mockResolvedValue([{ ...first, conditions: first.conditions.map((c: Record<string, string>) => ({ value: c.value, operator: c.operator, field: c.field })) }]);
    mocks.findLabel.mockResolvedValue({ id: "label-a", name: "Pricing enquiry", color: "#7c3aed" });
    mocks.createRule.mockClear();
    const result = await installAutoLabelPreset("tenant-a", "owner-a", "pricing-enquiry");
    expect(result.createdRules).toBe(2);
    expect(mocks.createRule).toHaveBeenCalledTimes(2);
  });

  it.each(["P2002", "P2034"])("retries a bounded concurrent %s transaction without changing the preset", async (code) => {
    mocks.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("conflict", { code, clientVersion: "test" }));
    const result = await installAutoLabelPreset("tenant-a", "owner-a", "new-enquiry");
    expect(result.createdRules).toBe(1);
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
  });

  it("stops after three serialization conflicts", async () => {
    mocks.transaction.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "test" }));
    await expect(installAutoLabelPreset("tenant-a", "owner-a", "new-enquiry")).rejects.toThrow(/changed/);
    expect(mocks.transaction).toHaveBeenCalledTimes(3);
  });

  it("rejects an unknown preset before any database work", async () => {
    await expect(installAutoLabelPreset("tenant-a", "owner-a", "arbitrary-send")).rejects.toThrow(/not found/);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
