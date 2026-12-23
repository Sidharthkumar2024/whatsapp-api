import pino from "pino";
import { randomUUID } from "node:crypto";
import type { Request, Response, NextFunction } from "express";

// Determine log level based on environment
const getLogLevel = (): string => {
  if (process.env.NODE_ENV === "production") {
    return process.env.LOG_LEVEL || "info";
  }
  return process.env.LOG_LEVEL || "debug";
};

// Create base logger instance
export const logger = pino({
  level: getLogLevel(),
  transport:
    process.env.NODE_ENV !== "production"
      ? {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:standard",
            ignore: "pid,hostname",
          },
        }
      : undefined, // JSON in production for log aggregators
  formatters: {
    level: (label) => ({ level: label.toUpperCase() }),
  },
  timestamp: pino.stdTimeFunctions.isoTime,
});

// Extend Express Request type to include requestId
declare module "express-serve-static-core" {
  interface Request {
    requestId?: string;
  }
}

/**
 * Create a child logger with context (e.g., tenantId, userId, requestId)
 */
export function createContextLogger(context: Record<string, unknown>) {
  return logger.child(context);
}

export function requestLogUrl(url: string): string {
  const path = url.split("?", 1)[0];
  // The token in a lead URL is its credential, and the query can hold the lead.
  if (/^\/webhooks\/leads\//i.test(path)) return "/webhooks/leads/:token";
  return /^(?:\/api\/v1\/auth\/google\/(?:start|callback)|\/api\/v1\/integrations\/oauth\/(?:google|shopify)\/callback|\/api\/v1\/social\/(?:meta|youtube)\/oauth\/callback|\/api\/v1\/(?:instagram|facebook)\/webhook|\/webhooks\/whatsapp)\/?$/i.test(path) ? path : url;
}

/**
 * Middleware to add request ID and log HTTP requests
 */
export function requestLoggerMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    // Generate unique request ID
    req.requestId = randomUUID();

    // Start timer for response time
    const start = Date.now();

    // Log after response completes
    res.on("finish", () => {
      const duration = Date.now() - start;

      logger.info(
        {
          requestId: req.requestId,
          method: req.method,
          url: requestLogUrl(req.originalUrl),
          statusCode: res.statusCode,
          duration: `${duration}ms`,
          ip: req.ip,
          userAgent: req.headers["user-agent"],
        },
        "HTTP Request",
      );
    });

    next();
  };
}

/**
 * Log errors with stack traces and context
 */
export function logError(error: Error, context?: Record<string, unknown>): void {
  logger.error(
    {
      ...context,
      error: {
        message: error.message,
        stack: error.stack,
        name: error.name,
      },
    },
    "Error occurred",
  );
}
