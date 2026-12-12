import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app";
import { User } from "../modules/users/user.model";
import { buildSessionCookieOptions } from "../utils/session";
import { ALLOWED_ORIGIN, getSessionCookie, registerAgent, registrationBody } from "./helpers/auth";
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from "./helpers/testDatabase";

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

function post(path: string, body?: object) {
  const req = request(app).post(path).set("Origin", ALLOWED_ORIGIN);
  return body ? req.send(body) : req;
}

describe("POST /auth/register", () => {
  it("creates the user, normalizes the phone, sets the session cookie and returns a safe DTO", async () => {
    const response = await post("/api/v1/auth/register", registrationBody({ phone: "98765 43210" }));

    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      fullName: "Ananya Kumar",
      displayName: "Ananya K.",
      phone: "+919876543210",
      location: { state: "Tamil Nadu", city: "Erode", country: "IN" },
      bio: null,
      photo: null,
    });
    expect(response.body.data.id).toMatch(/^[a-f0-9]{24}$/);
    expect(response.body.data).not.toHaveProperty("passwordHash");
    expect(response.body.data).not.toHaveProperty("tokenVersion");
    expect(response.body.data).not.toHaveProperty("status");
    expect(getSessionCookie(response.headers["set-cookie"])).toBeDefined();
  });

  it("stores only a bcrypt hash of the password", async () => {
    await post("/api/v1/auth/register", registrationBody({ phone: "+919876543210" }));

    const stored = await User.findOne({ phone: "+919876543210" }).select("+passwordHash").lean();
    expect(stored?.passwordHash).not.toBe("Example123");
    expect(await bcrypt.compare("Example123", stored!.passwordHash)).toBe(true);
  });

  it("sets an HTTP-only, SameSite=Lax, 7-day cookie (no Secure/Domain in development)", async () => {
    const response = await post("/api/v1/auth/register", registrationBody());
    const cookie = getSessionCookie(response.headers["set-cookie"])!;

    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain(`Max-Age=${7 * 24 * 60 * 60}`);
    expect(cookie).not.toContain("Secure");
    expect(cookie).not.toContain("Domain=");
  });

  it("returns 400 with field errors for invalid input", async () => {
    const response = await post("/api/v1/auth/register", {
      fullName: "A1",
      phone: "12345",
      password: "short",
      location: { state: "Atlantis", city: "X" },
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    const paths = response.body.error.fields.map((field: { path: string }) => field.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        "body.fullName",
        "body.phone",
        "body.password",
        "body.location.state",
        "body.location.city",
      ]),
    );
  });

  it("requires both a letter and a digit in the password", async () => {
    const lettersOnly = await post("/api/v1/auth/register", registrationBody({ password: "OnlyLetters" }));
    const digitsOnly = await post("/api/v1/auth/register", registrationBody({ password: "12345678" }));

    expect(lettersOnly.status).toBe(400);
    expect(digitsOnly.status).toBe(400);
  });

  it("rejects protected fields such as status or tokenVersion", async () => {
    const response = await post("/api/v1/auth/register", registrationBody({ status: "active", tokenVersion: 5 }));
    expect(response.status).toBe(400);
  });

  it("returns 409 for a phone number that is already registered (in any format)", async () => {
    await post("/api/v1/auth/register", registrationBody({ phone: "+919876543210" }));
    const response = await post("/api/v1/auth/register", registrationBody({ phone: "09876543210" }));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("DUPLICATE_RESOURCE");
  });
});

describe("POST /auth/login", () => {
  beforeEach(async () => {
    await post("/api/v1/auth/register", registrationBody({ phone: "+919876543210" }));
  });

  it("logs in with correct credentials and sets the session cookie", async () => {
    const response = await post("/api/v1/auth/login", { phone: "9876543210", password: "Example123" });

    expect(response.status).toBe(200);
    expect(response.body.data.phone).toBe("+919876543210");
    expect(getSessionCookie(response.headers["set-cookie"])).toBeDefined();
  });

  it("gives the same 401 for a wrong password and an unknown phone", async () => {
    const wrongPassword = await post("/api/v1/auth/login", { phone: "+919876543210", password: "Wrong1234" });
    const unknownPhone = await post("/api/v1/auth/login", { phone: "+919000000000", password: "Example123" });

    expect(wrongPassword.status).toBe(401);
    expect(unknownPhone.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownPhone.body);
    expect(getSessionCookie(wrongPassword.headers["set-cookie"])).toBeUndefined();
  });

  it("rejects a suspended account with 403", async () => {
    await User.updateOne({ phone: "+919876543210" }, { status: "suspended" });

    const response = await post("/api/v1/auth/login", { phone: "+919876543210", password: "Example123" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
    expect(getSessionCookie(response.headers["set-cookie"])).toBeUndefined();
  });
});

describe("POST /auth/logout", () => {
  it("clears the cookie and returns 204, after which protected routes reject the browser", async () => {
    const { agent } = await registerAgent();

    const logout = await agent.post("/api/v1/auth/logout").set("Origin", ALLOWED_ORIGIN);
    expect(logout.status).toBe(204);
    expect(getSessionCookie(logout.headers["set-cookie"])).toContain("Expires=Thu, 01 Jan 1970");

    const me = await agent.get("/api/v1/users/me");
    expect(me.status).toBe(401);
  });
});

describe("Session validation on protected routes", () => {
  it("returns 401 without a session cookie", async () => {
    const response = await request(app).get("/api/v1/users/me");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects an expired token and clears the cookie", async () => {
    const { user } = await registerAgent();
    const expiredToken = jwt.sign({ tv: 0, exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET!, {
      subject: user.id,
    });

    const response = await request(app).get("/api/v1/users/me").set("Cookie", `ph_session=${expiredToken}`);

    expect(response.status).toBe(401);
    expect(getSessionCookie(response.headers["set-cookie"])).toContain("Expires=Thu, 01 Jan 1970");
  });

  it("rejects a token signed with a different secret", async () => {
    const { user } = await registerAgent();
    const forged = jwt.sign({ tv: 0 }, "an-attacker-secret-that-is-long-enough!!", { subject: user.id });

    const response = await request(app).get("/api/v1/users/me").set("Cookie", `ph_session=${forged}`);
    expect(response.status).toBe(401);
  });

  it("rejects a token whose tokenVersion no longer matches the database", async () => {
    const { agent, user } = await registerAgent();
    await User.updateOne({ _id: user.id }, { $inc: { tokenVersion: 1 } });

    const response = await agent.get("/api/v1/users/me");
    expect(response.status).toBe(401);
  });

  it("rejects a suspended user with 403 and clears their cookie", async () => {
    const { agent, user } = await registerAgent();
    await User.updateOne({ _id: user.id }, { status: "suspended" });

    const response = await agent.get("/api/v1/users/me");

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
    expect(getSessionCookie(response.headers["set-cookie"])).toContain("Expires=Thu, 01 Jan 1970");
  });
});

describe("Production cookie settings", () => {
  it("uses Secure and the .pawhome.in domain in production", () => {
    expect(buildSessionCookieOptions({ isProduction: true, cookieDomain: ".pawhome.in" })).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      domain: ".pawhome.in",
    });
  });
});
