import { ApiError } from "../../utils/ApiError";
import { isUrgencyActive } from "../cats/cat.dto";
import { Cat, type CatRecord } from "../cats/cat.model";
import { User } from "../users/user.model";
import { Favourite, type FavouriteRecord } from "./favourite.model";

/**
 * Saved cats. Adding and removing are idempotent: repeating the same request
 * gives the same result, so a double click or a retried request is harmless.
 */

type Availability = "available" | "reserved" | "adopted" | "removed";

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

/** Can this cat be seen publicly right now? Used to decide whether it may be saved. */
async function isPubliclyVisible(cat: CatRecord): Promise<boolean> {
  if (cat.deletedAt || cat.status === "adopted") {
    return false;
  }
  const owner = await User.findById(cat.ownerId).select("status").lean();
  return !!owner && owner.status === "active";
}

export async function addFavourite(userId: string, catId: string) {
  const cat = await Cat.findById(catId).lean<CatRecord>();
  if (!cat || !(await isPubliclyVisible(cat))) {
    throw ApiError.notFound("Cat not found");
  }
  if (String(cat.ownerId) === userId) {
    throw ApiError.forbidden("You can't save your own cat");
  }

  try {
    // Insert only if not already saved; an existing favourite is left untouched.
    await Favourite.updateOne({ userId, catId }, { $setOnInsert: { userId, catId } }, { upsert: true });
  } catch (error) {
    // Two "save" requests at the same moment: the unique index stops the second insert,
    // and the cat is saved either way.
    if (!isDuplicateKeyError(error)) {
      throw error;
    }
  }

  return { catId, isSaved: true };
}

/** Always succeeds, even if the cat was never saved or no longer exists. */
export async function removeFavourite(userId: string, catId: string): Promise<void> {
  await Favourite.deleteOne({ userId, catId });
}

export async function isCatSaved(userId: string, catId: string): Promise<boolean> {
  return !!(await Favourite.exists({ userId, catId }));
}

/**
 * The user's saved cats, newest first. Cats that are no longer available stay in
 * the list (so the user can remove them) with their current `availability`.
 * "removed" covers deleted listings and listings hidden for any other reason;
 * the reason is not revealed.
 */
export async function listFavourites(userId: string, query: { page: number; limit: number }) {
  const filter = { userId };
  const [favourites, total] = await Promise.all([
    Favourite.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean<FavouriteRecord[]>(),
    Favourite.countDocuments(filter),
  ]);

  const cats = await Cat.find({ _id: { $in: favourites.map((favourite) => favourite.catId) } }).lean<CatRecord[]>();
  const owners = await User.find({ _id: { $in: cats.map((cat) => cat.ownerId) } })
    .select("status")
    .lean();
  const catById = new Map(cats.map((cat) => [String(cat._id), cat]));
  const activeOwnerIds = new Set(owners.filter((owner) => owner.status === "active").map((owner) => String(owner._id)));

  const items = favourites.map((favourite) => {
    const cat = catById.get(String(favourite.catId));
    const savedAt = favourite.createdAt.toISOString();

    if (!cat) {
      return { catId: String(favourite.catId), savedAt, availability: "removed" as Availability, cat: null };
    }

    let availability: Availability = cat.status;
    if (cat.deletedAt || !activeOwnerIds.has(String(cat.ownerId))) {
      availability = "removed";
    }

    return {
      catId: String(cat._id),
      savedAt,
      availability,
      // A small summary is kept even for unavailable cats, so the list still shows what was saved.
      cat: {
        name: cat.name ?? null,
        breed: cat.breed,
        photo: cat.photos[0] ? { url: cat.photos[0].url } : null,
        location: { city: cat.location.city, state: cat.location.state },
        urgencyActive: availability === "available" && isUrgencyActive(cat),
      },
    };
  });

  return {
    items,
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
  };
}
