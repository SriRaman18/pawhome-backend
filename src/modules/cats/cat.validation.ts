import { z } from "zod";
import { INDIAN_STATES, locationSchema, objectIdSchema } from "../../utils/commonSchemas";
import { uploadedImageSchema } from "../uploads/upload.validation";
import {
  AGE_CATEGORIES,
  GENDERS,
  MAX_CAT_PHOTOS,
  NEUTERED_STATUSES,
  PERSONALITIES,
  VACCINATION_STATUSES,
} from "./cat.model";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

// ---------- Field schemas ----------

/** Optional free text where an empty string means "not provided". */
function optionalText(max: number, label: string) {
  return z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .transform((value) => (value === "" ? undefined : value));
}

/** For updates: an empty string or null means "remove this value". */
function clearableText(max: number, label: string) {
  return z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .nullable()
    .transform((value) => (value === "" ? null : value));
}

const ageSchema = z
  .object({
    years: z.number().int().min(0, "Years must be 0–25").max(25, "Years must be 0–25").optional(),
    months: z.number().int().min(0, "Months must be 0–11").max(11, "Months must be 0–11").optional(),
  })
  .strict();

const photosSchema = z
  .array(uploadedImageSchema)
  .min(1, "Add at least one photo")
  .max(MAX_CAT_PHOTOS, `Add at most ${MAX_CAT_PHOTOS} photos`)
  .refine(
    (photos) => new Set(photos.map((photo) => photo.publicId)).size === photos.length,
    "The same photo was added twice",
  );

const personalitySchema = z
  .array(z.enum(PERSONALITIES))
  .refine((values) => new Set(values).size === values.length, "Personality traits must not repeat");

const healthSchema = z
  .object({
    vaccination: z.enum(VACCINATION_STATUSES),
    neutered: z.enum(NEUTERED_STATUSES),
    medicalNotes: optionalText(1000, "Medical notes").optional(),
  })
  .strict();

const urgencySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(10, "Urgency reason must be at least 10 characters")
      .max(300, "Urgency reason must be at most 300 characters"),
    expiresAt: z.iso
      .datetime({ offset: true, message: "expiresAt must be an ISO date-time" })
      .transform((value) => new Date(value)),
  })
  .strict()
  .refine((urgency) => urgency.expiresAt.getTime() > Date.now(), {
    message: "Urgency end date must be in the future",
    path: ["expiresAt"],
  })
  .refine((urgency) => urgency.expiresAt.getTime() <= Date.now() + THIRTY_DAYS_MS, {
    message: "Urgency can last at most 30 days",
    path: ["expiresAt"],
  });

const nameSchema = z.string().trim().max(40, "Name must be at most 40 characters");
const breedSchema = z
  .string()
  .trim()
  .min(2, "Breed must be at least 2 characters")
  .max(60, "Breed must be at most 60 characters");
const descriptionSchema = z
  .string()
  .trim()
  .min(50, "Description must be at least 50 characters")
  .max(2000, "Description must be at most 2000 characters");

// ---------- Request schemas ----------

// Note there is no ownerId, status, acceptedApplicationId, adoptedAt, happyTail or deletedAt:
// `.strict()` rejects them. Those are controlled only by the server.
export const createCatSchema = z
  .object({
    name: nameSchema.transform((value) => (value === "" ? undefined : value)).optional(),
    age: ageSchema.optional(),
    ageCategory: z.enum(AGE_CATEGORIES),
    breed: breedSchema,
    gender: z.enum(GENDERS),
    description: descriptionSchema,
    photos: photosSchema,
    location: locationSchema,
    personality: personalitySchema.default([]),
    health: healthSchema,
    specialCare: optionalText(1000, "Special care").optional(),
    rehomingReason: optionalText(1000, "Rehoming reason").optional(),
    urgency: urgencySchema.optional(),
  })
  .strict();

/**
 * Update: send only the fields that change. Each field sent replaces the old value.
 * name, age, specialCare, rehomingReason and urgency can be removed by sending null.
 */
export const updateCatSchema = z
  .object({
    name: clearableText(40, "Name").optional(),
    age: ageSchema.nullable().optional(),
    ageCategory: z.enum(AGE_CATEGORIES).optional(),
    breed: breedSchema.optional(),
    gender: z.enum(GENDERS).optional(),
    description: descriptionSchema.optional(),
    photos: photosSchema.optional(),
    location: locationSchema.optional(),
    personality: personalitySchema.optional(),
    health: healthSchema.optional(),
    specialCare: clearableText(1000, "Special care").optional(),
    rehomingReason: clearableText(1000, "Rehoming reason").optional(),
    urgency: urgencySchema.nullable().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, "Provide at least one field to update");

export const catIdParamsSchema = z.object({ id: objectIdSchema }).strict();

const booleanQuery = z.enum(["true", "false"]).transform((value) => value === "true");

export const paginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .strict();

export const listCatsQuerySchema = paginationQuerySchema
  .extend({
    q: z.string().trim().max(100).optional(),
    state: z.enum(INDIAN_STATES).optional(),
    city: z.string().trim().min(1).max(60).optional(),
    breed: z.string().trim().min(1).max(60).optional(),
    gender: z.enum(GENDERS).optional(),
    ageCategory: z.enum(AGE_CATEGORIES).optional(),
    urgent: booleanQuery.optional(),
    includeReserved: booleanQuery.optional(),
    sort: z.enum(["newest", "oldest", "urgent"]).default("newest"),
  })
  .strict();

export type CreateCatInput = z.infer<typeof createCatSchema>;
export type UpdateCatInput = z.infer<typeof updateCatSchema>;
export type CatIdParams = z.infer<typeof catIdParamsSchema>;
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;
export type ListCatsQuery = z.infer<typeof listCatsQuerySchema>;
