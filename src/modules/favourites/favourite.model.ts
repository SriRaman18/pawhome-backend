import { Schema, model, type InferSchemaType, type Types } from "mongoose";

/** A cat a user has saved. Saving is private: nobody else can see who saved what. */
const favouriteSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    catId: { type: Schema.Types.ObjectId, ref: "Cat", required: true },
  },
  // Only createdAt ("saved at"); a favourite is never updated.
  { timestamps: { createdAt: true, updatedAt: false } },
);

// A user can save each cat once. This also makes "add" safe to repeat.
favouriteSchema.index({ userId: 1, catId: 1 }, { unique: true });
// "My favourites", newest first.
favouriteSchema.index({ userId: 1, createdAt: -1 });

export type FavouriteRecord = InferSchemaType<typeof favouriteSchema> & { _id: Types.ObjectId };

export const Favourite = model("Favourite", favouriteSchema);
