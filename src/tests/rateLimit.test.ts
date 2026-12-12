import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Lower the limits for this file only. vi.hoisted runs before the imports below,
// so the app reads these values when it is created.
vi.hoisted(() => {
  process.env.RATE_LIMIT_AUTH_PER_MINUTE = "5";
  process.env.RATE_LIMIT_WRITE_PER_MINUTE = "2";
});

import { app } from "../app";
import { ALLOWED_ORIGIN, registerAgent } from "./helpers/auth";
import { startTestDatabase, stopTestDatabase } from "./helpers/testDatabase";

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);

describe("Rate limiting", () => {
  it("limits auth requests per IP and limits writes per user", async () => {
    // 2 auth requests (registrations).
    const first = await registerAgent();
    const second = await registerAgent();

    // Write limit (2/min) is counted per user, not per IP.
    const patchBio = (agent: typeof first.agent) =>
      agent.patch("/api/v1/users/me").set("Origin", ALLOWED_ORIGIN).send({ bio: "hello" });

    expect((await patchBio(first.agent)).status).toBe(200);
    expect((await patchBio(first.agent)).status).toBe(200);
    const limited = await patchBio(first.agent);
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe("RATE_LIMIT_EXCEEDED");
    expect((await patchBio(second.agent)).status).toBe(200);

    // Auth limit (5/min per IP): 3 more requests are allowed, then 429.
    const login = () =>
      request(app)
        .post("/api/v1/auth/login")
        .set("Origin", ALLOWED_ORIGIN)
        .send({ phone: first.body.phone, password: "Example123" });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect((await login()).status).toBe(200);
    }
    const blocked = await login();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMIT_EXCEEDED");
  });
});
