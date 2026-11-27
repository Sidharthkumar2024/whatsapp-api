import type { Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

export type PartnerPaymentOwner = { tenantId: string; userId: string };

export async function assertPartnerPaymentOwner(db: Pick<Prisma.TransactionClient, "user">, owner: PartnerPaymentOwner) {
  const member = await db.user.findFirst({
    where: {
      id: owner.userId, tenantId: owner.tenantId, role: "WHITE_LABEL_ADMIN", status: "ACTIVE",
      OR: [{ partnerRole: "OWNER" }, { partnerRole: null }],
      tenant: { type: "WHITE_LABEL", status: "ACTIVE" },
    },
    select: { id: true },
  });
  if (!member) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "An active partner owner is required.");
}
