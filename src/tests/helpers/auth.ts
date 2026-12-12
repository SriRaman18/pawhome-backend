import request from "supertest";
import { app } from "../../app";

export const ALLOWED_ORIGIN = "http://localhost:3000";

let phoneCounter = 0;

/** A different valid Indian mobile number each call. */
export function uniquePhone(): string {
  phoneCounter += 1;
  return `+9198${String(phoneCounter).padStart(8, "0")}`;
}

export function registrationBody(overrides: Record<string, unknown> = {}) {
  return {
    fullName: "Ananya Kumar",
    phone: uniquePhone(),
    password: "Example123",
    location: { state: "Tamil Nadu", city: "Erode" },
    ...overrides,
  };
}

/**
 * Registers a user and returns a supertest "agent": it keeps cookies between
 * requests, like a browser, so later calls are authenticated.
 */
export async function registerAgent(overrides: Record<string, unknown> = {}) {
  const agent = request.agent(app);
  const body = registrationBody(overrides);
  const response = await agent.post("/api/v1/auth/register").set("Origin", ALLOWED_ORIGIN).send(body);
  if (response.status !== 201) {
    throw new Error(`Test registration failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return { agent, body, user: response.body.data as { id: string; phone: string } };
}

/** Reads the ph_session cookie from a response's Set-Cookie headers. */
export function getSessionCookie(setCookieHeader: string[] | string | undefined): string | undefined {
  const cookies = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  return cookies.find((cookie) => cookie.startsWith("ph_session="));
}
