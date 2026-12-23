import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getEffectiveChannelAvailability } from "./channelAvailability.service";

export interface CommentAutomationSummary {
  recordedComments: number;
  successfulRuns: number;
  failedRuns: number;
}

/** Matched/logged comments, not total provider comments or individual replies. */
export async function getCommentAutomationSummary(tenantId: string): Promise<CommentAutomationSummary> {
  const { channels } = await getEffectiveChannelAvailability(tenantId);
  const platforms = [channels.INSTAGRAM ? "INSTAGRAM" : null, channels.FACEBOOK ? "FACEBOOK" : null]
    .filter((platform): platform is string => platform !== null);
  if (!platforms.length) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Comment automation channels are unavailable for this workspace.");
  }
  // A single query keeps the three figures on the same recorded snapshot.
  // SENT means the complete recorded run succeeded; a run may contain both
  // a private reply and a public note. Partial sends remain FAILED.
  const groups = await prisma.commentReplyLog.groupBy({
    by: ["status"], where: { tenantId, platform: { in: platforms } }, _count: { _all: true },
  });
  return groups.reduce((summary, group) => ({
    recordedComments: summary.recordedComments + group._count._all,
    successfulRuns: summary.successfulRuns + (group.status === "SENT" ? group._count._all : 0),
    failedRuns: summary.failedRuns + (group.status === "FAILED" ? group._count._all : 0),
  }), { recordedComments: 0, successfulRuns: 0, failedRuns: 0 });
}
