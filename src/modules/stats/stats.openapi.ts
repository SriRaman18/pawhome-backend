import { z } from "zod";
import type { ZodOpenApiPathsObject } from "zod-openapi";
import { ok } from "../../docs/openapi.common";

const countOrNull = z.int().min(10).nullable().meta({ description: "Null while the number is below 10." });

export const statsPaths: ZodOpenApiPathsObject = {
  "/stats": {
    get: {
      tags: ["Homepage"],
      summary: "Homepage statistics (public)",
      responses: {
        ...ok(
          "Platform numbers",
          z
            .strictObject({ catsAdopted: countOrNull, catsAvailable: countOrNull, activeMembers: countOrNull })
            .meta({ id: "Stats" }),
        ),
      },
    },
  },
};
