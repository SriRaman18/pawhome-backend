import type { CatRecord } from "../cats/cat.model";
import { getPublicDisplayName } from "../users/user.dto";
import type { UserAttributes } from "../users/user.model";
import type { ApplicationRecord } from "./application.model";

/**
 * Role-aware application responses.
 *
 * The same application looks different to its two parties:
 * - the owner sees the applicant's full name, answers and (while the application is
 *   pending or accepted) their phone number;
 * - the applicant sees their own answers and phone, and only the owner's public profile.
 * Nobody else may see the application at all (the service returns 404).
 *
 * The backend decides which buttons are available (allowedActions) and whose turn it is
 * (nextActor); the frontend only renders them.
 */

export type ViewerRole = "owner" | "applicant";
export type NextActor = "owner" | "applicant" | null;
/** What the next step is about, so the frontend can pick its wording. */
export type Stage = "review" | "handover" | "receipt" | null;

type UserForDto = Pick<UserAttributes, "fullName" | "photo" | "location" | "createdAt" | "bio"> & {
  _id: unknown;
};

export type ApplicationContext = {
  application: ApplicationRecord;
  cat: CatRecord;
  applicant: UserForDto;
  owner: UserForDto;
};

// ---------- Rules ----------

export function getViewerRole(application: ApplicationRecord, userId: string): ViewerRole | null {
  if (String(application.ownerId) === userId) {
    return "owner";
  }
  if (String(application.applicantId) === userId) {
    return "applicant";
  }
  return null;
}

/** Whose move it is. Terminal applications have no next actor. */
export function getNextActor(application: ApplicationRecord): NextActor {
  if (application.status === "pending") {
    return "owner"; // owner reviews
  }
  if (application.status === "accepted") {
    // Owner hands the cat over and confirms; then the applicant confirms receipt.
    return application.handover.ownerConfirmedAt ? "applicant" : "owner";
  }
  return null;
}

export function getStage(application: ApplicationRecord): Stage {
  if (application.status === "pending") {
    return "review";
  }
  if (application.status === "accepted") {
    return application.handover.ownerConfirmedAt ? "receipt" : "handover";
  }
  return null;
}

export function getAllowedActions(application: ApplicationRecord, cat: CatRecord, role: ViewerRole) {
  const isPending = application.status === "pending";
  const isAccepted = application.status === "accepted";
  const ownerConfirmed = !!application.handover.ownerConfirmedAt;
  const applicantConfirmed = !!application.handover.applicantConfirmedAt;
  const catIsAvailable = cat.status === "available" && !cat.deletedAt;
  const isTheAcceptedArrangement =
    cat.status === "reserved" && String(cat.acceptedApplicationId) === String(application._id);

  if (role === "owner") {
    return {
      accept: isPending && catIsAvailable,
      reject: isPending,
      withdraw: false,
      // Either party may cancel an accepted arrangement, but only before the owner confirms handover.
      cancel: isAccepted && !ownerConfirmed,
      confirmHandover: isAccepted && !ownerConfirmed && isTheAcceptedArrangement,
      confirmReceipt: false,
    };
  }

  return {
    accept: false,
    reject: false,
    withdraw: isPending,
    cancel: isAccepted && !ownerConfirmed,
    confirmHandover: false,
    confirmReceipt: isAccepted && ownerConfirmed && !applicantConfirmed,
  };
}

// ---------- Timeline and cancellation labels ----------

type TimelineEvent = {
  type:
    | "applied"
    | "accepted"
    | "rejected"
    | "withdrawn"
    | "cancelled"
    | "handover_confirmed"
    | "receipt_confirmed"
    | "completed";
  at: string;
};

/**
 * Events in order. A cancelled application shows "Applied → Withdrawn" when it was
 * cancelled while pending, and "Applied → Accepted → Cancelled" when cancelled after
 * acceptance. The origin comes from `cancelledFrom`, never from `decidedAt`.
 */
export function buildTimeline(application: ApplicationRecord): TimelineEvent[] {
  const events: TimelineEvent[] = [{ type: "applied", at: application.createdAt.toISOString() }];
  const { status, decidedAt, cancelledAt, cancelledFrom, handover, completedAt } = application;

  const wasAccepted =
    status === "accepted" || status === "completed" || (status === "cancelled" && cancelledFrom === "accepted");
  if (wasAccepted && decidedAt) {
    events.push({ type: "accepted", at: decidedAt.toISOString() });
  }
  if (status === "rejected" && decidedAt) {
    events.push({ type: "rejected", at: decidedAt.toISOString() });
  }
  if (handover.ownerConfirmedAt) {
    events.push({ type: "handover_confirmed", at: handover.ownerConfirmedAt.toISOString() });
  }
  if (handover.applicantConfirmedAt) {
    events.push({ type: "receipt_confirmed", at: handover.applicantConfirmedAt.toISOString() });
  }
  if (status === "completed" && completedAt) {
    events.push({ type: "completed", at: completedAt.toISOString() });
  }
  if (status === "cancelled" && cancelledAt) {
    events.push({ type: cancelledFrom === "pending" ? "withdrawn" : "cancelled", at: cancelledAt.toISOString() });
  }
  return events;
}

function getCancellation(context: ApplicationContext, role: ViewerRole) {
  const { application, applicant, owner } = context;
  if (application.status !== "cancelled" || !application.cancelledBy || !application.cancelledFrom) {
    return null;
  }

  const byViewer = application.cancelledBy === role;
  let label: string;
  if (application.cancelledFrom === "pending") {
    label = role === "applicant" ? "Withdrawn by you" : "Withdrawn by applicant";
  } else if (byViewer) {
    label = "Cancelled by you";
  } else if (role === "owner") {
    label = `Cancelled by ${applicant.fullName}`;
  } else {
    label = `Cancelled by ${getPublicDisplayName(owner.fullName)}`;
  }

  return {
    by: application.cancelledBy,
    from: application.cancelledFrom,
    at: application.cancelledAt ? application.cancelledAt.toISOString() : null,
    label,
  };
}

// ---------- DTO ----------

function toCatSummary(cat: CatRecord) {
  return {
    id: String(cat._id),
    name: cat.name ?? null,
    breed: cat.breed,
    photo: cat.photos[0] ? { url: cat.photos[0].url } : null,
    location: { city: cat.location.city, state: cat.location.state },
    status: cat.status,
    isDeleted: !!cat.deletedAt,
  };
}

function toCounterpart(context: ApplicationContext, role: ViewerRole) {
  const { application, applicant, owner } = context;

  if (role === "owner") {
    const isActive = application.status === "pending" || application.status === "accepted";
    return {
      role: "applicant" as const,
      fullName: applicant.fullName,
      displayName: getPublicDisplayName(applicant.fullName),
      photo: applicant.photo ? { url: applicant.photo.url } : null,
      location: { city: applicant.location.city, state: applicant.location.state },
      memberSince: applicant.createdAt.toISOString(),
      // The owner calls the applicant; the number is hidden again once the application has ended.
      contactPhone: isActive ? application.contactPhone : null,
    };
  }

  // The applicant only sees the owner's public profile. The owner's phone is never shared.
  return {
    role: "owner" as const,
    displayName: getPublicDisplayName(owner.fullName),
    photo: owner.photo ? { url: owner.photo.url } : null,
    location: { city: owner.location.city, state: owner.location.state },
    memberSince: owner.createdAt.toISOString(),
  };
}

/**
 * `detailed` adds the answers and the timeline (application detail page);
 * lists and the dashboard use the shorter version.
 */
export function toApplicationDto(context: ApplicationContext, role: ViewerRole, options: { detailed: boolean }) {
  const { application, cat } = context;

  const base = {
    id: String(application._id),
    viewerRole: role,
    status: application.status,
    stage: getStage(application),
    nextActor: getNextActor(application),
    allowedActions: getAllowedActions(application, cat, role),
    cat: toCatSummary(cat),
    counterpart: toCounterpart(context, role),
    rejectionReason: application.rejectionReason ?? null,
    cancellation: getCancellation(context, role),
    handover: {
      ownerConfirmedAt: application.handover.ownerConfirmedAt?.toISOString() ?? null,
      applicantConfirmedAt: application.handover.applicantConfirmedAt?.toISOString() ?? null,
    },
    createdAt: application.createdAt.toISOString(),
    decidedAt: application.decidedAt?.toISOString() ?? null,
    completedAt: application.completedAt?.toISOString() ?? null,
    updatedAt: application.updatedAt.toISOString(),
  };

  if (!options.detailed) {
    return base;
  }

  return {
    ...base,
    answers: {
      motivation: application.answers.motivation,
      experience: application.answers.experience,
      homeEnvironment: application.answers.homeEnvironment,
      existingPets: application.answers.existingPets ?? null,
      longTermPlan: application.answers.longTermPlan,
      message: application.answers.message ?? null,
    },
    // The applicant always sees the number they shared, in their own record.
    ...(role === "applicant" ? { contactPhone: application.contactPhone } : {}),
    phoneConsentAt: application.phoneConsentAt.toISOString(),
    timeline: buildTimeline(application),
  };
}
