import { Schema, model, type InferSchemaType, type Types } from "mongoose";

/**
 * An adoption application from one user (applicant) for another user's cat.
 * Applications are never deleted: their history is part of the adoption record.
 *
 * Lifecycle (only through the dedicated endpoints, never a generic status update):
 *   pending ──accept──▶ accepted ──owner confirms handover──▶ (accepted) ──applicant confirms receipt──▶ completed
 *      │                   │
 *      ├─reject──▶ rejected └─cancel (before handover confirmation)──▶ cancelled
 *      └─withdraw──▶ cancelled
 */

export const APPLICATION_STATUSES = ["pending", "accepted", "rejected", "cancelled", "completed"] as const;
export const ACTIVE_APPLICATION_STATUSES = ["pending", "accepted"] as const;
export const REJECTION_REASONS = ["owner_decision", "another_accepted", "listing_removed"] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

const answersSchema = new Schema(
  {
    motivation: { type: String, required: true, trim: true, minlength: 50, maxlength: 1000 },
    experience: { type: String, required: true, trim: true, minlength: 20, maxlength: 1000 },
    homeEnvironment: { type: String, required: true, trim: true, minlength: 50, maxlength: 1000 },
    existingPets: { type: String, trim: true, maxlength: 500 },
    longTermPlan: { type: String, required: true, trim: true, minlength: 50, maxlength: 1000 },
    message: { type: String, trim: true, maxlength: 1000 },
  },
  { _id: false },
);

const handoverSchema = new Schema(
  {
    ownerConfirmedAt: { type: Date },
    applicantConfirmedAt: { type: Date },
  },
  { _id: false },
);

const applicationSchema = new Schema(
  {
    catId: { type: Schema.Types.ObjectId, ref: "Cat", required: true },
    applicantId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Copied from the cat when applying; never taken from the request.
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },

    answers: { type: answersSchema, required: true },

    // Snapshot of the applicant's phone at the time of applying, shared only with consent.
    contactPhone: { type: String, required: true },
    phoneConsentAt: { type: Date, required: true },

    status: { type: String, enum: APPLICATION_STATUSES, required: true, default: "pending" },

    // true for pending/accepted, false for rejected/cancelled/completed.
    // Kept as a field so the partial unique index below can use it.
    isActive: { type: Boolean, required: true, default: true },

    rejectionReason: { type: String, enum: REJECTION_REASONS },
    cancelledBy: { type: String, enum: ["applicant", "owner"] },
    cancelledFrom: { type: String, enum: ["pending", "accepted"] },
    cancelledAt: { type: Date },
    decidedAt: { type: Date },

    handover: { type: handoverSchema, required: true, default: () => ({}) },

    completedAt: { type: Date },
  },
  { timestamps: true },
);

// At most one active (pending/accepted) application per applicant per cat.
// Rejected/cancelled applicants can apply again, because their old application is inactive.
applicationSchema.index(
  { catId: 1, applicantId: 1 },
  { unique: true, partialFilterExpression: { isActive: true } },
);
// Owner's list of applications for a cat, and rejecting competing pending applications.
applicationSchema.index({ catId: 1, status: 1, createdAt: -1 });
// "My applications" and the dashboard.
applicationSchema.index({ applicantId: 1, isActive: 1, updatedAt: -1 });
applicationSchema.index({ ownerId: 1, isActive: 1, updatedAt: -1 });

export type ApplicationAttributes = InferSchemaType<typeof applicationSchema>;
export type ApplicationRecord = ApplicationAttributes & { _id: Types.ObjectId };

export const Application = model("Application", applicationSchema);
