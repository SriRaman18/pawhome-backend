import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app";
import { User } from "../modules/users/user.model";
import { ALLOWED_ORIGIN, getSessionCookie, registerAgent } from "./helpers/auth";
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from "./helpers/testDatabase";

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

describe("GET /users/me", () => {
  it("returns the current user's own profile without secrets", async () => {
    const { agent, body } = await registerAgent();

    const response = await agent.get("/api/v1/users/me");

    expect(response.status).toBe(200);
    expect(Object.keys(response.body.data).sort()).toEqual(
      ["bio", "displayName", "fullName", "id", "location", "memberSince", "phone", "photo"].sort(),
    );
    expect(response.body.data.phone).toBe(body.phone);
  });
});

describe("PATCH /users/me", () => {
  it("updates fullName, location and bio", async () => {
    const { agent } = await registerAgent();

    const response = await agent
      .patch("/api/v1/users/me")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ fullName: "Ananya Ravi", location: { state: "Kerala", city: "Kochi" }, bio: "Cat lover." });

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      fullName: "Ananya Ravi",
      displayName: "Ananya R.",
      location: { state: "Kerala", city: "Kochi", country: "IN" },
      bio: "Cat lover.",
    });
  });

  it("clears the bio when given an empty string", async () => {
    const { agent } = await registerAgent();
    await agent.patch("/api/v1/users/me").set("Origin", ALLOWED_ORIGIN).send({ bio: "Hello there" });

    const response = await agent.patch("/api/v1/users/me").set("Origin", ALLOWED_ORIGIN).send({ bio: "" });

    expect(response.body.data.bio).toBeNull();
  });

  it.each([
    ["phone", { phone: "+919111111111" }],
    ["status", { status: "suspended" }],
    ["tokenVersion", { tokenVersion: 99 }],
    ["passwordHash", { passwordHash: "x" }],
    ["createdAt", { createdAt: "2020-01-01" }],
    ["country", { location: { state: "Kerala", city: "Kochi", country: "US" } }],
  ])("rejects the protected field %s", async (_name, body) => {
    const { agent, user } = await registerAgent();

    const response = await agent.patch("/api/v1/users/me").set("Origin", ALLOWED_ORIGIN).send(body);

    expect(response.status).toBe(400);
    const stored = await User.findById(user.id).lean();
    expect(stored?.phone).toBe(user.phone);
    expect(stored?.status).toBe("active");
    expect(stored?.tokenVersion).toBe(0);
  });

  it("rejects an empty update and an over-long bio", async () => {
    const { agent } = await registerAgent();

    const empty = await agent.patch("/api/v1/users/me").set("Origin", ALLOWED_ORIGIN).send({});
    const longBio = await agent
      .patch("/api/v1/users/me")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ bio: "x".repeat(281) });

    expect(empty.status).toBe(400);
    expect(longBio.status).toBe(400);
  });

  it("requires a session", async () => {
    const response = await request(app).patch("/api/v1/users/me").set("Origin", ALLOWED_ORIGIN).send({ bio: "hi" });
    expect(response.status).toBe(401);
  });
});

describe("DELETE /users/me/photo", () => {
  it("removes the profile photo", async () => {
    const { agent, user } = await registerAgent();
    await User.updateOne(
      { _id: user.id },
      { photo: { url: "https://res.cloudinary.com/demo/image/upload/a.jpg", publicId: "pawhome/avatars/a" } },
    );

    const response = await agent.delete("/api/v1/users/me/photo").set("Origin", ALLOWED_ORIGIN);

    expect(response.status).toBe(200);
    expect(response.body.data.photo).toBeNull();
    expect((await User.findById(user.id).lean())?.photo).toBeUndefined();
  });
});

describe("PATCH /users/me/password", () => {
  function changePassword(agent: ReturnType<typeof request.agent>, body: object) {
    return agent.patch("/api/v1/users/me/password").set("Origin", ALLOWED_ORIGIN).send(body);
  }

  it("changes the password, rotates the session and invalidates old sessions", async () => {
    const { agent, body } = await registerAgent();

    // A second device logged in with the old password.
    const otherDevice = request.agent(app);
    await otherDevice
      .post("/api/v1/auth/login")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ phone: body.phone, password: "Example123" });

    const response = await changePassword(agent, { currentPassword: "Example123", newPassword: "NewExample456" });

    expect(response.status).toBe(204);
    expect(getSessionCookie(response.headers["set-cookie"])).toBeDefined();

    // This device received the new cookie and stays logged in.
    expect((await agent.get("/api/v1/users/me")).status).toBe(200);
    // The other device's token is now outdated.
    expect((await otherDevice.get("/api/v1/users/me")).status).toBe(401);

    const oldLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ phone: body.phone, password: "Example123" });
    const newLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ phone: body.phone, password: "NewExample456" });
    expect(oldLogin.status).toBe(401);
    expect(newLogin.status).toBe(200);
  });

  it("rejects a wrong current password with 400 (the user stays logged in)", async () => {
    const { agent } = await registerAgent();

    const response = await changePassword(agent, { currentPassword: "Wrong1234", newPassword: "NewExample456" });

    expect(response.status).toBe(400);
    expect(response.body.error.fields[0].path).toBe("body.currentPassword");
    expect((await agent.get("/api/v1/users/me")).status).toBe(200);
  });

  it("rejects an unchanged or weak new password", async () => {
    const { agent } = await registerAgent();

    const unchanged = await changePassword(agent, { currentPassword: "Example123", newPassword: "Example123" });
    const weak = await changePassword(agent, { currentPassword: "Example123", newPassword: "short" });

    expect(unchanged.status).toBe(400);
    expect(weak.status).toBe(400);
  });
});
