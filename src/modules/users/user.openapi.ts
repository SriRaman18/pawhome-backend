import { z } from "zod";
import type { ZodOpenApiPathsObject } from "zod-openapi";
import {
  dateTimeField,
  errors,
  idField,
  imageSchema,
  jsonBody,
  loggedIn,
  noContent,
  ok,
  photoUrlSchema,
  publicLocationSchema,
} from "../../docs/openapi.common";
import { INDIAN_STATES } from "../../utils/commonSchemas";
import { changePasswordSchema, updateProfileSchema } from "./user.validation";

/** The logged-in user's own profile (the only place a full phone number of a user is returned). */
export const currentUserSchema = z
  .strictObject({
    id: idField,
    fullName: z.string().meta({ example: "Ananya Kumar" }),
    displayName: z.string().meta({ example: "Ananya K.", description: "What other people see" }),
    phone: z.string().meta({ example: "+919876543210" }),
    location: z.strictObject({ city: z.string(), state: z.enum(INDIAN_STATES), country: z.string() }),
    bio: z.string().nullable(),
    photo: imageSchema.nullable(),
    memberSince: dateTimeField,
  })
  .meta({ id: "CurrentUser" });

/** What anyone may see about a cat owner. No full name, no phone. */
export const publicUserSchema = z
  .strictObject({
    displayName: z.string().meta({ example: "Ananya K." }),
    photo: photoUrlSchema.nullable(),
    location: publicLocationSchema,
    memberSince: dateTimeField,
    completedRehomings: z.int().min(0),
    bio: z.string().nullable(),
  })
  .meta({ id: "PublicUser" });

export const userPaths: ZodOpenApiPathsObject = {
  "/users/me": {
    get: {
      tags: ["Users"],
      summary: "My profile",
      security: loggedIn,
      responses: { ...ok("Your profile", currentUserSchema), ...errors(401) },
    },
    patch: {
      tags: ["Users"],
      summary: "Update my profile",
      description:
        "Send only the fields that change. `photo` is `{ publicId }` of an image uploaded with an `avatar` signature " +
        "(see Uploads). The old photo is deleted from Cloudinary. Phone and password can't be changed here.",
      security: loggedIn,
      requestBody: jsonBody(updateProfileSchema),
      responses: { ...ok("Updated profile", currentUserSchema), ...errors(400, 401, 403, 429) },
    },
  },
  "/users/me/photo": {
    delete: {
      tags: ["Users"],
      summary: "Remove my profile photo",
      security: loggedIn,
      responses: { ...ok("Profile without a photo", currentUserSchema), ...errors(401, 403, 429) },
    },
  },
  "/users/me/password": {
    patch: {
      tags: ["Users"],
      summary: "Change my password",
      description: "Logs out every other device. This browser stays logged in with a new session cookie.",
      security: loggedIn,
      requestBody: jsonBody(changePasswordSchema),
      responses: { ...noContent("Password changed"), ...errors(400, 401, 403, 429) },
    },
  },
};
