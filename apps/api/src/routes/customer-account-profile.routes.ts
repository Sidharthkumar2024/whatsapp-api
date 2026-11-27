import { Router, type RequestHandler } from "express";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { z } from "zod";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requireRole } from "../middleware/rbac";
import { extractRequestMeta, logAudit } from "../services/audit.service";

const phone = z.string().trim().max(32).transform(value => value.replace(/[\s().-]/g, ""))
  .refine(value => !value || /^\+[1-9]\d{6,14}$/.test(value), "Include the country code, starting with +.");
const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().max(80),
  mobileNumber: phone,
  whatsappNumber: phone,
  contactEmail: z.union([z.literal(""), z.string().trim().email().max(254)]),
  gstin: z.string().trim().toUpperCase().refine(value => !value || /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[A-Z\d]$/.test(value), "Enter a 15-character GSTIN.").optional(),
}).strict();

async function readProfile(client: Pick<Prisma.TransactionClient, "user" | "customerInvoiceProfile">, req: RequestWithAuth) {
  const user = await client.user.findFirst({
    where: { id: req.userId!, tenantId: req.tenantId! },
    select: { name: true, email: true, customerAccountProfile: true },
  });
  if (!user) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Account profile not found.");
  const profile = user.customerAccountProfile;
  const [existingFirstName, ...remainingName] = user.name.trim().split(/\s+/);
  const canManageBilling = req.userRole === UserRole.BUSINESS_ADMIN;
  const billing = canManageBilling
    ? await client.customerInvoiceProfile.findUnique({ where: { tenantId: req.tenantId! }, select: { gstin: true } })
    : null;
  return {
    firstName: profile?.firstName ?? existingFirstName,
    lastName: profile ? profile.lastName ?? "" : remainingName.join(" "),
    mobileNumber: profile?.mobileNumber ?? "",
    whatsappNumber: profile?.whatsappNumber ?? "",
    contactEmail: profile?.contactEmail ?? "",
    signInEmail: user.email,
    gstin: billing?.gstin ?? "",
    canManageBilling,
  };
}

const router = Router();
const privateAccount: RequestHandler = (req: RequestWithAuth, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.impersonating) return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Open your own account to manage profile details."));
  next();
};
router.use(requireAuth, requireTenantScope, requireRole(UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD), privateAccount);

router.get("/", async (req: RequestWithAuth, res, next) => {
  try {
    res.json({ success: true, data: await readProfile(prisma, req) });
  } catch (error) { next(error); }
});

router.put("/", async (req: RequestWithAuth, res, next) => {
  try {
    const { gstin, firstName, lastName, mobileNumber, whatsappNumber, contactEmail } = profileSchema.parse(req.body);
    if (gstin !== undefined && req.userRole !== UserRole.BUSINESS_ADMIN) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Only a Business Admin can edit invoice details.");
    }
    const userId = req.userId!;
    const tenantId = req.tenantId!;
    const fields = { firstName, lastName: lastName || null, mobileNumber: mobileNumber || null, whatsappNumber: whatsappNumber || null, contactEmail: contactEmail || null };
    const profile = await prisma.$transaction(async tx => {
      await tx.user.update({ where: { id: userId, tenantId, role: req.userRole }, data: { name: [firstName, lastName].filter(Boolean).join(" ") } });
      await tx.customerAccountProfile.upsert({ where: { userId }, create: { userId, ...fields }, update: fields });
      if (gstin) {
        await tx.customerInvoiceProfile.upsert({ where: { tenantId }, create: { tenantId, gstin }, update: { gstin } });
      } else if (gstin === "") {
        await tx.customerInvoiceProfile.deleteMany({ where: { tenantId } });
      }
      await logAudit({ tenantId, userId, action: "UPDATE", resource: "CustomerAccountProfile", resourceId: userId,
        newValues: { fields: [...Object.keys(fields), ...(gstin === undefined ? [] : ["gstin"])] }, ...extractRequestMeta(req) }, tx);
      return readProfile(tx, req);
    });
    res.json({ success: true, data: profile });
  } catch (error) { next(error); }
});

export default router;
