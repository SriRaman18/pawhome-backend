import type { NextFunction, Request, Response } from "express";
import { User } from "../modules/users/user.model";
import { ApiError } from "../utils/ApiError";
import { clearSessionCookie, SESSION_COOKIE_NAME, verifySessionToken } from "../utils/session";

/**
 * Reads the session cookie and returns the logged-in user, or null if there is no cookie.
 *
 * On every request we check the database, not just the token, because:
 * - a suspended user must be blocked immediately, even with a valid token;
 * - after a password change, tokenVersion increases and older tokens must stop working.
 *
 * When the session is no longer valid we also clear the cookie, so the browser
 * stops sending it.
 */
async function resolveSession(req: Request, res: Response): Promise<{ id: string } | null> {
  const token: unknown = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof token !== "string" || token.length === 0) {
    return null;
  }

  let payload;
  try {
    payload = verifySessionToken(token);
  } catch {
    // Expired, tampered with, or signed with another secret.
    clearSessionCookie(res);
    throw ApiError.unauthorized("Your session has expired. Please log in again.");
  }

  const user = await User.findById(payload.sub).select("status tokenVersion").lean();

  if (!user || user.tokenVersion !== payload.tv) {
    clearSessionCookie(res);
    throw ApiError.unauthorized("Your session has expired. Please log in again.");
  }

  if (user.status === "suspended") {
    clearSessionCookie(res);
    throw ApiError.forbidden("This account has been suspended");
  }

  return { id: String(user._id) };
}

/** Protects a route: only logged-in, active users get through. */
export async function authenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = await resolveSession(req, res);
  if (!user) {
    throw ApiError.unauthorized();
  }
  req.user = user;
  next();
}

/**
 * For public routes that show extra information to logged-in users (e.g. "isOwner").
 * A missing or invalid session is not an error here: the visitor is treated as anonymous.
 */
export async function optionalAuthenticate(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await resolveSession(req, res);
    if (user) {
      req.user = user;
    }
  } catch (error) {
    if (!(error instanceof ApiError)) {
      throw error;
    }
  }
  next();
}
