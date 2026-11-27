import type { NextFunction, Response } from "express";
import type { RequestWithAuth } from "./auth";
import { assertChannelAvailable, type InboxChannel } from "../services/channelAvailability.service";

/** Cleanup remains possible; a disabled rollout never deletes credentials or history. */
export function requireAvailableChannel(channel: InboxChannel, allowCleanup = false) {
  return async (req: RequestWithAuth, _res: Response, next: NextFunction) => {
    if (allowCleanup && (req.method === "DELETE" || /\/disconnect\/?$/.test(req.path))) return next();
    try { await assertChannelAvailable(channel, req.tenantId); next(); } catch (error) { next(error); }
  };
}
