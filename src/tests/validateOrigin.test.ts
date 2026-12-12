import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../app";

// These requests target a route that does not exist. If the CSRF check lets a
// request through, it reaches the 404 handler; if it blocks it, we get 403/415.
const PATH = "/api/v1/not-a-real-route";
const ALLOWED_ORIGIN = "http://localhost:3000";

describe("Origin/Referer CSRF protection", () => {
  it("lets GET requests through without Origin or Referer", async () => {
    const response = await request(app).get(PATH);
    expect(response.status).toBe(404);
  });

  it("accepts a write with an allowed Origin", async () => {
    const response = await request(app).post(PATH).set("Origin", ALLOWED_ORIGIN).send({ a: 1 });
    expect(response.status).toBe(404);
  });

  it("falls back to the Referer when Origin is missing", async () => {
    const response = await request(app)
      .patch(PATH)
      .set("Referer", `${ALLOWED_ORIGIN}/cats/123/edit`)
      .send({ a: 1 });
    expect(response.status).toBe(404);
  });

  it("rejects a write with neither Origin nor Referer", async () => {
    const response = await request(app).post(PATH).send({ a: 1 });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("CSRF_REJECTED");
  });

  it("rejects a write from an origin that is not allowed", async () => {
    const response = await request(app).delete(PATH).set("Origin", "https://evil.example");
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("CSRF_REJECTED");
  });

  it("rejects a Referer from an origin that is not allowed", async () => {
    const response = await request(app)
      .put(PATH)
      .set("Referer", "https://evil.example/page")
      .send({ a: 1 });
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("CSRF_REJECTED");
  });

  it("does not accept a lookalike origin (exact match only)", async () => {
    const response = await request(app).post(PATH).set("Origin", "http://localhost:3000.evil.example");
    expect(response.status).toBe(403);
  });

  it("rejects 'null' origins (sandboxed frames, file:// pages)", async () => {
    const response = await request(app).post(PATH).set("Origin", "null");
    expect(response.status).toBe(403);
  });

  it("rejects non-JSON bodies with 415", async () => {
    const response = await request(app)
      .post(PATH)
      .set("Origin", ALLOWED_ORIGIN)
      .set("Content-Type", "application/x-www-form-urlencoded")
      .send("a=1");
    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  it("rejects text/plain bodies with 415", async () => {
    const response = await request(app)
      .post(PATH)
      .set("Origin", ALLOWED_ORIGIN)
      .set("Content-Type", "text/plain")
      .send('{"a":1}');
    expect(response.status).toBe(415);
  });

  it("allows a bodyless write without Content-Type (e.g. logout)", async () => {
    const response = await request(app).post(PATH).set("Origin", ALLOWED_ORIGIN);
    expect(response.status).toBe(404);
  });
});
