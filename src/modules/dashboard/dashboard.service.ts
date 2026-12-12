import { toApplicationDto, getNextActor, getViewerRole } from "../applications/application.dto";
import { Application, type ApplicationRecord } from "../applications/application.model";
import { buildApplicationContexts } from "../applications/application.service";
import { toOwnerCatDto } from "../cats/cat.dto";
import { Cat, type CatRecord } from "../cats/cat.model";

/**
 * The dashboard replaces notifications in the MVP: it shows what needs the user's
 * attention ("Your turn") and what they are waiting for ("Waiting on others").
 *
 * - Every active application (pending/accepted) the user is part of, as owner or applicant,
 *   goes into "yourTurn" if the user is the next actor, otherwise into "waiting".
 * - Listings whose accepted arrangement was cancelled ("Needs your decision") are always
 *   the owner's turn.
 * Items that have waited longest come first.
 */
export async function getDashboard(userId: string) {
  const [applications, decisionCats] = await Promise.all([
    Application.find({ isActive: true, $or: [{ ownerId: userId }, { applicantId: userId }] })
      .sort({ updatedAt: 1, _id: 1 })
      .lean<ApplicationRecord[]>(),
    Cat.find({ ownerId: userId, status: "reserved", acceptedApplicationId: null, deletedAt: null })
      .sort({ updatedAt: 1, _id: 1 })
      .lean<CatRecord[]>(),
  ]);

  const yourTurn: unknown[] = decisionCats.map((cat) => ({
    type: "listing_decision" as const,
    label: "Needs your decision",
    cat: toOwnerCatDto(cat),
  }));
  const waiting: unknown[] = [];

  const contexts = await buildApplicationContexts(applications);
  for (const context of contexts) {
    const role = getViewerRole(context.application, userId)!;
    const item = {
      type: "application" as const,
      application: toApplicationDto(context, role, { detailed: false }),
    };

    if (getNextActor(context.application) === role) {
      yourTurn.push(item);
    } else {
      waiting.push(item);
    }
  }

  return { yourTurn, waiting };
}
