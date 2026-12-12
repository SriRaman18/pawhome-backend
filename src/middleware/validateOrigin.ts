import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { ApiError } from "../utils/ApiError";

/**
 * CSRF protection for state-changing requests (POST, PUT, PATCH, DELETE).
 *
 * The session lives in a cookie, and browsers attach cookies automatically, so a
 * malicious site could try to make a user's browser send a request to our API.
 * Browsers always say where a request came from in the Origin header (or Referer),
 * and a page cannot fake those. So we only accept writes coming from our own frontend.
 *
 * We also require JSON bodies: an HTML <form> on another site cannot send
 * application/json without triggering a CORS preflight, which our CORS allowlist blocks.
 *
 * This runs before authentication, for every route.
 */

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getRequestOrigin(req: Request): string | null {
  const origin = req.get("origin");
  if (origin) {
    return origin;
  }

  const referer = req.get("referer");
  if (referer) {
    try {
      return new URL(referer).origin;
    } catch {
      return null;
    }
  }

  return null;
}

function hasBody(req: Request): boolean {
  const contentLength = req.get("content-length");
  if (contentLength !== undefined) {
    return Number(contentLength) > 0;
  }
  return req.get("transfer-encoding") !== undefined;
}

export function validateOrigin(req: Request, _res: Response, next: NextFunction): void {
  if (!STATE_CHANGING_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = getRequestOrigin(req);
  if (!origin || !env.writeOrigins.includes(origin)) {
    next(new ApiError(403, "CSRF_REJECTED", "Request origin is not allowed"));
    return;
  }

  // Requests with no body (e.g. POST /auth/logout) may omit Content-Type.
  // If a Content-Type is sent, or there is a body, it must be JSON.
  const contentTypeHeader = req.get("content-type");
  if ((contentTypeHeader || hasBody(req)) && !req.is("application/json")) {
    next(
      new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json"),
    );
    return;
  }

  next();
}
