import { prisma, type Prisma } from "@nexaflow/db";
import { z } from "zod";
import { logAudit, type AuditInput } from "./audit.service";

const platformSettingId = "platform";
const taxBps = z.number().int().min(0).max(10_000);
export const customerPlanCheckoutTaxPatch = z.object({ taxBps }).strict();

type CheckoutTax = {
  taxBps: number | null;
  source: "saved" | "deployment" | "unset";
};

export async function getCustomerPlanCheckoutTax(
  client: Pick<Prisma.TransactionClient, "platformSetting"> = prisma,
): Promise<CheckoutTax> {
  const row = await client.platformSetting.findUnique({
    where: { id: platformSettingId },
    select: { customerPlanCheckoutTaxBps: true },
  });
  if (row?.customerPlanCheckoutTaxBps != null) {
    return { taxBps: taxBps.parse(row.customerPlanCheckoutTaxBps), source: "saved" };
  }

  const value = process.env.CUSTOMER_PLAN_CHECKOUT_TAX_BPS?.trim() ?? "";
  const fallback = taxBps.safeParse(/^\d{1,5}$/.test(value) ? Number(value) : undefined);
  return fallback.success ? { taxBps: fallback.data, source: "deployment" } : { taxBps: null, source: "unset" };
}

export async function setCustomerPlanCheckoutTax(
  input: z.infer<typeof customerPlanCheckoutTaxPatch>,
  actor: Pick<AuditInput, "userId" | "ipAddress" | "userAgent">,
): Promise<CheckoutTax> {
  return prisma.$transaction(async tx => {
    const settings = { customerPlanCheckoutTaxBps: input.taxBps };
    await tx.platformSetting.upsert({
      where: { id: platformSettingId },
      create: { id: platformSettingId, ...settings },
      update: settings,
      select: { id: true },
    });
    await logAudit({
      ...actor,
      tenantId: null,
      action: "UPDATE",
      resource: "CustomerPlanCheckoutTax",
      resourceId: platformSettingId,
      newValues: input,
    }, tx);
    return { taxBps: input.taxBps, source: "saved" };
  });
}
