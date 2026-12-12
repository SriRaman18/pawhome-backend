import type { CookieOptions, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

/**
 * Session = a signed JWT stored in an HTTP-only cookie.
 *
 * - HTTP-only: JavaScript in the page cannot read it, so an XSS bug cannot steal it.
 * - The JWT holds only the user id (`sub`) and their tokenVersion (`tv`).
 *   Changing the password increments tokenVersion, which makes every older token invalid.
 */

export const SESSION_COOKIE_NAME = "ph_session";
const SESSION_DURATION_SECONDS = 7 * 24 * 60 * 60; // 7 days

export type SessionPayload = {
  sub: string;
  tv: number;
};

export function signSessionToken(userId: string, tokenVersion: number): string {
  return jwt.sign({ tv: tokenVersion }, env.JWT_SECRET, {
    subject: userId,
    expiresIn: SESSION_DURATION_SECONDS,
    algorithm: "HS256",
  });
}

/** Throws (jwt.TokenExpiredError / jwt.JsonWebTokenError) when the token is invalid or expired. */
export function verifySessionToken(token: string): SessionPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
  if (typeof decoded === "string" || typeof decoded.sub !== "string" || typeof decoded.tv !== "number") {
    throw new jwt.JsonWebTokenError("Malformed session token");
  }
  return { sub: decoded.sub, tv: decoded.tv };
}

/**
 * Cookie settings. Exported as a pure function so tests can check the production
 * settings without running in production.
 */
export function buildSessionCookieOptions(config: {
  isProduction: boolean;
  cookieDomain?: string;
}): CookieOptions {
  return {
    httpOnly: true,
    secure: config.isProduction, // HTTPS-only in production; local development runs on plain HTTP
    sameSite: "lax",
    path: "/",
    domain: config.cookieDomain, // ".pawhome.in" in production, unset in development
  };
}

const cookieOptions = buildSessionCookieOptions({
  isProduction: env.isProduction,
  cookieDomain: env.COOKIE_DOMAIN,
});

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    ...cookieOptions,
    maxAge: SESSION_DURATION_SECONDS * 1000,
  });
}

/** Browsers only delete a cookie when path/domain/flags match the ones it was set with. */
export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, cookieOptions);
}
