import express, { type RequestHandler } from "express";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

const parse = express.json({ limit: "128kb" });

// Keep parser failures bounded and independent of the global 1 MiB parser.
// Never reflect malformed provider JSON (or a secret embedded in it).
export const telegramWebhookJson: RequestHandler = (req, res, next) => {
  parse(req, res, (error?: { type?: string }) => {
    if (error) {
      next(new ApiError(ErrorCodes.BAD_REQUEST, error.type === "entity.too.large" ? 413 : 400,
        error.type === "entity.too.large" ? "Telegram update is too large." : "Invalid Telegram webhook JSON."));
      return;
    }
    next();
  });
};
