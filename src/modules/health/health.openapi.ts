import { z } from "zod";
import type { ZodOpenApiPathsObject } from "zod-openapi";
import { errors, ok } from "../../docs/openapi.common";

export const healthPaths: ZodOpenApiPathsObject = {
  "/health": {
    get: {
      tags: ["Health"],
      summary: "Is the API running and connected to the database?",
      responses: {
        ...ok("Running and connected", z.strictObject({ status: z.literal("ok"), database: z.literal("connected") })),
        ...errors(503),
      },
    },
  },
};
