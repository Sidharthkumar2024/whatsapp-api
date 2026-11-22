import type { NextFunction, Response } from "express";
import { prisma } from "@nexaflow/db";
import { UserRole } from "@nexaflow/shared";
import type { RequestWithAuth } from "./auth";
import { assertPartnerFirstTermPaid, firstTermPaymentSelect } from "../services/partnerFirstTerm.service";

export async function requirePartnerFirstTermPaid(req: RequestWithAuth, _res: Response, next: NextFunction) {
  if (req.userRole === UserRole.WHITE_LABEL_ADMIN && req.tenantId) {
    try {
      const partner = await prisma.tenant.findFirst({
        where: { id: req.tenantId, type: "WHITE_LABEL" },
        select: firstTermPaymentSelect,
      });
      if (partner) assertPartnerFirstTermPaid(partner);
    } catch (error) {
      next(error);
      return;
    }
  }
  next();
}
