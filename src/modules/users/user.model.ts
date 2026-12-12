import { Schema, model, type HydratedDocument, type InferSchemaType } from "mongoose";
import { imageSchema, locationSchema } from "../../utils/mongooseSchemas";

/**
 * A registered PawHome member. Every user can both list cats and apply to adopt.
 *
 * Privacy: phone and fullName are private. They are never sent in public
 * responses; the DTO mappers in user.dto.ts decide what each viewer sees.
 */

const userSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true, minlength: 2, maxlength: 60 },

    // E.164, e.g. +919876543210. Read-only after registration in the MVP.
    phone: { type: String, required: true, unique: true, match: /^\+91[6-9]\d{9}$/ },

    // `select: false` means queries leave this out unless they ask for it with
    // .select("+passwordHash"), so it cannot leak by accident.
    passwordHash: { type: String, required: true, select: false },

    // Stored inside every session token. Incrementing it logs out all existing sessions.
    tokenVersion: { type: Number, required: true, default: 0, min: 0 },

    location: { type: locationSchema, required: true },

    bio: { type: String, trim: true, maxlength: 280 },

    photo: { type: imageSchema, required: false },

    status: { type: String, enum: ["active", "suspended"], required: true, default: "active" },
  },
  { timestamps: true },
);

// Used to count active members for homepage statistics.
userSchema.index({ status: 1 });

export type UserAttributes = InferSchemaType<typeof userSchema>;
export type UserDocument = HydratedDocument<UserAttributes>;

export const User = model("User", userSchema);
