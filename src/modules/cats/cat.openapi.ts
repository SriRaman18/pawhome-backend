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
  optionallyLoggedIn,
  paginated,
  publicLocationSchema,
} from "../../docs/openapi.common";
import { publicUserSchema } from "../users/user.openapi";
import {
  AGE_CATEGORIES,
  CAT_STATUSES,
  GENDERS,
  NEUTERED_STATUSES,
  PERSONALITIES,
  VACCINATION_STATUSES,
} from "./cat.model";
import {
  catIdParamsSchema,
  createCatSchema,
  listCatsQuerySchema,
  paginationQuerySchema,
  updateCatSchema,
} from "./cat.validation";

// ---------- Response schemas (mirror cat.dto.ts) ----------

const urgencySchema = z.strictObject({ reason: z.string(), expiresAt: dateTimeField });

/** Compact card for search results and lists. */
export const catCardSchema = z
  .strictObject({
    id: idField,
    name: z.string().nullable(),
    age: z.strictObject({ years: z.int().nullable(), months: z.int().nullable() }).nullable(),
    ageCategory: z.enum(AGE_CATEGORIES),
    breed: z.string(),
    gender: z.enum(GENDERS),
    photos: z.array(imageSchema),
    location: publicLocationSchema,
    personality: z.array(z.enum(PERSONALITIES)),
    status: z.enum(CAT_STATUSES),
    urgencyActive: z.boolean(),
    urgency: urgencySchema.nullable().meta({ description: "Only while urgency is active; otherwise null." }),
    isRecentlyListed: z.boolean().meta({ description: "Available and listed within the last 7 days." }),
    listedAt: dateTimeField,
  })
  .meta({ id: "CatCard" });

const catFullFields = {
  description: z.string(),
  health: z.strictObject({
    vaccination: z.enum(VACCINATION_STATUSES),
    neutered: z.enum(NEUTERED_STATUSES),
    medicalNotes: z.string().nullable(),
  }),
  specialCare: z.string().nullable(),
  rehomingReason: z.string().nullable(),
};

export const ownerListingActionsSchema = z
  .strictObject({ edit: z.boolean(), delete: z.boolean(), reopen: z.boolean() })
  .meta({ id: "OwnerListingActions" });

/** The owner's own view of a listing. */
export const ownerCatSchema = catCardSchema
  .extend({
    ...catFullFields,
    pendingApplications: z.int().min(0).optional().meta({ description: "Only in GET /users/me/cats." }),
    urgencySettings: urgencySchema
      .nullable()
      .meta({ description: "The owner's urgency settings, shown even after they expire." }),
    adoptedAt: dateTimeField.nullable(),
    happyTail: z
      .strictObject({
        story: z.string(),
        isPublished: z.boolean(),
        publishedAt: dateTimeField.nullable(),
        updatedAt: dateTimeField,
      })
      .nullable(),
    canShareHappyTail: z.boolean(),
    needsDecision: z
      .boolean()
      .meta({ description: "Reserved but the arrangement was cancelled: choose reopen or delete." }),
    allowedActions: ownerListingActionsSchema,
  })
  .meta({ id: "OwnerCat" });

/** Public cat page. `needsDecision` and `allowedActions` appear only for the owner. */
export const catDetailSchema = catCardSchema
  .extend({
    ...catFullFields,
    owner: publicUserSchema,
    isOwner: z.boolean(),
    activeApplicationId: idField
      .nullable()
      .meta({ description: "Your own pending or accepted application for this cat, if any." }),
    isSaved: z.boolean(),
    needsDecision: z.boolean().optional(),
    allowedActions: ownerListingActionsSchema.optional(),
  })
  .meta({ id: "CatDetail" });

// ---------- Paths ----------

const catNotes =
  "`photos` are `{ publicId }` of images uploaded with a `cat` signature (1–5). " +
  "`urgency.expiresAt` must be in the future and at most 30 days ahead.";

export const catPaths: ZodOpenApiPathsObject = {
  "/cats": {
    get: {
      tags: ["Cats"],
      summary: "Search available cats",
      description:
        "Public. Shows available cats; add `includeReserved=true` to include reserved ones. " +
        "`sort=urgent` puts active urgent cats first. Homepage: `sort=newest` for recently listed, `urgent=true` for urgent cats.",
      requestParams: { query: listCatsQuerySchema },
      responses: { ...ok("A page of cat cards", paginated(catCardSchema)), ...errors(400) },
    },
    post: {
      tags: ["Cats"],
      summary: "List a cat for adoption",
      description: catNotes,
      security: loggedIn,
      requestBody: jsonBody(createCatSchema),
      responses: { ...ok("The new listing", ownerCatSchema, 201), ...errors(400, 401, 403, 429) },
    },
  },
  "/cats/{id}": {
    get: {
      tags: ["Cats"],
      summary: "Cat details",
      description:
        "Public. Removed cats and cats of suspended owners return 404. Adopted cats are visible only to their owner and the adopter.",
      security: optionallyLoggedIn,
      requestParams: { path: catIdParamsSchema },
      responses: { ...ok("The cat", catDetailSchema), ...errors(400, 404) },
    },
    patch: {
      tags: ["Cats"],
      summary: "Edit my listing",
      description:
        `Send only the fields that change. Send \`null\` to clear name, age, specialCare, rehomingReason or urgency. ${catNotes} ` +
        "Only possible while the listing is editable (`allowedActions.edit`).",
      security: loggedIn,
      requestParams: { path: catIdParamsSchema },
      requestBody: jsonBody(updateCatSchema),
      responses: { ...ok("Updated listing", ownerCatSchema), ...errors(400, 401, 403, 404, 409, 429) },
    },
    delete: {
      tags: ["Cats"],
      summary: "Remove my listing",
      description: "Soft delete. Pending applications are rejected with reason `listing_removed`.",
      security: loggedIn,
      requestParams: { path: catIdParamsSchema },
      responses: { ...noContent("Removed"), ...errors(400, 401, 403, 404, 409, 429) },
    },
  },
  "/cats/{id}/reopen": {
    post: {
      tags: ["Cats"],
      summary: "Reopen a listing after its arrangement was cancelled",
      description: "Only when `needsDecision` is true. The cat becomes available again.",
      security: loggedIn,
      requestParams: { path: catIdParamsSchema },
      responses: { ...ok("Reopened listing", ownerCatSchema), ...errors(400, 401, 403, 404, 409, 429) },
    },
  },
  "/cats/{id}/similar": {
    get: {
      tags: ["Cats"],
      summary: "Similar available cats",
      description: "Up to 4 available cats, preferring the same state, age category and breed.",
      requestParams: { path: catIdParamsSchema },
      responses: { ...ok("Similar cats", z.array(catCardSchema)), ...errors(400, 404) },
    },
  },
  "/users/me/cats": {
    get: {
      tags: ["Cats"],
      summary: "My listings",
      description: "Every listing of yours that isn't removed, newest first, with pending application counts.",
      security: loggedIn,
      requestParams: { query: paginationQuerySchema },
      responses: { ...ok("A page of your listings", paginated(ownerCatSchema)), ...errors(400, 401) },
    },
  },
};
