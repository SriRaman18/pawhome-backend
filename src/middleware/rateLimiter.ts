import type { NextFunction, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { env } from "../config/env";
import { ApiError } from "../utils/ApiError";

/**
 * Rate limits slow down password guessing and abuse.
 *
 * Counters are kept in memory. That is correct for a single server process.
 * If the API is ever run as several instances, each one keeps its own counters
 * (limits become per-instance). A shared store would be needed then; it is
 * deliberately not added for the MVP.
 */

const ONE_MINUTE = 60 * 1000;

// Hand the error to the central error handler so the response uses the approved format.
function rejectWithApiError(_req: Request, _res: Response, next: NextFunction) {
  next(new ApiError(429, "RATE_LIMIT_EXCEEDED", "Too many requests. Please wait a minute and try again."));
}

/** /auth routes: 10 requests per minute per IP address. */
export const authRateLimiter = rateLimit({
  windowMs: ONE_MINUTE,
  limit: env.RATE_LIMIT_AUTH_PER_MINUTE,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rejectWithApiError,
});

/**
 * Write routes: 60 requests per minute per logged-in user.
 * Must be placed after `authenticate`, because it uses req.user.
 */
export const writeRateLimiter = rateLimit({
  windowMs: ONE_MINUTE,
  limit: env.RATE_LIMIT_WRITE_PER_MINUTE,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => {
    if (!req.user) {
      throw new Error("writeRateLimiter must run after authenticate");
    }
    return `user:${req.user.id}`;
  },
  handler: rejectWithApiError,
});
