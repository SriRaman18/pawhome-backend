import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { errorHandler } from "../middleware/errorHandler";
import { validateRequest } from "../middleware/validateRequest";

// A tiny app used only to exercise the validation middleware.
const testApp = express();
testApp.use(express.json());
testApp.post(
  "/items/:id",
  validateRequest({
    params: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/, "Invalid id") }),
    query: z.object({ page: z.coerce.number().int().min(1).default(1) }),
    body: z.object({ name: z.string().min(2) }).strict(),
  }),
  (req, res) => {
    res.json({ data: req.validated });
  },
);
testApp.use(errorHandler);

const VALID_ID = "64b7f0c2a1b2c3d4e5f60718";

describe("validateRequest", () => {
  it("passes validated and coerced values to the handler", async () => {
    const response = await request(testApp).post(`/items/${VALID_ID}?page=2`).send({ name: "Milo" });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      params: { id: VALID_ID },
      query: { page: 2 },
      body: { name: "Milo" },
    });
  });

  it("returns 400 VALIDATION_ERROR listing every failing field", async () => {
    const response = await request(testApp).post("/items/not-an-id?page=0").send({ name: "M" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    const paths = response.body.error.fields.map((field: { path: string }) => field.path);
    expect(paths).toEqual(["params.id", "query.page", "body.name"]);
  });

  it("rejects unknown fields (mass assignment protection)", async () => {
    const response = await request(testApp)
      .post(`/items/${VALID_ID}`)
      .send({ name: "Milo", ownerId: "someone-else" });

    expect(response.status).toBe(400);
    expect(response.body.error.fields[0].path).toBe("body");
  });
});
