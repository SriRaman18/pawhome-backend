import type { PublicUserDto } from "../users/user.dto";
import type { CatRecord } from "./cat.model";

/**
 * Response shapes for cats.
 * - Card: compact, for search results and lists.
 * - Detail: everything public about one cat, plus the owner's public profile.
 * - Owner view: the full listing plus what the owner can do with it.
 * None of them include owner phone, owner full name, or anything about applicants.
 */

// ---------- Rules shared by the service and the DTOs ----------

/** Urgency counts only while it has not expired AND the cat is still available. */
export function isUrgencyActive(cat: Pick<CatRecord, "status" | "urgency">, now = new Date()): boolean {
  return cat.status === "available" && !!cat.urgency && cat.urgency.expiresAt.getTime() > now.getTime();
}

/**
 * A listing can be edited or removed when it is available, or when it is reserved
 * but its accepted arrangement was cancelled (acceptedApplicationId is null).
 * Adopted cats and cats with an active accepted arrangement are read-only.
 */
export function isListingEditable(cat: Pick<CatRecord, "status" | "acceptedApplicationId" | "deletedAt">): boolean {
  if (cat.deletedAt) {
    return false;
  }
  return cat.status === "available" || (cat.status === "reserved" && cat.acceptedApplicationId === null);
}

const RECENT_LISTING_DAYS = 7;

/** "Recently listed": an available, non-deleted cat created within the last 7 days. */
export function isRecentlyListed(
  cat: Pick<CatRecord, "status" | "deletedAt" | "createdAt">,
  now = new Date(),
): boolean {
  const ageMs = now.getTime() - cat.createdAt.getTime();
  return cat.status === "available" && !cat.deletedAt && ageMs <= RECENT_LISTING_DAYS * 24 * 60 * 60 * 1000;
}

/** Reserved with no accepted application: the owner must choose "reopen" or "remove". */
export function needsOwnerDecision(cat: Pick<CatRecord, "status" | "acceptedApplicationId" | "deletedAt">): boolean {
  return !cat.deletedAt && cat.status === "reserved" && cat.acceptedApplicationId === null;
}

// ---------- DTOs ----------

function mapPhotos(cat: CatRecord) {
  return cat.photos.map((photo) => ({ url: photo.url, publicId: photo.publicId }));
}

function mapAge(cat: CatRecord) {
  if (!cat.age) {
    return null;
  }
  return { years: cat.age.years ?? null, months: cat.age.months ?? null };
}

function mapUrgency(cat: CatRecord, urgencyActive: boolean) {
  // Expired or inactive urgency is not shown publicly.
  if (!urgencyActive || !cat.urgency) {
    return null;
  }
  return { reason: cat.urgency.reason, expiresAt: cat.urgency.expiresAt.toISOString() };
}

export function toCatCardDto(cat: CatRecord) {
  const urgencyActive = isUrgencyActive(cat);
  return {
    id: String(cat._id),
    name: cat.name ?? null,
    age: mapAge(cat),
    ageCategory: cat.ageCategory,
    breed: cat.breed,
    gender: cat.gender,
    photos: mapPhotos(cat),
    location: { city: cat.location.city, state: cat.location.state },
    personality: [...cat.personality],
    status: cat.status,
    urgencyActive,
    urgency: mapUrgency(cat, urgencyActive),
    // Homepage "Recently listed": GET /cats?sort=newest, then show cards where this is true.
    isRecentlyListed: isRecentlyListed(cat),
    listedAt: cat.createdAt.toISOString(),
  };
}

function toCatFullDto(cat: CatRecord) {
  return {
    ...toCatCardDto(cat),
    description: cat.description,
    health: {
      vaccination: cat.health.vaccination,
      neutered: cat.health.neutered,
      medicalNotes: cat.health.medicalNotes ?? null,
    },
    specialCare: cat.specialCare ?? null,
    rehomingReason: cat.rehomingReason ?? null,
  };
}

export function getOwnerListingActions(cat: CatRecord) {
  const editable = isListingEditable(cat);
  return {
    edit: editable,
    delete: editable,
    reopen: needsOwnerDecision(cat),
  };
}

/**
 * The owner's own view: full listing, its raw urgency (even if expired), and allowed actions.
 * `pendingApplications` is filled in where it was counted (the "my listings" page).
 */
export function toOwnerCatDto(cat: CatRecord, extra: { pendingApplications?: number } = {}) {
  return {
    ...(extra.pendingApplications !== undefined ? { pendingApplications: extra.pendingApplications } : {}),
    ...toCatFullDto(cat),
    // The owner sees their urgency settings even after expiry, so they can edit them.
    urgencySettings: cat.urgency
      ? { reason: cat.urgency.reason, expiresAt: cat.urgency.expiresAt.toISOString() }
      : null,
    adoptedAt: cat.adoptedAt ? cat.adoptedAt.toISOString() : null,
    // The owner's Happy Tail story (adopted cats only), published or not.
    happyTail: cat.happyTail
      ? {
          story: cat.happyTail.story,
          isPublished: cat.happyTail.isPublished,
          publishedAt: cat.happyTail.publishedAt ? cat.happyTail.publishedAt.toISOString() : null,
          updatedAt: cat.happyTail.updatedAt.toISOString(),
        }
      : null,
    canShareHappyTail: cat.status === "adopted" && !cat.deletedAt,
    needsDecision: needsOwnerDecision(cat),
    allowedActions: getOwnerListingActions(cat),
  };
}

export function toCatDetailDto(
  cat: CatRecord,
  owner: PublicUserDto,
  viewer: { isOwner: boolean; activeApplicationId: string | null; isSaved: boolean },
) {
  return {
    ...toCatFullDto(cat),
    owner,
    isOwner: viewer.isOwner,
    // The logged-in viewer's own pending/accepted application for this cat, if any.
    activeApplicationId: viewer.activeApplicationId,
    // Whether the logged-in viewer has saved this cat (always false when logged out).
    isSaved: viewer.isSaved,
    // Only the owner learns about their listing's management state.
    ...(viewer.isOwner
      ? { needsDecision: needsOwnerDecision(cat), allowedActions: getOwnerListingActions(cat) }
      : {}),
  };
}
