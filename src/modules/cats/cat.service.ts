import type { PipelineStage, QueryFilter, Types } from "mongoose";
import { ApiError } from "../../utils/ApiError";
import { runInTransaction } from "../../utils/transaction";
import { Application } from "../applications/application.model";
import { Favourite } from "../favourites/favourite.model";
import { deleteImage, verifyUploadedImage, type StoredImage } from "../uploads/upload.service";
import { toPublicUserDto } from "../users/user.dto";
import { User } from "../users/user.model";
import { getSuspendedUserIds } from "../users/user.service";
import {
  isListingEditable,
  toCatCardDto,
  toCatDetailDto,
  toOwnerCatDto,
} from "./cat.dto";
import { Cat, type CatRecord } from "./cat.model";
import type { CreateCatInput, ListCatsQuery, PaginationQuery, UpdateCatInput } from "./cat.validation";

/**
 * Cat listing rules. Services return DTOs (response-ready objects) because
 * several responses combine data from more than one collection.
 */

// Matches listings the owner may still edit or remove (see isListingEditable).
const EDITABLE_FILTER: QueryFilter<CatRecord> = {
  deletedAt: null,
  $or: [{ status: "available" }, { status: "reserved", acceptedApplicationId: null }],
};

const MAX_SIMILAR_CATS = 4;

// ---------- Helpers ----------

/** Escapes characters that have a special meaning in regular expressions. */
function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function paginationInfo(page: number, limit: number, total: number) {
  return { page, limit, total, totalPages: Math.ceil(total / limit) };
}

/**
 * Turns the client's photo list into stored images, keeping the client's order.
 * Photos already on this listing are reused; new ones are verified with Cloudinary.
 */
async function resolvePhotos(
  photos: { publicId: string }[],
  existingPhotos: StoredImage[],
  userId: string,
): Promise<StoredImage[]> {
  return Promise.all(
    photos.map((photo, index) => {
      const existing = existingPhotos.find((stored) => stored.publicId === photo.publicId);
      if (existing) {
        return { url: existing.url, publicId: existing.publicId };
      }
      return verifyUploadedImage(photo.publicId, "cat", userId, `body.photos.${index}`);
    }),
  );
}

/** Finds a non-deleted cat and confirms the user owns it. */
async function findOwnedCat(userId: string, catId: string): Promise<CatRecord> {
  const cat = await Cat.findOne({ _id: catId, deletedAt: null }).lean<CatRecord>();
  if (!cat) {
    throw ApiError.notFound("Cat not found");
  }
  if (String(cat.ownerId) !== userId) {
    throw ApiError.forbidden("Only the owner can change this listing");
  }
  return cat;
}

function readOnlyListingError(cat: CatRecord): ApiError {
  const reason =
    cat.status === "adopted"
      ? "Adopted listings can no longer be changed"
      : "This cat has an accepted adoption arrangement, so the listing can't be changed";
  return ApiError.stateChanged(reason, toOwnerCatDto(cat));
}

// ---------- Create / update / delete ----------

export async function createCat(userId: string, input: CreateCatInput) {
  const photos = await resolvePhotos(input.photos, [], userId);

  const cat = await Cat.create({
    ownerId: userId,
    name: input.name,
    age: input.age,
    ageCategory: input.ageCategory,
    breed: input.breed,
    gender: input.gender,
    description: input.description,
    photos,
    location: { city: input.location.city, state: input.location.state, country: "IN" },
    personality: input.personality,
    health: input.health,
    specialCare: input.specialCare,
    rehomingReason: input.rehomingReason,
    urgency: input.urgency,
  });

  return toOwnerCatDto(cat.toObject() as CatRecord);
}

export async function updateCat(userId: string, catId: string, input: UpdateCatInput) {
  const existing = await findOwnedCat(userId, catId);
  if (!isListingEditable(existing)) {
    throw readOnlyListingError(existing);
  }

  const set: Record<string, unknown> = {};
  const unset: Record<string, ""> = {};

  // Fields that can be removed with null.
  for (const field of ["name", "age", "specialCare", "rehomingReason", "urgency"] as const) {
    const value = input[field];
    if (value === null) {
      unset[field] = "";
    } else if (value !== undefined) {
      set[field] = value;
    }
  }

  // Fields that can only be replaced.
  for (const field of ["ageCategory", "breed", "gender", "description", "personality", "health"] as const) {
    if (input[field] !== undefined) {
      set[field] = input[field];
    }
  }

  if (input.location) {
    set.location = { city: input.location.city, state: input.location.state, country: "IN" };
  }

  let removedPhotos: StoredImage[] = [];
  if (input.photos) {
    const newPhotos = await resolvePhotos(input.photos, existing.photos, userId);
    set.photos = newPhotos;
    removedPhotos = existing.photos.filter(
      (old) => !newPhotos.some((photo) => photo.publicId === old.publicId),
    );
  }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length > 0) update.$set = set;
  if (Object.keys(unset).length > 0) update.$unset = unset;

  // The filter repeats the "editable" rule, so if the cat was reserved by an accepted
  // application a moment ago, this update matches nothing instead of overwriting it.
  const updated = await Cat.findOneAndUpdate({ _id: catId, ownerId: userId, ...EDITABLE_FILTER }, update, {
    returnDocument: "after",
    runValidators: true,
  }).lean<CatRecord>();

  if (!updated) {
    const fresh = await findOwnedCat(userId, catId);
    throw readOnlyListingError(fresh);
  }

  // Only after the listing no longer uses them.
  await Promise.all(removedPhotos.map((photo) => deleteImage(photo.publicId)));

  return toOwnerCatDto(updated);
}

/**
 * Soft delete: sets deletedAt. The cat disappears from the site; photos and
 * application history are kept. Pending applications are rejected with reason
 * "listing_removed" in the same transaction.
 *
 * This is also "Option B: Remove" after an accepted arrangement was cancelled.
 */
export async function deleteCat(userId: string, catId: string): Promise<void> {
  const existing = await findOwnedCat(userId, catId);
  if (!isListingEditable(existing)) {
    throw readOnlyListingError(existing);
  }

  const removed = await runInTransaction(async (session) => {
    const now = new Date();
    const result = await Cat.updateOne(
      { _id: catId, ownerId: userId, ...EDITABLE_FILTER },
      { $set: { deletedAt: now } },
      { session },
    );
    if (result.matchedCount === 0) {
      return false;
    }

    await Application.updateMany(
      { catId, status: "pending" },
      { $set: { status: "rejected", rejectionReason: "listing_removed", isActive: false, decidedAt: now } },
      { session },
    );
    return true;
  });

  if (!removed) {
    const fresh = await findOwnedCat(userId, catId);
    throw readOnlyListingError(fresh);
  }
}

/**
 * "Option A: Reopen" after an accepted arrangement was cancelled: the cat becomes
 * available again. Previously rejected applications stay rejected. If the cat's
 * urgency has not expired yet, it becomes active again automatically.
 */
export async function reopenCat(userId: string, catId: string) {
  await findOwnedCat(userId, catId);

  const reopened = await Cat.findOneAndUpdate(
    { _id: catId, ownerId: userId, status: "reserved", acceptedApplicationId: null, deletedAt: null },
    { $set: { status: "available" } },
    { returnDocument: "after" },
  ).lean<CatRecord>();

  if (!reopened) {
    const fresh = await findOwnedCat(userId, catId);
    throw ApiError.stateChanged(
      "Only a reserved listing whose arrangement was cancelled can be reopened",
      toOwnerCatDto(fresh),
    );
  }
  return toOwnerCatDto(reopened);
}

// ---------- Reading ----------

export async function listCats(query: ListCatsQuery) {
  const now = new Date();
  const suspendedUserIds = await getSuspendedUserIds();

  const filter: Record<string, unknown> = {
    deletedAt: null,
    ownerId: { $nin: suspendedUserIds },
    // Adopted cats never appear in search; they appear through Happy Tails.
    status: query.includeReserved && !query.urgent ? { $in: ["available", "reserved"] } : "available",
  };

  if (query.urgent) {
    filter["urgency.expiresAt"] = { $gt: now };
  }
  if (query.state) {
    filter["location.state"] = query.state;
  }
  if (query.city) {
    filter["location.city"] = new RegExp(`^${escapeRegex(query.city)}$`, "i");
  }
  if (query.breed) {
    filter.breed = new RegExp(`^${escapeRegex(query.breed)}$`, "i");
  }
  if (query.gender) {
    filter.gender = query.gender;
  }
  if (query.ageCategory) {
    filter.ageCategory = query.ageCategory;
  }
  if (query.q) {
    // User text is escaped, so "." or "*" are searched literally, never run as a pattern.
    const pattern = new RegExp(escapeRegex(query.q), "i");
    filter.$or = [{ name: pattern }, { breed: pattern }, { "location.city": pattern }, { description: pattern }];
  }

  const sortStages: Record<ListCatsQuery["sort"], PipelineStage[]> = {
    newest: [{ $sort: { createdAt: -1, _id: -1 } }],
    oldest: [{ $sort: { createdAt: 1, _id: 1 } }],
    // Active urgent cats first (soonest deadline first), then everything else newest first.
    urgent: [
      {
        $addFields: {
          _urgentExpiry: {
            $cond: [
              { $and: [{ $eq: ["$status", "available"] }, { $gt: ["$urgency.expiresAt", now] }] },
              "$urgency.expiresAt",
              null,
            ],
          },
        },
      },
      { $addFields: { _isUrgent: { $cond: [{ $eq: ["$_urgentExpiry", null] }, 0, 1] } } },
      { $sort: { _isUrgent: -1, _urgentExpiry: 1, createdAt: -1, _id: -1 } },
    ],
  };

  const skip = (query.page - 1) * query.limit;
  const [result] = await Cat.aggregate<{ items: CatRecord[]; total: { count: number }[] }>([
    { $match: filter },
    ...sortStages[query.sort],
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: query.limit }],
        total: [{ $count: "count" }],
      },
    },
  ]);

  const total = result.total[0]?.count ?? 0;
  return {
    items: result.items.map(toCatCardDto),
    pagination: paginationInfo(query.page, query.limit, total),
  };
}

export async function getCatDetail(catId: string, viewerId: string | undefined) {
  const cat = await Cat.findOne({ _id: catId, deletedAt: null }).lean<CatRecord>();
  if (!cat) {
    throw ApiError.notFound("Cat not found");
  }

  const isOwner = viewerId !== undefined && String(cat.ownerId) === viewerId;

  // Adopted listings are visible only to the owner and the adopter.
  if (cat.status === "adopted" && !isOwner) {
    const isAdopter =
      viewerId !== undefined &&
      (await Application.exists({ _id: cat.acceptedApplicationId, applicantId: viewerId, status: "completed" }));
    if (!isAdopter) {
      throw ApiError.notFound("Cat not found");
    }
  }

  const owner = await User.findById(cat.ownerId).lean();
  if (!owner || owner.status === "suspended") {
    throw ApiError.notFound("Cat not found");
  }

  const isOtherUser = viewerId !== undefined && !isOwner;
  const [completedRehomings, activeApplication, saved] = await Promise.all([
    Cat.countDocuments({ ownerId: cat.ownerId, status: "adopted" }),
    isOtherUser
      ? Application.findOne({ catId: cat._id, applicantId: viewerId, isActive: true }).select("_id").lean()
      : null,
    isOtherUser ? Favourite.exists({ userId: viewerId, catId: cat._id }) : null,
  ]);

  return toCatDetailDto(cat, toPublicUserDto(owner, completedRehomings), {
    isOwner,
    activeApplicationId: activeApplication ? String(activeApplication._id) : null,
    isSaved: !!saved,
  });
}

/**
 * Up to four available cats like this one. Ranking, in order of importance:
 * same state, same age category, same breed (ignoring case), then newest.
 */
export async function getSimilarCats(catId: string) {
  const baseCat = await Cat.findOne({ _id: catId, deletedAt: null }).lean<CatRecord>();
  if (!baseCat) {
    throw ApiError.notFound("Cat not found");
  }

  const suspendedUserIds = await getSuspendedUserIds();
  const sameOrZero = (field: unknown, value: unknown) => ({ $cond: [{ $eq: [field, value] }, 1, 0] });

  const similar = await Cat.aggregate<CatRecord>([
    {
      $match: {
        _id: { $ne: baseCat._id },
        status: "available",
        deletedAt: null,
        ownerId: { $nin: suspendedUserIds },
      },
    },
    {
      $addFields: {
        _sameState: sameOrZero("$location.state", baseCat.location.state),
        _sameAge: sameOrZero("$ageCategory", baseCat.ageCategory),
        _sameBreed: sameOrZero({ $toLower: "$breed" }, baseCat.breed.toLowerCase()),
      },
    },
    { $sort: { _sameState: -1, _sameAge: -1, _sameBreed: -1, createdAt: -1, _id: -1 } },
    { $limit: MAX_SIMILAR_CATS },
  ]);

  return similar.map(toCatCardDto);
}

/** The logged-in user's own listings (every status except deleted), newest first. */
export async function listMyCats(userId: string, query: PaginationQuery) {
  const filter = { ownerId: userId, deletedAt: null };
  const [cats, total] = await Promise.all([
    Cat.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean<CatRecord[]>(),
    Cat.countDocuments(filter),
  ]);

  // Number of pending applications per listing, in one query.
  const pendingCounts = await Application.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { catId: { $in: cats.map((cat) => cat._id) }, status: "pending" } },
    { $group: { _id: "$catId", count: { $sum: 1 } } },
  ]);
  const pendingByCat = new Map(pendingCounts.map((entry) => [String(entry._id), entry.count]));

  return {
    items: cats.map((cat) => toOwnerCatDto(cat, { pendingApplications: pendingByCat.get(String(cat._id)) ?? 0 })),
    pagination: paginationInfo(query.page, query.limit, total),
  };
}
