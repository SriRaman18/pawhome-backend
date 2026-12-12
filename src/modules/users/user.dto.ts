import type { UserDocument } from "./user.model";

/**
 * DTO = "data transfer object": the exact shape we send to the client.
 * We never send a Mongoose document directly, because it would include every
 * field (phone, passwordHash, tokenVersion...). Each mapper picks fields on purpose.
 */

/**
 * Public display name: first name + last initial, e.g. "Ananya Kumar" → "Ananya K.".
 * A single-word name is shown as-is.
 */
export function getPublicDisplayName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  const firstName = parts[0];
  if (parts.length === 1) {
    return firstName;
  }
  const lastInitial = parts[parts.length - 1].charAt(0).toUpperCase();
  return `${firstName} ${lastInitial}.`;
}

export type CurrentUserDto = {
  id: string;
  fullName: string;
  displayName: string;
  phone: string;
  location: { city: string; state: string; country: string };
  bio: string | null;
  photo: { url: string; publicId: string } | null;
  memberSince: string;
};

export type PublicUserDto = {
  displayName: string;
  photo: { url: string } | null;
  location: { city: string; state: string };
  memberSince: string;
  completedRehomings: number;
  bio: string | null;
};

/**
 * What anyone may see about a cat owner. No full name, phone, status or tokenVersion.
 * `completedRehomings` is the number of the owner's cats that were adopted.
 */
export function toPublicUserDto(
  user: Pick<UserDocument, "fullName" | "photo" | "location" | "createdAt" | "bio">,
  completedRehomings: number,
): PublicUserDto {
  return {
    displayName: getPublicDisplayName(user.fullName),
    photo: user.photo ? { url: user.photo.url } : null,
    location: { city: user.location.city, state: user.location.state },
    memberSince: user.createdAt.toISOString(),
    completedRehomings,
    bio: user.bio ?? null,
  };
}

/** The logged-in user's own profile. */
export function toCurrentUserDto(user: UserDocument): CurrentUserDto {
  return {
    id: user.id,
    fullName: user.fullName,
    displayName: getPublicDisplayName(user.fullName),
    phone: user.phone,
    location: {
      city: user.location.city,
      state: user.location.state,
      country: user.location.country,
    },
    bio: user.bio ?? null,
    photo: user.photo ? { url: user.photo.url, publicId: user.photo.publicId } : null,
    memberSince: user.createdAt.toISOString(),
  };
}
