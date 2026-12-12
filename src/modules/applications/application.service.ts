import type { Types } from "mongoose";
import { ApiError } from "../../utils/ApiError";
import { runInTransaction } from "../../utils/transaction";
import { Cat, type CatRecord } from "../cats/cat.model";
import { User } from "../users/user.model";
import { getViewerRole, toApplicationDto, type ApplicationContext, type ViewerRole } from "./application.dto";
import { Application, type ApplicationRecord } from "./application.model";
import type { ApplyInput, MyApplicationsQuery } from "./application.validation";

/**
 * The adoption lifecycle. Every transition:
 *  1. checks the user is the right party (owner or applicant),
 *  2. updates the application ONLY IF it is still in the expected state
 *     (the expected state is part of the update's filter), and
 *  3. changes the cat in the same transaction when both must change together.
 * If another request changed things first, the filter matches nothing and the user
 * gets 409 STATE_CHANGED with a fresh copy of the application.
 */

const USER_DTO_FIELDS = "fullName photo location createdAt bio";

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

// ---------- Loading ----------

/** Loads cats and users for a batch of applications (one query per collection). */
export async function buildApplicationContexts(applications: ApplicationRecord[]): Promise<ApplicationContext[]> {
  const catIds = [...new Set(applications.map((application) => String(application.catId)))];
  const userIds = [
    ...new Set(applications.flatMap((application) => [String(application.ownerId), String(application.applicantId)])),
  ];

  const [cats, users] = await Promise.all([
    Cat.find({ _id: { $in: catIds } }).lean<CatRecord[]>(),
    User.find({ _id: { $in: userIds } })
      .select(USER_DTO_FIELDS)
      .lean(),
  ]);
  const catById = new Map(cats.map((cat) => [String(cat._id), cat]));
  const userById = new Map(users.map((user) => [String(user._id), user]));

  return applications.map((application) => {
    const cat = catById.get(String(application.catId));
    const applicant = userById.get(String(application.applicantId));
    const owner = userById.get(String(application.ownerId));
    if (!cat || !applicant || !owner) {
      throw new Error(`Application ${application._id} references a missing cat or user`);
    }
    return { application, cat, applicant, owner };
  });
}

/**
 * Loads an application the user is a party to. For anyone else it does not exist (404),
 * so private applications can't be discovered by guessing ids.
 */
async function loadForParty(applicationId: string, userId: string) {
  const application = await Application.findById(applicationId).lean<ApplicationRecord>();
  const role = application ? getViewerRole(application, userId) : null;
  if (!application || !role) {
    throw ApiError.notFound("Application not found");
  }
  return { application, role };
}

function requireRole(role: ViewerRole, required: ViewerRole, message: string): void {
  if (role !== required) {
    throw ApiError.forbidden(message);
  }
}

export async function getApplicationDetail(applicationId: string, userId: string) {
  const { application, role } = await loadForParty(applicationId, userId);
  const [context] = await buildApplicationContexts([application]);
  return toApplicationDto(context, role, { detailed: true });
}

/**
 * Runs a transition. If it fails because the state changed, the 409 response carries
 * the application as it is now, so the frontend can refresh without another request.
 */
async function runTransition(applicationId: string, userId: string, transition: () => Promise<void>) {
  try {
    await transition();
  } catch (error) {
    if (error instanceof ApiError && error.code === "STATE_CHANGED" && error.details === undefined) {
      throw ApiError.stateChanged(error.message, await getApplicationDetail(applicationId, userId));
    }
    throw error;
  }
  return getApplicationDetail(applicationId, userId);
}

// ---------- Step 1: apply ----------

export async function applyForCat(userId: string, catId: string, input: ApplyInput) {
  const cat = await Cat.findOne({ _id: catId, deletedAt: null }).lean<CatRecord>();
  const owner = cat ? await User.findById(cat.ownerId).select("status").lean() : null;
  if (!cat || !owner || owner.status === "suspended") {
    throw ApiError.notFound("Cat not found");
  }
  if (String(cat.ownerId) === userId) {
    throw ApiError.forbidden("You can't apply to adopt your own cat");
  }
  if (cat.status !== "available") {
    throw ApiError.stateChanged("This cat is no longer accepting applications");
  }

  const applicant = await User.findById(userId).select("phone").lean();
  if (!applicant) {
    throw ApiError.unauthorized();
  }

  let applicationId: Types.ObjectId | undefined;
  try {
    await runInTransaction(async (session) => {
      const now = new Date();

      // Writing to the cat makes this transaction conflict with an acceptance or a
      // listing removal running at the same moment. MongoDB then retries one of them,
      // so a new application can never slip in as "pending" on a cat that was just
      // reserved or removed.
      const touched = await Cat.updateOne(
        { _id: catId, status: "available", deletedAt: null },
        { $set: { updatedAt: now } },
        { session, timestamps: false },
      );
      if (touched.matchedCount === 0) {
        throw ApiError.stateChanged("This cat is no longer accepting applications");
      }

      const [created] = await Application.create(
        [
          {
            catId: cat._id,
            applicantId: userId,
            ownerId: cat.ownerId, // from the cat, never from the request
            answers: input.answers,
            contactPhone: applicant.phone, // the applicant's current number, shared with consent
            phoneConsentAt: now,
            status: "pending",
            isActive: true,
          },
        ],
        { session },
      );
      applicationId = created._id;
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw ApiError.duplicate("You already have an active application for this cat");
    }
    throw error;
  }

  return getApplicationDetail(String(applicationId), userId);
}

// ---------- Lists ----------

/** Owner: every application for one of their cats (including past ones), newest first. */
export async function listApplicationsForCat(userId: string, catId: string) {
  const cat = await Cat.findById(catId).select("ownerId").lean();
  if (!cat || String(cat.ownerId) !== userId) {
    throw ApiError.notFound("Cat not found");
  }

  const applications = await Application.find({ catId }).sort({ createdAt: -1 }).lean<ApplicationRecord[]>();
  const contexts = await buildApplicationContexts(applications);
  return contexts.map((context) => toApplicationDto(context, "owner", { detailed: false }));
}

/** Applicant: the applications I submitted. active = pending/accepted; past = the rest. */
export async function listMyApplications(userId: string, query: MyApplicationsQuery) {
  const filter: Record<string, unknown> = { applicantId: userId };
  if (query.group === "active") {
    filter.isActive = true;
  } else if (query.group === "past") {
    filter.isActive = false;
  }

  const [applications, total] = await Promise.all([
    Application.find(filter)
      .sort({ updatedAt: -1, _id: -1 })
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .lean<ApplicationRecord[]>(),
    Application.countDocuments(filter),
  ]);
  const contexts = await buildApplicationContexts(applications);

  return {
    items: contexts.map((context) => toApplicationDto(context, "applicant", { detailed: false })),
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) },
  };
}

// ---------- Step 2: owner rejects ----------

export async function rejectApplication(applicationId: string, userId: string) {
  const { role } = await loadForParty(applicationId, userId);
  requireRole(role, "owner", "Only the cat's owner can reject an application");

  return runTransition(applicationId, userId, async () => {
    const updated = await Application.findOneAndUpdate(
      { _id: applicationId, ownerId: userId, status: "pending" },
      {
        $set: {
          status: "rejected",
          rejectionReason: "owner_decision",
          isActive: false,
          decidedAt: new Date(),
        },
      },
    );
    if (!updated) {
      throw ApiError.stateChanged("This application is no longer pending");
    }
  });
}

// ---------- Step 3: owner accepts ----------

export async function acceptApplication(applicationId: string, userId: string) {
  const { application, role } = await loadForParty(applicationId, userId);
  requireRole(role, "owner", "Only the cat's owner can accept an application");

  return runTransition(applicationId, userId, () =>
    runInTransaction(async (session) => {
      const now = new Date();

      const accepted = await Application.findOneAndUpdate(
        { _id: applicationId, ownerId: userId, status: "pending" },
        { $set: { status: "accepted", decidedAt: now } }, // stays isActive: true
        { session },
      );
      if (!accepted) {
        throw ApiError.stateChanged("This application is no longer pending");
      }

      const reserved = await Cat.findOneAndUpdate(
        { _id: application.catId, ownerId: userId, status: "available", deletedAt: null },
        { $set: { status: "reserved", acceptedApplicationId: application._id } },
        { session },
      );
      if (!reserved) {
        throw ApiError.stateChanged("This cat is no longer available");
      }

      // Every other pending application for this cat is rejected in the same transaction.
      await Application.updateMany(
        { catId: application.catId, status: "pending", _id: { $ne: application._id } },
        {
          $set: {
            status: "rejected",
            rejectionReason: "another_accepted",
            isActive: false,
            decidedAt: now,
          },
        },
        { session },
      );
    }),
  );
}

// ---------- Step 4: owner confirms handover ----------

export async function confirmHandover(applicationId: string, userId: string) {
  const { application, role } = await loadForParty(applicationId, userId);
  requireRole(role, "owner", "Only the cat's owner can confirm the handover");

  return runTransition(applicationId, userId, async () => {
    const cat = await Cat.findOne({
      _id: application.catId,
      status: "reserved",
      acceptedApplicationId: application._id,
    })
      .select("_id")
      .lean();
    if (!cat) {
      throw ApiError.stateChanged("This adoption arrangement is no longer active");
    }

    const updated = await Application.findOneAndUpdate(
      {
        _id: applicationId,
        ownerId: userId,
        status: "accepted",
        isActive: true,
        "handover.ownerConfirmedAt": { $exists: false },
      },
      { $set: { "handover.ownerConfirmedAt": new Date() } }, // status stays "accepted"
    );
    if (!updated) {
      throw ApiError.stateChanged("The handover can't be confirmed in the application's current state");
    }
  });
}

// ---------- Step 5: applicant confirms receipt → adoption completed ----------

export async function confirmReceipt(applicationId: string, userId: string) {
  const { application, role } = await loadForParty(applicationId, userId);
  requireRole(role, "applicant", "Only the adopter can confirm they received the cat");

  return runTransition(applicationId, userId, () =>
    runInTransaction(async (session) => {
      const now = new Date();

      const completed = await Application.findOneAndUpdate(
        {
          _id: applicationId,
          applicantId: userId,
          status: "accepted",
          "handover.ownerConfirmedAt": { $exists: true },
          "handover.applicantConfirmedAt": { $exists: false },
        },
        {
          $set: {
            "handover.applicantConfirmedAt": now,
            status: "completed",
            isActive: false,
            completedAt: now,
          },
        },
        { session },
      );
      if (!completed) {
        throw ApiError.stateChanged("Receipt can only be confirmed after the owner confirms the handover");
      }

      // acceptedApplicationId is kept: the adopted cat stays linked to this application forever.
      const adopted = await Cat.updateOne(
        { _id: application.catId, status: "reserved", acceptedApplicationId: application._id },
        { $set: { status: "adopted", adoptedAt: now } },
        { session },
      );
      if (adopted.matchedCount === 0) {
        throw ApiError.stateChanged("This adoption arrangement is no longer active");
      }
    }),
  );
}

// ---------- Step 6: applicant withdraws a pending application ----------

export async function withdrawApplication(applicationId: string, userId: string) {
  const { role } = await loadForParty(applicationId, userId);
  requireRole(role, "applicant", "Only the applicant can withdraw an application");

  return runTransition(applicationId, userId, async () => {
    const updated = await Application.findOneAndUpdate(
      { _id: applicationId, applicantId: userId, status: "pending" },
      {
        $set: {
          status: "cancelled",
          cancelledBy: "applicant",
          cancelledFrom: "pending",
          cancelledAt: new Date(),
          isActive: false,
        },
      },
    );
    if (!updated) {
      throw ApiError.stateChanged("Only pending applications can be withdrawn");
    }
  });
}

// ---------- Step 7: either party cancels an accepted arrangement (before handover confirmation) ----------

export async function cancelAcceptedArrangement(applicationId: string, userId: string) {
  const { application, role } = await loadForParty(applicationId, userId);

  return runTransition(applicationId, userId, () =>
    runInTransaction(async (session) => {
      const partyFilter = role === "owner" ? { ownerId: userId } : { applicantId: userId };

      const cancelled = await Application.findOneAndUpdate(
        {
          _id: applicationId,
          ...partyFilter,
          status: "accepted",
          // Once the owner has confirmed the handover, normal cancellation is no longer possible.
          "handover.ownerConfirmedAt": { $exists: false },
        },
        {
          $set: {
            status: "cancelled",
            cancelledBy: role,
            cancelledFrom: "accepted",
            cancelledAt: new Date(),
            isActive: false,
          },
        },
        { session },
      );
      if (!cancelled) {
        throw ApiError.stateChanged("This arrangement can no longer be cancelled");
      }

      // The cat stays "reserved" with no accepted application: the owner must now choose
      // to reopen or remove the listing (step 8). It is not made available automatically.
      const released = await Cat.updateOne(
        { _id: application.catId, status: "reserved", acceptedApplicationId: application._id },
        { $set: { acceptedApplicationId: null } },
        { session },
      );
      if (released.matchedCount === 0) {
        throw ApiError.stateChanged("This adoption arrangement is no longer active");
      }
    }),
  );
}
