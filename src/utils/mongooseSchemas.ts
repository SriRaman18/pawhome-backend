import { Schema } from "mongoose";

/**
 * Small Mongoose sub-schemas shared by several models.
 * `_id: false` stops Mongoose from giving each sub-object its own id.
 */

/** An image stored on Cloudinary. */
export const imageSchema = new Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
  },
  { _id: false },
);

/** City/state level only. PawHome never stores street addresses. */
export const locationSchema = new Schema(
  {
    city: { type: String, required: true, trim: true },
    state: { type: String, required: true, trim: true },
    country: { type: String, required: true, default: "IN" },
  },
  { _id: false },
);
