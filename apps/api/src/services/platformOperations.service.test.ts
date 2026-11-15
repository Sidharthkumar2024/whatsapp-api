import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    platformOperationRun: {
      findFirst: mocks.findFirst,
      findUnique: mocks.findUnique,
      findMany: mocks.findMany,
      create: mocks.create,
      update: mocks.update,
      updateMany: mocks.updateMany,
    },
    $transaction: mocks.transaction,
  },
  Prisma: {
    PrismaClientKnownRequestError: class FakePrismaError extends Error {
      code = "P2002";
    },
  },
  PlatformOperationType: {
    BACKUP: "BACKUP",
    RESTORE: "RESTORE",
    DR_DRILL: "DR_DRILL",
    DEPLOY: "DEPLOY",
  },
  PlatformOperationMode: { DRY_RUN: "DRY_RUN", LIVE: "LIVE" },
  PlatformOperationStatus: {
    PENDING_APPROVAL: "PENDING_APPROVAL",
    APPROVED: "APPROVED",
    DISPATCHING: "DISPATCHING",
    DISPATCHED: "DISPATCHED",
    RUNNING: "RUNNING",
    SUCCEEDED: "SUCCEEDED",
    FAILED: "FAILED",
    CANCELLED: "CANCELLED",
  },
}));

import {
  PlatformOperationMode,
  PlatformOperationStatus,
  PlatformOperationType,
} from "@nexaflow/db";
import {
  applyPlatformOperationCallback,
  approvePlatformOperation,
  buildPlatformOperationPlan,
  dispatchPlatformOperation,
  requiredOperationConfirmation,
  signPlatformOperationPayload,
  verifyPlatformOperationSignature,
} from "./platformOperations.service";

function operation(overrides: Record<string, unknown> = {}) {
  return {
    id: "operation_1",
    tenantId: "platform_tenant",
    idempotencyKey: "request-12345678",
    type: "BACKUP",
    mode: "DRY_RUN",
    environment: "staging",
    reason: "Scheduled recovery readiness test",
    targetVersion: null,
    backupRef: null,
    plan: { safeguards: [], steps: [] },
    result: null,
    status: "PENDING_APPROVAL",
    requestedByUserId: "requester",
    approvedByUserId: null,
    approvedAt: null,
    dispatchedAt: null,
    externalRunId: null,
    completedAt: null,
    error: null,
    createdAt: new Date("2026-08-28T00:00:00.000Z"),
    updatedAt: new Date("2026-08-28T00:00:00.000Z"),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findFirst.mockResolvedValue(operation());
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation(async (callback: (tx: unknown) => unknown) =>
    callback({
      platformOperationRun: {
        findUnique: mocks.findUnique,
        update: mocks.update,
      },
    }),
  );
});

describe("platform operation planning", () => {
  it("requires immutable deploy and backup references for risky operation types", () => {
    expect(() =>
      buildPlatformOperationPlan({
        type: PlatformOperationType.DEPLOY,
        mode: PlatformOperationMode.DRY_RUN,
        environment: "staging",
      }),
    ).toThrow(/release version/i);
    expect(() =>
      buildPlatformOperationPlan({
        type: PlatformOperationType.RESTORE,
        mode: PlatformOperationMode.DRY_RUN,
        environment: "staging",
      }),
    ).toThrow(/backup reference/i);
  });

  it("requires typed confirmation only for live production restore/deploy", () => {
    expect(
      requiredOperationConfirmation({
        type: PlatformOperationType.RESTORE,
        mode: PlatformOperationMode.LIVE,
        environment: "production",
      }),
    ).toBe("RESTORE production");
    expect(
      requiredOperationConfirmation({
        type: PlatformOperationType.BACKUP,
        mode: PlatformOperationMode.LIVE,
        environment: "production",
      }),
    ).toBeNull();
  });
});

describe("signed orchestrator transport", () => {
  it("accepts the exact fresh payload and rejects tampering or replay", () => {
    const rawBody = JSON.stringify({ operationId: "operation_1" });
    const timestamp = "1787875200";
    const secret = "orchestrator-secret";
    const signature = signPlatformOperationPayload(rawBody, timestamp, secret);
    expect(
      verifyPlatformOperationSignature({
        rawBody,
        timestamp,
        signature,
        secret,
        now: Number(timestamp) * 1000,
      }),
    ).toBe(true);
    expect(
      verifyPlatformOperationSignature({
        rawBody: `${rawBody} `,
        timestamp,
        signature,
        secret,
        now: Number(timestamp) * 1000,
      }),
    ).toBe(false);
    expect(
      verifyPlatformOperationSignature({
        rawBody,
        timestamp,
        signature,
        secret,
        now: Number(timestamp) * 1000 + 301_000,
      }),
    ).toBe(false);
  });
});

describe("two-person lifecycle", () => {
  it("prevents a requester from approving their own operation", async () => {
    await expect(
      approvePlatformOperation({
        tenantId: "platform_tenant",
        id: "operation_1",
        approvedByUserId: "requester",
      }),
    ).rejects.toThrow(/requester cannot approve/i);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("records a distinct approver with a compare-and-swap transition", async () => {
    mocks.findFirst
      .mockResolvedValueOnce(operation())
      .mockResolvedValueOnce(
        operation({
          status: "APPROVED",
          approvedByUserId: "approver",
        }),
      );
    const result = await approvePlatformOperation({
      tenantId: "platform_tenant",
      id: "operation_1",
      approvedByUserId: "approver",
    });
    expect(result.status).toBe("APPROVED");
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "PENDING_APPROVAL" }),
        data: expect.objectContaining({ approvedByUserId: "approver" }),
      }),
    );
  });

  it("completes dry-run dispatch without calling an external orchestrator", async () => {
    mocks.findFirst
      .mockResolvedValueOnce(
        operation({ status: "APPROVED", approvedByUserId: "approver" }),
      )
      .mockResolvedValueOnce(
        operation({
          status: "SUCCEEDED",
          result: { dryRun: true },
        }),
      );
    const result = await dispatchPlatformOperation({
      tenantId: "platform_tenant",
      id: "operation_1",
    });
    expect(result.status).toBe("SUCCEEDED");
    expect(mocks.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: PlatformOperationStatus.SUCCEEDED,
          result: expect.objectContaining({ dryRun: true }),
        }),
      }),
    );
  });

  it("rejects callbacks whose external run id does not match", async () => {
    mocks.findUnique.mockResolvedValue(
      operation({
        status: "DISPATCHED",
        mode: "LIVE",
        externalRunId: "run_expected",
      }),
    );
    await expect(
      applyPlatformOperationCallback({
        operationId: "operation_1",
        externalRunId: "run_attacker",
        status: "SUCCEEDED",
      }),
    ).rejects.toThrow(/does not match/i);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
