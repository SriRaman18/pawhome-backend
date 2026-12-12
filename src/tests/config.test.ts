import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { loadEnv } from "../config/env";
import { errorHandler } from "../middleware/errorHandler";

const PRODUCTION = {
  NODE_ENV: "production",
  MONGODB_URI: "mongodb+srv://user:pass@cluster.example.net/pawhome",
  JWT_SECRET: "a-real-random-secret-that-is-long-enough-123",
  CORS_ORIGINS: "https://pawhome.in,https://www.pawhome.in",
  COOKIE_DOMAIN: ".pawhome.in",
  TRUST_PROXY: "1",
  CLOUDINARY_CLOUD_NAME: "cloud",
  CLOUDINARY_API_KEY: "key",
  CLOUDINARY_API_SECRET: "secret",
};

describe("Environment validation", () => {
  it("accepts a correct production configuration", () => {
    const env = loadEnv(PRODUCTION);
    expect(env.isProduction).toBe(true);
    expect(env.corsOrigins).toEqual(["https://pawhome.in", "https://www.pawhome.in"]);
    expect(env.TRUST_PROXY).toBe(1);
  });

  it.each([
    ["missing COOKIE_DOMAIN", { COOKIE_DOMAIN: "" }, /COOKIE_DOMAIN is required/],
    ["missing CORS_ORIGINS", { CORS_ORIGINS: undefined }, /CORS_ORIGINS is required/],
    ["http origins", { CORS_ORIGINS: "http://pawhome.in" }, /must use https/],
    ["placeholder JWT secret", { JWT_SECRET: "replace_with_at_least_32_random_bytes" }, /placeholder/],
    ["short JWT secret", { JWT_SECRET: "too-short" }, /at least 32 characters/],
    ["missing Cloudinary secret", { CLOUDINARY_API_SECRET: undefined }, /CLOUDINARY_API_SECRET/],
  ])("refuses to start in production with %s", (_name, overrides, message) => {
    expect(() => loadEnv({ ...PRODUCTION, ...overrides })).toThrow(message);
  });

  it("uses localhost:3000 and no cookie domain by default in development", () => {
    const env = loadEnv({ ...PRODUCTION, NODE_ENV: "development", CORS_ORIGINS: undefined, COOKIE_DOMAIN: undefined });
    expect(env.corsOrigins).toEqual(["http://localhost:3000"]);
    expect(env.COOKIE_DOMAIN).toBeUndefined();
  });
});

describe("Error handler", () => {
  function appThrowing(error: unknown) {
    const testApp = express();
    testApp.get("/", () => {
      throw error;
    });
    testApp.use(errorHandler);
    return testApp;
  }

  it("turns a Mongoose validation error into 400 VALIDATION_ERROR, not 500", async () => {
    const TestModel = mongoose.model(
      "ErrorHandlerTest",
      new mongoose.Schema({ name: { type: String, required: true } }),
    );
    const validationError = new TestModel({}).validateSync();

    const response = await request(appThrowing(validationError)).get("/");

    expect(response.status).toBe(400);
    expect(response.body.error).toMatchObject({ code: "VALIDATION_ERROR", fields: [{ path: "body.name" }] });
  });

  it("hides details of unexpected errors", async () => {
    const response = await request(appThrowing(new Error("connection string mongodb://secret@host"))).get("/");

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: { code: "INTERNAL_SERVER_ERROR", message: "Something went wrong" } });
    expect(JSON.stringify(response.body)).not.toContain("secret");
  });

  it("maps duplicate-key errors to 409 DUPLICATE_RESOURCE", async () => {
    const response = await request(appThrowing({ code: 11000, keyValue: { phone: "+919876543210" } })).get("/");

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("DUPLICATE_RESOURCE");
    expect(JSON.stringify(response.body)).not.toContain("+919876543210");
  });
});
