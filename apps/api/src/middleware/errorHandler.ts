import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { captureException } from "../lib/observability";
import { requestLogUrl } from "../lib/logger";

const RACE_RESPONSES: Record<string, { status: number; code: string; message: string }> = {
  P2002: { status: 409, code: ErrorCodes.CONFLICT, message: "This already exists, or was just saved by another request. Refresh and try again." },
  P2003: { status: 409, code: ErrorCodes.CONFLICT, message: "A linked item no longer exists, or this is still in use. Refresh and try again." },
  P2025: { status: 404, code: ErrorCodes.NOT_FOUND, message: "This item no longer exists. Refresh and try again." },
  P2034: { status: 409, code: ErrorCodes.CONFLICT, message: "Someone else changed this at the same moment. Try again." },
};

/**
 * Global error handler middleware. Must be the last middleware registered.
 */
export const errorHandler = (
  err: Error | ApiError | ZodError,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  console.error("[ERROR]", {
    message: err.message,
    code: err instanceof ApiError ? err.code : err.constructor.name,
    url: requestLogUrl(req.originalUrl),
    method: req.method,
    timestamp: new Date().toISOString(),
  });

  if (err instanceof ApiError) {
    res.status(err.statusCode).json({
      success: false,
      error: { code: err.code, message: err.message },
    });
    return;
  }

  if (err instanceof ZodError) {
    const detail = err.issues
      .map((e) => `${e.path.join(".") || "body"}: ${e.message}`)
      .join("; ");
    res.status(400).json({
      success: false,
      error: {
        code: ErrorCodes.BAD_REQUEST,
        message: `Validation failed: ${detail}`,
      },
    });
    return;
  }

  // Anthropic SDK throws AuthenticationError / APIError with .status — surface it.
  const maybeStatus = (err as { status?: number }).status;
  const looksLikeAnthropic =
    typeof maybeStatus === "number" &&
    /anthropic|claude/i.test(err.message ?? "");
  if (looksLikeAnthropic) {
    res.status(maybeStatus).json({
      success: false,
      error: {
        code: maybeStatus === 401 ? ErrorCodes.UNAUTHORIZED : ErrorCodes.BAD_REQUEST,
        message: `AI provider error: ${err.message}`,
      },
    });
    return;
  }

  // Unreadable or oversized request bodies (body-parser) are the caller's error.
  const bodyError = (err as { type?: string }).type;
  if (typeof bodyError === "string" && typeof maybeStatus === "number" && maybeStatus >= 400 && maybeStatus < 500) {
    res.status(maybeStatus).json({
      success: false,
      error: {
        code: ErrorCodes.BAD_REQUEST,
        message: bodyError === "entity.too.large"
          ? "This request is too large. Send a smaller file or fewer items."
          : "The request body could not be read. Send valid JSON.",
      },
    });
    return;
  }

  // A record that changed or vanished between our check and the write. Still
  // captured, because a frequent one points at a missing check.
  const raced = err instanceof Prisma.PrismaClientKnownRequestError ? RACE_RESPONSES[err.code] : undefined;
  if (raced) {
    captureException(err, { url: requestLogUrl(req.originalUrl), method: req.method });
    res.status(raced.status).json({ success: false, error: { code: raced.code, message: raced.message } });
    return;
  }

  // 500-class — capture in Sentry. ApiError / ZodError are caller bugs and
  // already returned above; this branch is the truly unexpected one.
  captureException(err, {
    url: requestLogUrl(req.originalUrl),
    method: req.method,
  });

  res.status(500).json({
    success: false,
    error: {
      code: ErrorCodes.INTERNAL_SERVER_ERROR,
      message:
        process.env.NODE_ENV === "production"
          ? "Internal server error"
          : err.message ?? "Internal server error",
    },
  });
};
