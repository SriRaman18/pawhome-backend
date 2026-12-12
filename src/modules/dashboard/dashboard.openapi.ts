import { z } from "zod";
import type { ZodOpenApiPathsObject } from "zod-openapi";
import { errors, loggedIn, ok } from "../../docs/openapi.common";
import { applicationSummarySchema } from "../applications/application.openapi";
import { ownerCatSchema } from "../cats/cat.openapi";

const applicationItemSchema = z.strictObject({
  type: z.literal("application"),
  application: applicationSummarySchema,
});

const listingDecisionItemSchema = z.strictObject({
  type: z.literal("listing_decision"),
  label: z.literal("Needs your decision"),
  cat: ownerCatSchema,
});

export const dashboardSchema = z
  .strictObject({
    yourTurn: z
      .array(z.discriminatedUnion("type", [listingDecisionItemSchema, applicationItemSchema]))
      .meta({ description: "Things waiting for you, oldest first." }),
    waiting: z.array(applicationItemSchema).meta({ description: "Things waiting for the other person." }),
  })
  .meta({ id: "Dashboard" });

export const dashboardPaths: ZodOpenApiPathsObject = {
  "/users/me/dashboard": {
    get: {
      tags: ["Dashboard"],
      summary: 'My dashboard: "Your turn" and "Waiting"',
      description:
        "Every active application you are part of (as owner or applicant), plus listings that need your decision.",
      security: loggedIn,
      responses: { ...ok("Your dashboard", dashboardSchema), ...errors(401) },
    },
  },
};
