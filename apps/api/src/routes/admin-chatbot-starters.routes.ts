import { Router, type NextFunction, type Response } from "express";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { requireAuth, type RequestWithAuth } from "../middleware/auth";
import { PlatformCapabilities, requirePlatformCapability } from "../middleware/rbac";
import { extractRequestMeta } from "../services/audit.service";
import {
  chatbotStarterRevisionSchema, createChatbotStarter, createChatbotStarterSchema,
  listChatbotStarters, saveChatbotStarter, updateChatbotStarterSchema,
} from "../services/chatbotStarter.service";

const router = Router();
const idSchema = z.string().cuid();
const canManage = requirePlatformCapability(PlatformCapabilities.TENANT_MUTATE);

router.use(requireAuth, requirePlatformCapability(PlatformCapabilities.READ), (req: RequestWithAuth, _res, next) => {
  if (req.impersonating || req.actorUserId) {
    return next(new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Exit the support session to manage shared chatbot starters."));
  }
  next();
});

router.get("/", async (_req, res, next) => {
  try {
    res.set("Cache-Control", "private, no-store").json({ success: true, data: await listChatbotStarters() });
  } catch (error) { next(error); }
});

router.post("/", canManage, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const data = await createChatbotStarter(createChatbotStarterSchema.parse(req.body), { ...extractRequestMeta(req), userId: req.userId! });
    res.status(201).json({ success: true, data });
  } catch (error) { next(error); }
});

router.patch("/:id", canManage, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { expectedUpdatedAt, ...input } = updateChatbotStarterSchema.parse(req.body);
    const data = await saveChatbotStarter({
      id: idSchema.parse(req.params.id), expectedUpdatedAt, input, mode: "edit",
      audit: { ...extractRequestMeta(req), userId: req.userId! },
    });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

router.post("/:id/publish", canManage, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { expectedUpdatedAt } = chatbotStarterRevisionSchema.parse(req.body);
    const data = await saveChatbotStarter({
      id: idSchema.parse(req.params.id), expectedUpdatedAt, mode: "publish",
      audit: { ...extractRequestMeta(req), userId: req.userId! },
    });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

export default router;
