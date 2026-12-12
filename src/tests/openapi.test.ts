import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("../modules/uploads/upload.service", async (importOriginal) => {
  const { fakeUploadServiceModule } = await import("./helpers/cats.js");
  return fakeUploadServiceModule(importOriginal);
});

import { app } from "../app";
import { loadEnv } from "../config/env";
import { apiPaths, buildOpenApiDocument } from "../docs/openapi";
import { ownerCatSchema } from "../modules/cats/cat.openapi";
import { ALLOWED_ORIGIN, registerAgent } from "./helpers/auth";
import { catBody, daysFromNow } from "./helpers/cats";
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from "./helpers/testDatabase";

/**
 * Keeps the Swagger docs honest:
 * 1. every route in the app is documented, and every documented route exists;
 * 2. real responses match the documented response schemas exactly
 *    (the response schemas are strict, so an undocumented field fails the test).
 */

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

const FAKE_ID = "665f1c2a9b1e4a0012345678";
const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;
type Method = (typeof HTTP_METHODS)[number];
type Agent = Awaited<ReturnType<typeof registerAgent>>["agent"];

type DocumentedOperation = {
  responses: Record<string, { content?: { "application/json"?: { schema: z.ZodType } } }>;
};

function documentedOperations(): Array<{ method: Method; path: string }> {
  return Object.entries(apiPaths).flatMap(([path, item]) =>
    HTTP_METHODS.filter((method) => method in (item as object)).map((method) => ({ method, path })),
  );
}

/** Checks a real response against what the docs promise for that endpoint and status. */
function expectMatchesDocs(method: Method, path: string, response: request.Response): void {
  const operation = (apiPaths as Record<string, Record<string, DocumentedOperation>>)[path]?.[method];
  expect(operation, `${method.toUpperCase()} ${path} is documented`).toBeDefined();

  const documented = operation.responses[String(response.status)];
  if (!documented) {
    throw new Error(
      `${method.toUpperCase()} ${path} returned ${response.status}, which is not documented. Body: ${JSON.stringify(response.body)}`,
    );
  }

  const schema = documented.content?.["application/json"]?.schema;
  if (!schema) {
    expect(response.body).toEqual({});
    return;
  }

  const result = schema.safeParse(response.body);
  if (!result.success) {
    throw new Error(
      `${method.toUpperCase()} ${path} ${response.status} does not match the docs:\n${z.prettifyError(result.error)}`,
    );
  }
}

/** Calls an endpoint by its documented path and checks the response against the docs. */
async function call(
  agent: Agent | ReturnType<typeof request>,
  method: Method,
  docPath: string,
  options: { params?: Record<string, string>; query?: Record<string, string>; body?: object; expect?: number } = {},
) {
  const url = "/api/v1" + docPath.replace(/\{(\w+)\}/g, (_match, name: string) => options.params?.[name] ?? FAKE_ID);
  let pending = agent[method](url);
  if (options.query) {
    pending = pending.query(options.query);
  }
  if (method !== "get") {
    pending = pending.set("Origin", ALLOWED_ORIGIN);
  }
  const response = options.body ? await pending.send(options.body) : await pending;

  if (options.expect !== undefined && response.status !== options.expect) {
    throw new Error(
      `${method.toUpperCase()} ${docPath}: expected ${options.expect}, got ${response.status} ${JSON.stringify(response.body)}`,
    );
  }
  expectMatchesDocs(method, docPath, response);
  return response;
}

// ---------- Express route discovery ----------

type Layer = { route?: { methods: Record<string, boolean> }; handle?: { stack?: Layer[] } };

/** Counts every method + path registered with Express, including nested routers. */
function countRegisteredRoutes(stack: Layer[], skip: Set<unknown>): number {
  let count = 0;
  for (const layer of stack) {
    if (layer.route) {
      count += Object.keys(layer.route.methods).filter((method) => method !== "_all").length;
    } else if (layer.handle?.stack && !skip.has(layer.handle)) {
      count += countRegisteredRoutes(layer.handle.stack, skip);
    }
  }
  return count;
}

describe("OpenAPI document", () => {
  it("builds a valid OpenAPI 3.1 document with every operation", () => {
    const document = buildOpenApiDocument();

    expect(document.openapi).toBe("3.1.0");
    expect(document.components?.securitySchemes?.cookieAuth).toMatchObject({ in: "cookie", name: "ph_session" });
    expect(documentedOperations()).toHaveLength(35);
    expect(JSON.stringify(document)).not.toContain("passwordHash");
    expect(JSON.stringify(document)).not.toContain("tokenVersion");
  });

  it("documents every route the app serves (none forgotten)", () => {
    const appStack = (app as unknown as { router: { stack: Layer[] } }).router.stack;
    // The docs router (the one serving /openapi.json) is not part of the API itself.
    const isDocsRouter = (layer: Layer) =>
      layer.handle?.stack?.some((inner) => (inner.route as { path?: string } | undefined)?.path === "/openapi.json");
    const docsRouters = new Set(appStack.filter(isDocsRouter).map((layer) => layer.handle));
    expect(docsRouters.size).toBe(1);

    expect(countRegisteredRoutes(appStack, docsRouters)).toBe(documentedOperations().length);
  });

  it("every documented route exists in the app", async () => {
    for (const { method, path } of documentedOperations()) {
      const url = "/api/v1" + path.replace(/\{\w+\}/g, FAKE_ID);
      let pending = request(app)[method](url);
      if (method !== "get") {
        pending = pending.set("Origin", ALLOWED_ORIGIN).set("Content-Type", "application/json");
      }
      const response = method === "get" ? await pending : await pending.send("{}");
      expect(response.body?.error?.message ?? "", `${method.toUpperCase()} ${path}`).not.toMatch(/^Route /);
    }
  });

  it("keeps response schemas strict after .extend() (undocumented fields fail)", () => {
    const shape = Object.fromEntries(Object.keys(ownerCatSchema.shape).map((key) => [key, undefined]));
    const result = ownerCatSchema.safeParse({ ...shape, somethingNew: 1 });
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain("somethingNew");
  });
});

describe("Swagger UI", () => {
  it("serves the docs page and the OpenAPI JSON", async () => {
    const page = await request(app).get("/api/docs/");
    expect(page.status).toBe(200);
    expect(page.text).toContain("swagger-ui");
    // Plain-http local docs must not force https for their own scripts.
    expect(page.headers["content-security-policy"]).not.toContain("upgrade-insecure-requests");

    const json = await request(app).get("/api/docs/openapi.json");
    expect(json.status).toBe(200);
    expect(json.body.info.title).toBe("PawHome API");
    expect(Object.keys(json.body.paths)).toContain("/cats/{id}");
  });

  it("lets the local docs page send writes, and still rejects other origins", async () => {
    const fromDocs = await request(app).post("/api/v1/auth/logout").set("Origin", "http://localhost:5000");
    const fromElsewhere = await request(app).post("/api/v1/auth/logout").set("Origin", "http://localhost:4000");

    expect(fromDocs.status).toBe(204);
    expect(fromElsewhere.status).toBe(403);
  });

  it("is off in production unless ENABLE_API_DOCS=true, and production never trusts the docs origin", () => {
    const production = {
      NODE_ENV: "production",
      MONGODB_URI: "mongodb+srv://user:pass@cluster.example.net/pawhome",
      JWT_SECRET: "a-real-random-secret-that-is-long-enough-123",
      CORS_ORIGINS: "https://pawhome.in",
      COOKIE_DOMAIN: ".pawhome.in",
      CLOUDINARY_CLOUD_NAME: "cloud",
      CLOUDINARY_API_KEY: "key",
      CLOUDINARY_API_SECRET: "secret",
    };

    expect(loadEnv(production).apiDocsEnabled).toBe(false);
    const enabled = loadEnv({ ...production, ENABLE_API_DOCS: "true" });
    expect(enabled.apiDocsEnabled).toBe(true);
    expect(enabled.writeOrigins).toEqual(["https://pawhome.in"]);
    expect(loadEnv({ ...production, NODE_ENV: "development", ENABLE_API_DOCS: "false" }).apiDocsEnabled).toBe(false);
  });
});

const ANSWERS = {
  motivation: "I have wanted to adopt a cat for years and now have a stable home for one.",
  experience: "Grew up with two cats.",
  homeEnvironment: "A quiet two-bedroom flat with window nets and a sunny balcony for lounging.",
  longTermPlan: "Annual vet visits, good food, and a forever home for the rest of her life.",
  message: "Happy to visit any weekend.",
};
const APPLY = { answers: ANSWERS, phoneConsent: true };

describe("Real responses match the documented schemas", () => {
  it("users, auth and uploads", async () => {
    await call(request(app), "get", "/health", { expect: 200 });
    await call(request(app), "post", "/auth/register", { body: {}, expect: 400 });
    await call(request(app), "get", "/users/me", { expect: 401 });

    const { agent, user, body } = await registerAgent();
    await call(request(app), "post", "/auth/register", { body, expect: 409 });
    await call(request(app), "post", "/auth/login", {
      body: { phone: body.phone, password: "Wrong1234" },
      expect: 401,
    });
    await call(request(app), "post", "/auth/login", {
      body: { phone: body.phone, password: body.password },
      expect: 200,
    });

    await call(agent, "get", "/users/me", { expect: 200 });
    await call(agent, "patch", "/users/me", {
      body: { bio: "Cat person.", photo: { publicId: `pawhome/avatars/${user.id}/me` } },
      expect: 200,
    });
    await call(agent, "delete", "/users/me/photo", { expect: 200 });
    await call(agent, "post", "/uploads/signature", { body: { purpose: "cat" }, expect: 200 });
    await call(agent, "patch", "/users/me/password", {
      body: { currentPassword: body.password, newPassword: "Another123" },
      expect: 204,
    });
    await call(agent, "post", "/auth/logout", { expect: 204 });
  });

  it("the whole adoption lifecycle, favourites, dashboard, Happy Tails and stats", async () => {
    const owner = await registerAgent({ fullName: "Ravi Shankar" });
    const applicant = await registerAgent({ fullName: "Meera Iyer" });

    // Listings
    const created = await call(owner.agent, "post", "/cats", {
      body: catBody(owner.user.id, {
        urgency: { reason: "Moving abroad next week", expiresAt: daysFromNow(5).toISOString() },
      }),
      expect: 201,
    });
    const catId: string = created.body.data.id;
    const params = { id: catId };

    await call(request(app), "get", "/cats", { query: { sort: "urgent", includeReserved: "true" }, expect: 200 });
    await call(request(app), "get", "/cats/{id}", { params, expect: 200 });
    await call(owner.agent, "get", "/cats/{id}", { params, expect: 200 });
    await call(request(app), "get", "/cats/{id}", { expect: 404 });
    await call(owner.agent, "patch", "/cats/{id}", {
      params,
      body: { name: null, specialCare: "Needs a quiet home" },
      expect: 200,
    });
    await call(request(app), "get", "/cats/{id}/similar", { params, expect: 200 });
    await call(owner.agent, "get", "/users/me/cats", { expect: 200 });

    // Favourites
    await call(applicant.agent, "put", "/users/me/favourites/{catId}", { params: { catId }, expect: 200 });
    await call(applicant.agent, "get", "/users/me/favourites", { expect: 200 });

    // Apply → accept → handover → receipt
    const applied = await call(applicant.agent, "post", "/cats/{id}/applications", {
      params,
      body: APPLY,
      expect: 201,
    });
    const applicationId: string = applied.body.data.id;
    const app1 = { id: applicationId };
    await call(applicant.agent, "post", "/cats/{id}/applications", { params, body: APPLY, expect: 409 });
    await call(applicant.agent, "get", "/cats/{id}", { params, expect: 200 });
    await call(owner.agent, "get", "/cats/{id}/applications", { params, expect: 200 });
    await call(applicant.agent, "get", "/users/me/applications", { query: { group: "active" }, expect: 200 });
    await call(owner.agent, "get", "/applications/{id}", { params: app1, expect: 200 });
    await call(applicant.agent, "get", "/applications/{id}", { params: app1, expect: 200 });
    await call(owner.agent, "get", "/users/me/dashboard", { expect: 200 });

    await call(applicant.agent, "post", "/applications/{id}/accept", { params: app1, expect: 403 });
    await call(owner.agent, "post", "/applications/{id}/accept", { params: app1, expect: 200 });
    await call(owner.agent, "post", "/applications/{id}/reject", { params: app1, expect: 409 });
    await call(applicant.agent, "get", "/users/me/dashboard", { expect: 200 });
    await call(owner.agent, "post", "/applications/{id}/confirm-handover", { params: app1, expect: 200 });
    await call(applicant.agent, "post", "/applications/{id}/confirm-receipt", { params: app1, expect: 200 });

    // Happy Tail for the adopted cat
    await call(owner.agent, "put", "/cats/{id}/happy-tail", {
      params,
      body: { story: "Milo now rules a sunny flat in Erode and naps all day.", consent: true },
      expect: 200,
    });
    await call(request(app), "get", "/happy-tails", { expect: 200 });
    await call(owner.agent, "delete", "/cats/{id}/happy-tail", { params, expect: 200 });
    await call(owner.agent, "get", "/users/me/cats", { expect: 200 });
    await call(applicant.agent, "get", "/users/me/applications", { query: { group: "past" }, expect: 200 });
    await call(request(app), "get", "/stats", { expect: 200 });

    // Second cat: accepted arrangement cancelled → owner must decide → reopen
    const second = await call(owner.agent, "post", "/cats", { body: catBody(owner.user.id), expect: 201 });
    const cat2 = { id: second.body.data.id as string };
    const applied2 = await call(applicant.agent, "post", "/cats/{id}/applications", {
      params: cat2,
      body: APPLY,
      expect: 201,
    });
    const app2 = { id: applied2.body.data.id as string };
    await call(owner.agent, "post", "/applications/{id}/accept", { params: app2, expect: 200 });
    await call(applicant.agent, "post", "/applications/{id}/cancel", { params: app2, expect: 200 });
    await call(owner.agent, "get", "/users/me/dashboard", { expect: 200 });
    await call(owner.agent, "get", "/applications/{id}", { params: app2, expect: 200 });
    await call(owner.agent, "post", "/cats/{id}/reopen", { params: cat2, expect: 200 });

    // Withdraw, then apply again and get rejected; then the listing is removed
    const applied3 = await call(applicant.agent, "post", "/cats/{id}/applications", {
      params: cat2,
      body: APPLY,
      expect: 201,
    });
    await call(applicant.agent, "post", "/applications/{id}/withdraw", {
      params: { id: applied3.body.data.id },
      expect: 200,
    });
    const applied4 = await call(applicant.agent, "post", "/cats/{id}/applications", {
      params: cat2,
      body: APPLY,
      expect: 201,
    });
    await call(owner.agent, "post", "/applications/{id}/reject", {
      params: { id: applied4.body.data.id },
      expect: 200,
    });
    await call(applicant.agent, "put", "/users/me/favourites/{catId}", { params: { catId: cat2.id }, expect: 200 });
    await call(owner.agent, "delete", "/cats/{id}", { params: cat2, expect: 204 });
    await call(applicant.agent, "get", "/users/me/favourites", { expect: 200 });
    await call(applicant.agent, "delete", "/users/me/favourites/{catId}", { params: { catId: cat2.id }, expect: 204 });
  });

  it("CSRF rejections use the documented error shape", async () => {
    const response = await request(app).post("/api/v1/auth/logout").set("Origin", "https://evil.example");
    expect(response.status).toBe(403);
    expectMatchesDocs("post", "/auth/logout", response);
  });
});
