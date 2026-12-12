import { z } from "zod";
import type { ZodOpenApiPathsObject } from "zod-openapi";
import {
  dateTimeField,
  errors,
  idField,
  loggedIn,
  noContent,
  ok,
  paginated,
  photoUrlSchema,
  publicLocationSchema,
} from "../../docs/openapi.common";
import { favouriteParamsSchema, listFavouritesQuerySchema } from "./favourite.validation";

export const favouriteItemSchema = z
  .strictObject({
    catId: idField,
    savedAt: dateTimeField,
    availability: z.enum(["available", "reserved", "adopted", "removed"]),
    cat: z
      .strictObject({
        name: z.string().nullable(),
        breed: z.string(),
        photo: photoUrlSchema.nullable(),
        location: publicLocationSchema,
        urgencyActive: z.boolean(),
      })
      .nullable()
      .meta({ description: "A small summary, kept even when the cat is no longer available." }),
  })
  .meta({ id: "FavouriteItem" });

export const favouritePaths: ZodOpenApiPathsObject = {
  "/users/me/favourites": {
    get: {
      tags: ["Favourites"],
      summary: "My saved cats",
      description: "Newest first. Unavailable cats stay in the list with their `availability`.",
      security: loggedIn,
      requestParams: { query: listFavouritesQuerySchema },
      responses: { ...ok("A page of saved cats", paginated(favouriteItemSchema)), ...errors(400, 401) },
    },
  },
  "/users/me/favourites/{catId}": {
    put: {
      tags: ["Favourites"],
      summary: "Save a cat",
      description: "Idempotent: saving twice changes nothing. You can't save your own cat.",
      security: loggedIn,
      requestParams: { path: favouriteParamsSchema },
      responses: {
        ...ok("Saved", z.strictObject({ catId: idField, isSaved: z.literal(true) })),
        ...errors(400, 401, 403, 404, 429),
      },
    },
    delete: {
      tags: ["Favourites"],
      summary: "Unsave a cat",
      description: "Idempotent: always 204, even if it wasn't saved.",
      security: loggedIn,
      requestParams: { path: favouriteParamsSchema },
      responses: { ...noContent("Not saved anymore"), ...errors(400, 401, 403, 429) },
    },
  },
};
