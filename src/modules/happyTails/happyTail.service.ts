import type { QueryFilter, Types } from "mongoose";
import { ApiError } from "../../utils/ApiError";
import { Cat, type CatRecord } from "../cats/cat.model";
import { getSuspendedUserIds } from "../users/user.service";

/**
 * Happy Tails: a short public story about an adopted cat in its new home.
 * The story lives on the adopted Cat document (cat.happyTail); there is no separate
 * collection. Only the owner of an adopted cat can publish, edit or unpublish it.
 *
 * These operations touch ONLY happyTail.story / isPublished / publishedAt / updatedAt.
 * The cat's status, adoptedAt, acceptedApplicationId, applications and handover data
 * are never changed here.
 */

type HappyTail = NonNullable<CatRecord["happyTail"]>;

function toOwnerHappyTailDto(catId: Types.ObjectId | string, happyTail: HappyTail) {
  return {
    catId: String(catId),
    story: happyTail.story,
    isPublished: happyTail.isPublished,
    publishedAt: happyTail.publishedAt ? happyTail.publishedAt.toISOString() : null,
    updatedAt: happyTail.updatedAt.toISOString(),
  };
}

/** The adopted cat, owned by this user. */
async function findOwnedAdoptedCat(userId: string, catId: string): Promise<CatRecord> {
  const cat = await Cat.findOne({ _id: catId, deletedAt: null }).lean<CatRecord>();
  if (!cat) {
    throw ApiError.notFound("Cat not found");
  }
  if (String(cat.ownerId) !== userId) {
    throw ApiError.forbidden("Only the cat's owner can manage its Happy Tail");
  }
  if (cat.status !== "adopted") {
    throw ApiError.stateChanged("A Happy Tail can only be shared after the adoption is completed");
  }
  return cat;
}

export async function publishHappyTail(userId: string, catId: string, story: string) {
  const cat = await findOwnedAdoptedCat(userId, catId);
  const now = new Date();

  // Keep the original publish date when editing a story that is already public.
  const publishedAt = cat.happyTail?.isPublished && cat.happyTail.publishedAt ? cat.happyTail.publishedAt : now;

  const updated = await Cat.findOneAndUpdate(
    { _id: catId, ownerId: userId, status: "adopted", deletedAt: null },
    {
      $set: {
        "happyTail.story": story,
        "happyTail.isPublished": true,
        "happyTail.publishedAt": publishedAt,
        "happyTail.updatedAt": now,
      },
    },
    // timestamps: false keeps the cat's own updatedAt unchanged: only the story changed.
    { returnDocument: "after", runValidators: true, timestamps: false },
  ).lean<CatRecord>();

  if (!updated?.happyTail) {
    throw ApiError.stateChanged("A Happy Tail can only be shared after the adoption is completed");
  }
  return toOwnerHappyTailDto(updated._id, updated.happyTail);
}

/** Hides the story from the public. The text is kept, so it can be published again. */
export async function unpublishHappyTail(userId: string, catId: string) {
  const cat = await findOwnedAdoptedCat(userId, catId);
  if (!cat.happyTail) {
    throw ApiError.notFound("This cat has no Happy Tail story");
  }

  const updated = await Cat.findOneAndUpdate(
    { _id: catId, ownerId: userId, status: "adopted", deletedAt: null, happyTail: { $exists: true } },
    { $set: { "happyTail.isPublished": false, "happyTail.updatedAt": new Date() } },
    { returnDocument: "after", timestamps: false },
  ).lean<CatRecord>();

  if (!updated?.happyTail) {
    throw ApiError.notFound("This cat has no Happy Tail story");
  }
  return toOwnerHappyTailDto(updated._id, updated.happyTail);
}

/**
 * Public list of published stories, newest first. Only cat photos, name, city,
 * adoption month and the story are returned: nothing about the owner or adopter.
 */
export async function listPublishedHappyTails(query: { page: number; limit: number }) {
  const filter: QueryFilter<CatRecord> = {
    status: "adopted",
    deletedAt: null,
    "happyTail.isPublished": true,
    ownerId: { $nin: await getSuspendedUserIds() },
  };

  const [cats, total] = await Promise.all([
    Cat.find(filter)
      .sort({ "happyTail.publishedAt": -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .select("name photos location.city adoptedAt happyTail")
      .lean<CatRecord[]>(),
    Cat.countDocuments(filter),
  ]);

  const items = cats.map((cat) => ({
    id: String(cat._id),
    catName: cat.name ?? null,
    photos: cat.photos.map((photo) => ({ url: photo.url })),
    city: cat.location.city,
    // "YYYY-MM": the month is enough; the exact adoption date is not shown.
    adoptionMonth: cat.adoptedAt ? cat.adoptedAt.toISOString().slice(0, 7) : null,
    story: cat.happyTail!.story,
  }));

  return {
    items,
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
  };
}
