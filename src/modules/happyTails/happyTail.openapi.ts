import { z } from "zod";
import type { ZodOpenApiPathsObject } from "zod-openapi";
import {
  dateTimeField,
  errors,
  idField,
  jsonBody,
  loggedIn,
  ok,
  paginated,
  photoUrlSchema,
} from "../../docs/openapi.common";
import { happyTailCatParamsSchema, listHappyTailsQuerySchema, publishHappyTailSchema } from "./happyTail.validation";

export const ownerHappyTailSchema = z
  .strictObject({
    catId: idField,
    story: z.string(),
    isPublished: z.boolean(),
    publishedAt: dateTimeField.nullable(),
    updatedAt: dateTimeField,
  })
  .meta({ id: "OwnerHappyTail" });

export const publicHappyTailSchema = z
  .strictObject({
    id: idField,
    catName: z.string().nullable(),
    photos: z.array(photoUrlSchema),
    city: z.string(),
    adoptionMonth: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .nullable()
      .meta({ example: "2026-11", description: "Only the month; the exact date is not shown." }),
    story: z.string(),
  })
  .meta({ id: "PublicHappyTail" });

export const happyTailPaths: ZodOpenApiPathsObject = {
  "/cats/{id}/happy-tail": {
    put: {
      tags: ["Happy Tails"],
      summary: "Publish or edit the Happy Tail story of my adopted cat",
      description: "Owner only, adopted cats only. `consent` must be `true`: the story becomes public immediately.",
      security: loggedIn,
      requestParams: { path: happyTailCatParamsSchema },
      requestBody: jsonBody(publishHappyTailSchema),
      responses: { ...ok("The published story", ownerHappyTailSchema), ...errors(400, 401, 403, 404, 409, 429) },
    },
    delete: {
      tags: ["Happy Tails"],
      summary: "Unpublish the story",
      description: "The story is kept (so it can be published again) but no longer shown publicly.",
      security: loggedIn,
      requestParams: { path: happyTailCatParamsSchema },
      responses: { ...ok("The unpublished story", ownerHappyTailSchema), ...errors(400, 401, 403, 404, 409, 429) },
    },
  },
  "/happy-tails": {
    get: {
      tags: ["Happy Tails"],
      summary: "Published Happy Tails (public)",
      description: "Newest first. No owner or adopter details are included.",
      requestParams: { query: listHappyTailsQuerySchema },
      responses: { ...ok("A page of stories", paginated(publicHappyTailSchema)), ...errors(400) },
    },
  },
};
