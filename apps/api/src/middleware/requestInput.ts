import express, { type NextFunction, type Request, type Response } from "express";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

type RawRequest = Request & { rawBody?: Buffer };
const keepRawBody = (req: Request, _res: Response, buf: Buffer) => { (req as RawRequest).rawBody = buf; };
const standard = express.json({ limit: "1mb", verify: keepRawBody as never });
// Meta sends webhook batches of up to 3 MB, and a quick-reply import allows a 2 MB file.
const large = express.json({ limit: "4mb", verify: keepRawBody as never });
const LARGE_JSON = /^\/(webhooks\/whatsapp|api\/v1\/canned-replies\/import)\/?$/;

export function jsonBody(req: Request, res: Response, next: NextFunction) {
  return (LARGE_JSON.test(req.path) ? large : standard)(req, res, next);
}

function withoutNul(value: unknown): unknown {
  if (typeof value === "string") return value.split("\0").join("");
  if (Array.isArray(value)) return value.map(withoutNul);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key.split("\0").join(""), withoutNul(item)]));
  }
  return value;
}

/**
 * Postgres cannot store a NUL character. Prisma batches lookups made at the same
 * moment, so one request with a NUL id also failed other people's requests.
 * In a URL it is never valid; in a body it is dropped, so a provider webhook
 * is still accepted. Signatures use rawBody, which stays untouched.
 */
export function rejectNulCharacters(req: Request, _res: Response, next: NextFunction) {
  if (/%00/.test(req.originalUrl)) {
    next(new ApiError(ErrorCodes.BAD_REQUEST, 400, "The address contains an invalid character."));
    return;
  }
  if ((req as RawRequest).rawBody?.includes("\\u0000")) req.body = withoutNul(req.body);
  next();
}
