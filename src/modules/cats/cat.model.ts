import { Schema, model, type InferSchemaType, type Types } from "mongoose";
import { imageSchema, locationSchema } from "../../utils/mongooseSchemas";

/**
 * A cat listed for adoption. Happy Tails stories also live on this document
 * (in `happyTail`) once the cat has been adopted; there is no separate collection.
 */

export const AGE_CATEGORIES = ["kitten", "adult", "senior", "unknown"] as const;
export const GENDERS = ["male", "female", "unknown"] as const;
export const PERSONALITIES = [
  "friendly",
  "playful",
  "calm",
  "independent",
  "shy",
  "good_with_children",
  "good_with_pets",
] as const;
export const VACCINATION_STATUSES = ["vaccinated", "partial", "not_vaccinated", "unknown"] as const;
export const NEUTERED_STATUSES = ["yes", "no", "unknown"] as const;
export const CAT_STATUSES = ["available", "reserved", "adopted"] as const;

export const MAX_CAT_PHOTOS = 5;

const ageSchema = new Schema(
  {
    years: { type: Number, min: 0, max: 25 },
    months: { type: Number, min: 0, max: 11 },
  },
  { _id: false },
);

const healthSchema = new Schema(
  {
    vaccination: { type: String, enum: VACCINATION_STATUSES, required: true },
    neutered: { type: String, enum: NEUTERED_STATUSES, required: true },
    medicalNotes: { type: String, trim: true, maxlength: 1000 },
  },
  { _id: false },
);

// Urgency is "active" only while expiresAt is in the future AND the cat is available.
// That is calculated when reading (see isUrgencyActive in cat.dto.ts), never stored as a flag,
// so it switches off by itself when it expires and on again if a cat is reopened in time.
const urgencySchema = new Schema(
  {
    reason: { type: String, required: true, trim: true, minlength: 10, maxlength: 300 },
    expiresAt: { type: Date, required: true },
  },
  { _id: false },
);

const happyTailSchema = new Schema(
  {
    story: { type: String, required: true, trim: true, minlength: 20, maxlength: 1000 },
    isPublished: { type: Boolean, required: true, default: false },
    publishedAt: { type: Date },
    updatedAt: { type: Date, required: true },
  },
  { _id: false },
);

const catSchema = new Schema(
  {
    // Always the logged-in user who created the listing; never taken from the request body.
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },

    name: { type: String, trim: true, maxlength: 40 },
    age: { type: ageSchema, required: false },
    ageCategory: { type: String, enum: AGE_CATEGORIES, required: true },
    breed: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },
    gender: { type: String, enum: GENDERS, required: true },
    description: { type: String, required: true, trim: true, minlength: 50, maxlength: 2000 },

    // Order matters: photos[0] is the primary photo.
    photos: {
      type: [imageSchema],
      required: true,
      validate: {
        validator: (photos: unknown[]) => photos.length >= 1 && photos.length <= MAX_CAT_PHOTOS,
        message: `A cat must have between 1 and ${MAX_CAT_PHOTOS} photos`,
      },
    },

    location: { type: locationSchema, required: true },
    personality: { type: [{ type: String, enum: PERSONALITIES }], default: [] },
    health: { type: healthSchema, required: true },
    specialCare: { type: String, trim: true, maxlength: 1000 },
    rehomingReason: { type: String, trim: true, maxlength: 1000 },
    urgency: { type: urgencySchema, required: false },

    status: { type: String, enum: CAT_STATUSES, required: true, default: "available" },

    // Set when an application is accepted. Cleared if that arrangement is cancelled.
    // Kept forever once the adoption is completed.
    acceptedApplicationId: { type: Schema.Types.ObjectId, ref: "Application", default: null },
    adoptedAt: { type: Date },

    happyTail: { type: happyTailSchema, required: false },

    // Soft delete: the listing disappears from the site but its history is kept.
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

// Public search: available (or reserved) non-deleted cats, newest first.
catSchema.index({ status: 1, deletedAt: 1, createdAt: -1 });
// Search filtered by state.
catSchema.index({ "location.state": 1, status: 1, createdAt: -1 });
// "My listings" and owner statistics (completed rehomings).
catSchema.index({ ownerId: 1, deletedAt: 1, createdAt: -1 });
// Urgent listings.
catSchema.index({ "urgency.expiresAt": 1 });

export type CatAttributes = InferSchemaType<typeof catSchema>;
/** A cat as returned by .lean() or an aggregation: plain data plus its _id. */
export type CatRecord = CatAttributes & { _id: Types.ObjectId };

export const Cat = model("Cat", catSchema);
