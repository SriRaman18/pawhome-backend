import request from "supertest";
import { describe, expect, it } from "vitest";
import { app } from "../app";

const ALLOWED_ORIGIN = "http://localhost:3000";

describe("App foundation", () => {
  it("returns 404 in the approved error format for unknown routes", async () => {
    const response = await request(app).get("/api/v1/does-not-exist");

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: { code: "NOT_FOUND", message: "Route GET /api/v1/does-not-exist not found" },
    });
  });

  it("sets security headers with Helmet", async () => {
    const response = await request(app).get("/api/v1/does-not-exist");

    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["content-security-policy"]).toBeDefined();
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("reports 503 from the health check when the database is not connected", async () => {
    const response = await request(app).get("/api/v1/health");

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe("SERVICE_UNAVAILABLE");
  });

  it("returns 400 VALIDATION_ERROR for malformed JSON", async () => {
    const response = await request(app)
      .post("/api/v1/anything")
      .set("Origin", ALLOWED_ORIGIN)
      .set("Content-Type", "application/json")
      .send("{ not json");

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("CORS", () => {
  it("allows credentialed requests from an allowed origin", async () => {
    const response = await request(app)
      .options("/api/v1/health")
      .set("Origin", ALLOWED_ORIGIN)
      .set("Access-Control-Request-Method", "PATCH");

    expect(response.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
    expect(response.headers["access-control-allow-credentials"]).toBe("true");
    expect(response.headers["access-control-allow-methods"]).toContain("PATCH");
  });

  it("does not grant CORS access to other origins", async () => {
    const response = await request(app)
      .options("/api/v1/health")
      .set("Origin", "https://evil.example")
      .set("Access-Control-Request-Method", "POST");

    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
