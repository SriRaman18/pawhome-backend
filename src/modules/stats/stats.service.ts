import { Cat } from "../cats/cat.model";
import { User } from "../users/user.model";
import { getSuspendedUserIds } from "../users/user.service";

/**
 * Homepage statistics, always counted from the real database. Never hardcoded.
 *
 * A value below 10 is returned as null: small numbers look unconvincing, and the
 * frontend hides the statistics strip unless all three values are present.
 */
const MINIMUM_TO_SHOW = 10;

function hideIfSmall(count: number): number | null {
  return count >= MINIMUM_TO_SHOW ? count : null;
}

export async function getPlatformStats() {
  const suspendedUserIds = await getSuspendedUserIds();

  const [catsAdopted, catsAvailable, activeMembers] = await Promise.all([
    // Completed adoptions (adopted cats can't be deleted, so all of them count).
    Cat.countDocuments({ status: "adopted" }),
    // Matches what visitors can actually find in search.
    Cat.countDocuments({ status: "available", deletedAt: null, ownerId: { $nin: suspendedUserIds } }),
    User.countDocuments({ status: "active" }),
  ]);

  return {
    catsAdopted: hideIfSmall(catsAdopted),
    catsAvailable: hideIfSmall(catsAvailable),
    activeMembers: hideIfSmall(activeMembers),
  };
}
