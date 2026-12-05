import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ groups: vi.fn(), availability: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { commentReplyLog: { groupBy: m.groups } } }));
vi.mock("./channelAvailability.service", () => ({ getEffectiveChannelAvailability: m.availability }));
import { getCommentAutomationSummary } from "./commentAutomationSummary.service";

beforeEach(() => {
  vi.resetAllMocks();
  m.availability.mockResolvedValue({ channels: { INSTAGRAM: true, FACEBOOK: true } });
  m.groups.mockResolvedValue([]);
});

describe("recorded comment automation summary", () => {
  it("counts all recorded comments but only complete SENT runs as successful", async () => {
    m.groups.mockResolvedValue([
      { status: "SENT", _count: { _all: 7 } },
      { status: "FAILED", _count: { _all: 3 } },
      { status: "PENDING", _count: { _all: 2 } },
    ]);
    expect(await getCommentAutomationSummary("workspace-a")).toEqual({ recordedComments: 12, successfulRuns: 7, failedRuns: 3 });
    expect(m.groups).toHaveBeenCalledExactlyOnceWith({
      by: ["status"], where: { tenantId: "workspace-a", platform: { in: ["INSTAGRAM", "FACEBOOK"] } }, _count: { _all: true },
    });
  });

  it.each(["INSTAGRAM", "FACEBOOK"])("includes only the enabled %s platform, never other workspace history", async platform => {
    m.availability.mockResolvedValue({ channels: { INSTAGRAM: platform === "INSTAGRAM", FACEBOOK: platform === "FACEBOOK" } });
    await getCommentAutomationSummary("workspace-b");
    expect(m.groups).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "workspace-b", platform: { in: [platform] } } }));
  });

  it("returns a real zero only after a successful empty query", async () => {
    expect(await getCommentAutomationSummary("empty-workspace")).toEqual({ recordedComments: 0, successfulRuns: 0, failedRuns: 0 });
    expect(m.groups).toHaveBeenCalledTimes(1);
  });

  it("does not disguise database or availability failures as zero", async () => {
    m.groups.mockRejectedValueOnce(new Error("storage unavailable"));
    await expect(getCommentAutomationSummary("workspace-a")).rejects.toThrow("storage unavailable");
    m.availability.mockRejectedValueOnce(new Error("availability unavailable"));
    await expect(getCommentAutomationSummary("workspace-a")).rejects.toThrow("availability unavailable");
  });

  it("fails closed before querying history when both channels are disabled", async () => {
    m.availability.mockResolvedValue({ channels: { INSTAGRAM: false, FACEBOOK: false } });
    await expect(getCommentAutomationSummary("workspace-a")).rejects.toMatchObject({ statusCode: 403 });
    expect(m.groups).not.toHaveBeenCalled();
  });
});
