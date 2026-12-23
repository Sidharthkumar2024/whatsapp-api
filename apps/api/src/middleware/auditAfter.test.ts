import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const logAudit = vi.hoisted(() => vi.fn());
vi.mock("../services/audit.service", () => ({ logAudit, extractRequestMeta: () => ({}) }));
import { auditAfter } from "./auditAfter";

function run(status: number, req: Record<string, unknown> = {}) {
  const res = Object.assign(new EventEmitter(), { statusCode: status, json: vi.fn() });
  const next = vi.fn();
  auditAfter("CREATE", "Thing")({ tenantId: "t1", userId: "u1", params: {}, body: {}, ...req } as never, res as never, next);
  expect(next).toHaveBeenCalled();
  res.json({ success: true, data: { id: "new-1" } });
  res.emit("finish");
}

describe("auditAfter", () => {
  beforeEach(() => logAudit.mockReset().mockResolvedValue(undefined));

  it("logs a successful change with field names only", () => {
    run(201, { body: { apiKey: "secret-value", enabled: true } });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "t1", userId: "u1", resource: "Thing", resourceId: "new-1", newValues: { changedFields: ["apiKey", "enabled"] },
    }));
    expect(JSON.stringify(logAudit.mock.calls)).not.toContain("secret-value");
  });

  it("does not log a refused change", () => {
    run(403);
    expect(logAudit).not.toHaveBeenCalled();
  });
});
