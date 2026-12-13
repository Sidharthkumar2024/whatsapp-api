import { Router, type NextFunction, type Response } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { RequestWithApiKey } from "../middleware/apiKeyAuth";
import { exactTemplateSelection, exactTemplateSendInput } from "../services/publicTemplateExact.contracts";
import { inspectPublicExactTemplate, sendPublicExactTemplate } from "../services/publicTemplateExact.service";
const router = Router();
const params = z.object({ templateId: z.string().min(1).max(191).regex(/^[A-Za-z0-9_-]+$/) }).strict();
function scope(request: RequestWithApiKey) {
  if (!request.tenantId || !request.apiKeyId) throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Current API key required.");
  return { tenantId: request.tenantId, apiKeyId: request.apiKeyId };
}
// Mounted AFTER requireApiKey in public-api.routes. Service rechecks current
// key/number ownership before evidence and immediately before provider POST.
router.get("/templates/:templateId/exact", async (request: RequestWithApiKey, response: Response, next: NextFunction) => {
  try {
    response.setHeader("Cache-Control", "private, no-store");
    const { templateId } = params.parse(request.params), selection = exactTemplateSelection.parse(request.query);
    response.json({ success: true, data: await inspectPublicExactTemplate(scope(request), { templateId, ...selection }) });
  } catch (error) { next(error); }
});
router.post("/messages/template-exact", async (request: RequestWithApiKey, response: Response, next: NextFunction) => {
  try {
    response.setHeader("Cache-Control", "private, no-store"); z.object({}).strict().parse(request.query);
    response.json({ success: true, data: await sendPublicExactTemplate(scope(request), exactTemplateSendInput.parse(request.body)) });
  } catch (error) { next(error); }
});
export default router;
