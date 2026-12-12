import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../modules/uploads/upload.service", async (importOriginal) => {
  const { fakeUploadServiceModule } = await import("./helpers/cats.js");
  return fakeUploadServiceModule(importOriginal);
});

import { app } from "../app";
import { Application } from "../modules/applications/application.model";
import { Cat } from "../modules/cats/cat.model";
import { User } from "../modules/users/user.model";
import { ALLOWED_ORIGIN, registerAgent } from "./helpers/auth";
import { daysFromNow, insertCat } from "./helpers/cats";
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from "./helpers/testDatabase";

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

type Party = Awaited<ReturnType<typeof registerAgent>>;
type Agent = Party["agent"];

const ANSWERS = {
  motivation: "I have wanted to adopt a cat for years and now have a stable home for one.",
  experience: "Grew up with two cats.",
  homeEnvironment: "A quiet two-bedroom flat with window nets and a sunny balcony for lounging.",
  longTermPlan: "Annual vet visits, good food, and a forever home for the rest of her life.",
};

function applyFor(agent: Agent, catId: string, body: object = { answers: ANSWERS, phoneConsent: true }) {
  return agent.post(`/api/v1/cats/${catId}/applications`).set("Origin", ALLOWED_ORIGIN).send(body);
}

function act(agent: Agent, applicationId: string, action: string) {
  return agent.post(`/api/v1/applications/${applicationId}/${action}`).set("Origin", ALLOWED_ORIGIN);
}

/** An owner with an available cat, and one applicant who has applied. */
async function setup() {
  const owner = await registerAgent({ fullName: "Ananya Kumar" });
  const applicant = await registerAgent({ fullName: "Ravi Shankar" });
  const cat = await insertCat(owner.user.id, {
    urgency: { reason: "Owner is moving abroad soon", expiresAt: daysFromNow(5) },
  });
  const catId = String(cat._id);
  const applied = await applyFor(applicant.agent, catId);
  expect(applied.status).toBe(201);
  return { owner, applicant, catId, applicationId: applied.body.data.id as string };
}

async function acceptedSetup() {
  const context = await setup();
  expect((await act(context.owner.agent, context.applicationId, "accept")).status).toBe(200);
  return context;
}

// ---------- Step 1: applying ----------

describe("POST /cats/:id/applications", () => {
  it("creates a pending application with server-side owner and phone, and consent time", async () => {
    const { owner, applicant, catId, applicationId } = await setup();

    const stored = await Application.findById(applicationId).lean();
    expect(stored).toMatchObject({ status: "pending", isActive: true, contactPhone: applicant.user.phone });
    expect(String(stored?.ownerId)).toBe(owner.user.id);
    expect(String(stored?.catId)).toBe(catId);
    expect(stored?.phoneConsentAt).toBeInstanceOf(Date);
  });

  it("returns the applicant's view", async () => {
    const { applicant, catId } = await setup();
    const other = await registerAgent();
    const response = await applyFor(other.agent, catId);

    expect(response.body.data).toMatchObject({
      viewerRole: "applicant",
      status: "pending",
      stage: "review",
      nextActor: "owner",
      contactPhone: other.user.phone,
      allowedActions: {
        accept: false,
        reject: false,
        withdraw: true,
        cancel: false,
        confirmHandover: false,
        confirmReceipt: false,
      },
      counterpart: { role: "owner", displayName: "Ananya K." },
    });
    expect(JSON.stringify(response.body)).not.toContain("Kumar");
    expect(applicant).toBeDefined();
  });

  it("requires explicit phone consent and valid answers", async () => {
    const owner = await registerAgent();
    const applicant = await registerAgent();
    const cat = await insertCat(owner.user.id);
    const id = String(cat._id);

    expect((await applyFor(applicant.agent, id, { answers: ANSWERS })).status).toBe(400);
    expect((await applyFor(applicant.agent, id, { answers: ANSWERS, phoneConsent: false })).status).toBe(400);
    expect(
      (await applyFor(applicant.agent, id, { answers: { ...ANSWERS, motivation: "Short" }, phoneConsent: true }))
        .status,
    ).toBe(400);
    expect(
      (await applyFor(applicant.agent, id, { answers: ANSWERS, phoneConsent: true, ownerId: owner.user.id })).status,
    ).toBe(400);
    expect(await Application.countDocuments()).toBe(0);
  });

  it("blocks applying to your own cat", async () => {
    const owner = await registerAgent();
    const cat = await insertCat(owner.user.id);

    expect((await applyFor(owner.agent, String(cat._id))).status).toBe(403);
  });

  it("blocks unavailable, deleted, and suspended-owner cats", async () => {
    const owner = await registerAgent();
    const applicant = await registerAgent();
    const reserved = await insertCat(owner.user.id, { status: "reserved", acceptedApplicationId: null });
    const deleted = await insertCat(owner.user.id, { deletedAt: new Date() });

    const reservedResponse = await applyFor(applicant.agent, String(reserved._id));
    expect(reservedResponse.status).toBe(409);
    expect(reservedResponse.body.error.code).toBe("STATE_CHANGED");
    expect((await applyFor(applicant.agent, String(deleted._id))).status).toBe(404);

    const suspendedOwner = await registerAgent();
    const hidden = await insertCat(suspendedOwner.user.id);
    await User.updateOne({ _id: suspendedOwner.user.id }, { status: "suspended" });
    expect((await applyFor(applicant.agent, String(hidden._id))).status).toBe(404);
  });

  it("prevents two active applications for the same cat, but allows re-applying after withdrawal", async () => {
    const { applicant, catId, applicationId } = await setup();

    const duplicate = await applyFor(applicant.agent, catId);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("DUPLICATE_RESOURCE");

    await act(applicant.agent, applicationId, "withdraw");
    expect((await applyFor(applicant.agent, catId)).status).toBe(201);
    expect(await Application.countDocuments({ catId })).toBe(2);
  });

  it("shows the applicant's activeApplicationId on the cat detail", async () => {
    const { applicant, catId, applicationId } = await setup();
    const response = await applicant.agent.get(`/api/v1/cats/${catId}`);
    expect(response.body.data.activeApplicationId).toBe(applicationId);
  });
});

// ---------- Access control and privacy ----------

describe("Application access and privacy", () => {
  it("hides applications from unrelated users with 404", async () => {
    const { applicationId, catId } = await setup();
    const stranger = await registerAgent();

    expect((await stranger.agent.get(`/api/v1/applications/${applicationId}`)).status).toBe(404);
    expect((await act(stranger.agent, applicationId, "accept")).status).toBe(404);
    expect((await stranger.agent.get(`/api/v1/cats/${catId}/applications`)).status).toBe(404);
  });

  it("shows the owner the applicant's full name, phone and answers while active", async () => {
    const { owner, applicant, applicationId } = await setup();

    const response = await owner.agent.get(`/api/v1/applications/${applicationId}`);

    expect(response.body.data).toMatchObject({
      viewerRole: "owner",
      nextActor: "owner",
      allowedActions: {
        accept: true,
        reject: true,
        withdraw: false,
        cancel: false,
        confirmHandover: false,
        confirmReceipt: false,
      },
      counterpart: { role: "applicant", fullName: "Ravi Shankar", contactPhone: applicant.user.phone },
      answers: { motivation: ANSWERS.motivation },
    });
  });

  it("never shows the owner's phone or full name to the applicant", async () => {
    const { owner, applicant, applicationId } = await setup();
    const text = JSON.stringify((await applicant.agent.get(`/api/v1/applications/${applicationId}`)).body);
    expect(text).not.toContain(owner.user.phone);
    expect(text).not.toContain("Kumar");
  });

  it("hides the applicant's phone from the owner once the application ends; the applicant still sees it", async () => {
    const { owner, applicant, applicationId } = await setup();
    await act(owner.agent, applicationId, "reject");

    const ownerView = (await owner.agent.get(`/api/v1/applications/${applicationId}`)).body.data;
    const ownerList = (await owner.agent.get(`/api/v1/cats/${ownerView.cat.id}/applications`)).body.data;
    const applicantView = (await applicant.agent.get(`/api/v1/applications/${applicationId}`)).body.data;

    expect(ownerView.counterpart.contactPhone).toBeNull();
    expect(JSON.stringify(ownerView)).not.toContain(applicant.user.phone);
    expect(JSON.stringify(ownerList)).not.toContain(applicant.user.phone);
    expect(applicantView.contactPhone).toBe(applicant.user.phone);
    // The snapshot stays in the database for the historical record.
    expect((await Application.findById(applicationId).lean())?.contactPhone).toBe(applicant.user.phone);
  });
});

// ---------- Steps 2–3: reject and accept ----------

describe("Reject and accept", () => {
  it("owner rejects a pending application; the cat stays available", async () => {
    const { owner, applicant, catId, applicationId } = await setup();

    const response = await act(owner.agent, applicationId, "reject");

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      status: "rejected",
      rejectionReason: "owner_decision",
      nextActor: null,
    });
    const stored = await Application.findById(applicationId).lean();
    expect(stored?.isActive).toBe(false);
    expect(stored?.decidedAt).toBeInstanceOf(Date);
    expect((await Cat.findById(catId).lean())?.status).toBe("available");
    expect((await act(applicant.agent, applicationId, "reject")).status).toBe(403);
  });

  it("owner accepts: cat reserved, competitors rejected, new applications blocked, listing read-only", async () => {
    const { owner, applicationId, catId } = await setup();
    const competitor = await registerAgent();
    const competitorApp = (await applyFor(competitor.agent, catId)).body.data.id;

    const response = await act(owner.agent, applicationId, "accept");

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      status: "accepted",
      stage: "handover",
      nextActor: "owner",
      allowedActions: { accept: false, reject: false, cancel: true, confirmHandover: true },
    });

    const cat = await Cat.findById(catId).lean();
    expect(cat?.status).toBe("reserved");
    expect(String(cat?.acceptedApplicationId)).toBe(applicationId);
    expect((await Application.findById(applicationId).lean())?.isActive).toBe(true);

    const rejected = await Application.findById(competitorApp).lean();
    expect(rejected).toMatchObject({ status: "rejected", rejectionReason: "another_accepted", isActive: false });
    expect(rejected?.decidedAt).toBeInstanceOf(Date);

    const latecomer = await registerAgent();
    expect((await applyFor(latecomer.agent, catId)).status).toBe(409);

    const edit = await owner.agent
      .patch(`/api/v1/cats/${catId}`)
      .set("Origin", ALLOWED_ORIGIN)
      .send({ breed: "Mixed" });
    const remove = await owner.agent.delete(`/api/v1/cats/${catId}`).set("Origin", ALLOWED_ORIGIN);
    expect(edit.status).toBe(409);
    expect(remove.status).toBe(409);
  });

  it("only the owner can accept, and only once (409 STATE_CHANGED with the fresh application)", async () => {
    const { owner, applicant, applicationId } = await setup();

    expect((await act(applicant.agent, applicationId, "accept")).status).toBe(403);
    expect((await act(owner.agent, applicationId, "accept")).status).toBe(200);

    const again = await act(owner.agent, applicationId, "accept");
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("STATE_CHANGED");
    expect(again.body.error.details).toMatchObject({ id: applicationId, status: "accepted" });
  });

  it("rolls back the whole acceptance if the cat is no longer available", async () => {
    const { owner, catId, applicationId } = await setup();
    // Simulate a cat that changed state behind the application's back.
    await Cat.updateOne({ _id: catId }, { status: "reserved", acceptedApplicationId: null });

    const response = await act(owner.agent, applicationId, "accept");

    expect(response.status).toBe(409);
    // The application update inside the transaction was undone.
    expect((await Application.findById(applicationId).lean())?.status).toBe("pending");
  });
});

// ---------- Steps 4–5: handover and receipt ----------

describe("Handover and completion", () => {
  it("runs the full adoption: owner confirms handover, applicant confirms receipt", async () => {
    const { owner, applicant, catId, applicationId } = await acceptedSetup();

    // The applicant can't confirm before the owner, and can't confirm the handover.
    expect((await act(applicant.agent, applicationId, "confirm-receipt")).status).toBe(409);
    expect((await act(applicant.agent, applicationId, "confirm-handover")).status).toBe(403);

    const handover = await act(owner.agent, applicationId, "confirm-handover");
    expect(handover.status).toBe(200);
    expect(handover.body.data).toMatchObject({ status: "accepted", stage: "receipt", nextActor: "applicant" });
    expect(handover.body.data.handover.ownerConfirmedAt).not.toBeNull();
    expect((await act(owner.agent, applicationId, "confirm-handover")).status).toBe(409);

    const receipt = await act(applicant.agent, applicationId, "confirm-receipt");
    expect(receipt.status).toBe(200);
    expect(receipt.body.data).toMatchObject({ status: "completed", nextActor: null });
    expect(receipt.body.data.timeline.map((event: { type: string }) => event.type)).toEqual([
      "applied",
      "accepted",
      "handover_confirmed",
      "receipt_confirmed",
      "completed",
    ]);

    const application = await Application.findById(applicationId).lean();
    expect(application).toMatchObject({ status: "completed", isActive: false });
    expect(application?.completedAt).toBeInstanceOf(Date);

    const cat = await Cat.findById(catId).lean();
    expect(cat?.status).toBe("adopted");
    expect(cat?.adoptedAt).toBeInstanceOf(Date);
    // Permanently linked to the completed application.
    expect(String(cat?.acceptedApplicationId)).toBe(applicationId);
  });

  it("keeps adopted listings read-only and visible only to owner and adopter", async () => {
    const { owner, applicant, catId, applicationId } = await acceptedSetup();
    await act(owner.agent, applicationId, "confirm-handover");
    await act(applicant.agent, applicationId, "confirm-receipt");
    const stranger = await registerAgent();

    expect(
      (await owner.agent.patch(`/api/v1/cats/${catId}`).set("Origin", ALLOWED_ORIGIN).send({ breed: "Mixed" })).status,
    ).toBe(409);
    expect((await owner.agent.delete(`/api/v1/cats/${catId}`).set("Origin", ALLOWED_ORIGIN)).status).toBe(409);
    expect((await owner.agent.post(`/api/v1/cats/${catId}/reopen`).set("Origin", ALLOWED_ORIGIN)).status).toBe(409);
    expect((await applicant.agent.get(`/api/v1/cats/${catId}`)).status).toBe(200);
    expect((await stranger.agent.get(`/api/v1/cats/${catId}`)).status).toBe(404);

    const ownerView = (await owner.agent.get(`/api/v1/applications/${applicationId}`)).body.data;
    expect(ownerView.counterpart.contactPhone).toBeNull();
  });
});

// ---------- Steps 6–8: withdraw, cancel, reopen/remove ----------

describe("Withdrawal and cancellation", () => {
  it("applicant withdraws a pending application (Applied → Withdrawn)", async () => {
    const { owner, applicant, catId, applicationId } = await setup();

    expect((await act(owner.agent, applicationId, "withdraw")).status).toBe(403);
    const response = await act(applicant.agent, applicationId, "withdraw");

    expect(response.status).toBe(200);
    expect(response.body.data.cancellation).toMatchObject({
      by: "applicant",
      from: "pending",
      label: "Withdrawn by you",
    });
    expect(response.body.data.timeline.map((event: { type: string }) => event.type)).toEqual(["applied", "withdrawn"]);
    const ownerView = (await owner.agent.get(`/api/v1/applications/${applicationId}`)).body.data;
    expect(ownerView.cancellation.label).toBe("Withdrawn by applicant");
    expect((await Cat.findById(catId).lean())?.status).toBe("available");
    expect((await act(applicant.agent, applicationId, "withdraw")).status).toBe(409);
  });

  it("owner cancels an accepted arrangement: cat stays reserved and needs a decision", async () => {
    const { owner, applicant, catId, applicationId } = await acceptedSetup();

    const response = await act(owner.agent, applicationId, "cancel");

    expect(response.status).toBe(200);
    expect(response.body.data.cancellation).toMatchObject({ by: "owner", from: "accepted", label: "Cancelled by you" });
    expect(response.body.data.timeline.map((event: { type: string }) => event.type)).toEqual([
      "applied",
      "accepted",
      "cancelled",
    ]);
    const applicantView = (await applicant.agent.get(`/api/v1/applications/${applicationId}`)).body.data;
    expect(applicantView.cancellation.label).toBe("Cancelled by Ananya K.");

    const cat = await Cat.findById(catId).lean();
    expect(cat?.status).toBe("reserved");
    expect(cat?.acceptedApplicationId).toBeNull();

    const dashboard = (await owner.agent.get("/api/v1/users/me/dashboard")).body.data;
    expect(dashboard.yourTurn).toEqual([
      expect.objectContaining({ type: "listing_decision", label: "Needs your decision" }),
    ]);
  });

  it("applicant cancels an accepted arrangement; owner sees their full name", async () => {
    const { owner, applicant, applicationId } = await acceptedSetup();

    const response = await act(applicant.agent, applicationId, "cancel");

    expect(response.body.data.cancellation.label).toBe("Cancelled by you");
    const ownerView = (await owner.agent.get(`/api/v1/applications/${applicationId}`)).body.data;
    expect(ownerView.cancellation.label).toBe("Cancelled by Ravi Shankar");
  });

  it("disables cancellation once the owner has confirmed the handover", async () => {
    const { owner, applicant, applicationId } = await acceptedSetup();
    await act(owner.agent, applicationId, "confirm-handover");

    expect((await act(owner.agent, applicationId, "cancel")).status).toBe(409);
    expect((await act(applicant.agent, applicationId, "cancel")).status).toBe(409);
    expect((await Application.findById(applicationId).lean())?.status).toBe("accepted");
  });

  it("reopen: cat becomes available, old rejections stay, urgency comes back", async () => {
    const { owner, catId, applicationId } = await setup();
    const competitor = await registerAgent();
    const competitorApp = (await applyFor(competitor.agent, catId)).body.data.id;
    await act(owner.agent, applicationId, "accept");
    await act(owner.agent, applicationId, "cancel");

    const response = await owner.agent.post(`/api/v1/cats/${catId}/reopen`).set("Origin", ALLOWED_ORIGIN);

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ status: "available", urgencyActive: true, needsDecision: false });
    expect((await Application.findById(competitorApp).lean())?.status).toBe("rejected");
    expect((await applyFor(competitor.agent, catId)).status).toBe(201);
  });

  it("reopen is refused for an available cat or one with an active arrangement", async () => {
    const { owner, catId, applicationId } = await setup();
    const reopen = () => owner.agent.post(`/api/v1/cats/${catId}/reopen`).set("Origin", ALLOWED_ORIGIN);

    expect((await reopen()).status).toBe(409);
    await act(owner.agent, applicationId, "accept");
    expect((await reopen()).status).toBe(409);
  });

  it("remove after cancellation soft-deletes the cat and keeps history", async () => {
    const { owner, catId, applicationId } = await acceptedSetup();
    await act(owner.agent, applicationId, "cancel");

    const response = await owner.agent.delete(`/api/v1/cats/${catId}`).set("Origin", ALLOWED_ORIGIN);

    expect(response.status).toBe(204);
    expect((await Cat.findById(catId).lean())?.deletedAt).toBeInstanceOf(Date);
    expect((await Application.findById(applicationId).lean())?.status).toBe("cancelled");
  });

  it("deleting a listing rejects its pending applications with listing_removed", async () => {
    const { owner, catId, applicationId } = await setup();

    await owner.agent.delete(`/api/v1/cats/${catId}`).set("Origin", ALLOWED_ORIGIN);

    expect(await Application.findById(applicationId).lean()).toMatchObject({
      status: "rejected",
      rejectionReason: "listing_removed",
      isActive: false,
    });
  });
});

// ---------- Lists and dashboard ----------

describe("Lists and dashboard", () => {
  it("groups my applications into active and past", async () => {
    const { owner, applicant, applicationId } = await setup();
    const secondOwner = await registerAgent();
    const secondCat = await insertCat(secondOwner.user.id);
    await applyFor(applicant.agent, String(secondCat._id));
    await act(owner.agent, applicationId, "reject");

    const ids = async (group: string) =>
      (await applicant.agent.get(`/api/v1/users/me/applications?group=${group}`)).body.data.items.map(
        (item: { cat: { id: string } }) => item.cat.id,
      );

    expect(await ids("active")).toEqual([String(secondCat._id)]);
    expect((await ids("past")).length).toBe(1);
    expect((await applicant.agent.get("/api/v1/users/me/applications?group=other")).status).toBe(400);
  });

  it("puts each active application in 'yourTurn' or 'waiting' by next actor", async () => {
    const { owner, applicant, applicationId } = await setup();
    const turns = async (agent: Agent) => {
      const data = (await agent.get("/api/v1/users/me/dashboard")).body.data;
      return {
        yourTurn: data.yourTurn.map((item: { application: { stage: string } }) => item.application.stage),
        waiting: data.waiting.map((item: { application: { stage: string } }) => item.application.stage),
      };
    };

    expect(await turns(owner.agent)).toEqual({ yourTurn: ["review"], waiting: [] });
    expect(await turns(applicant.agent)).toEqual({ yourTurn: [], waiting: ["review"] });

    await act(owner.agent, applicationId, "accept");
    expect(await turns(owner.agent)).toEqual({ yourTurn: ["handover"], waiting: [] });
    expect(await turns(applicant.agent)).toEqual({ yourTurn: [], waiting: ["handover"] });

    await act(owner.agent, applicationId, "confirm-handover");
    expect(await turns(owner.agent)).toEqual({ yourTurn: [], waiting: ["receipt"] });
    expect(await turns(applicant.agent)).toEqual({ yourTurn: ["receipt"], waiting: [] });

    await act(applicant.agent, applicationId, "confirm-receipt");
    expect(await turns(owner.agent)).toEqual({ yourTurn: [], waiting: [] });
  });

  it("shows pending application counts in my listings", async () => {
    const { owner, catId } = await setup();
    await applyFor((await registerAgent()).agent, catId);

    const listing = (await owner.agent.get("/api/v1/users/me/cats")).body.data.items[0];
    expect(listing.pendingApplications).toBe(2);
  });
});

// ---------- Race conditions ----------

describe("Concurrent requests", () => {
  it("two simultaneous accepts for the same cat: exactly one wins", async () => {
    const { owner, catId, applicationId } = await setup();
    const second = await registerAgent();
    const secondApp = (await applyFor(second.agent, catId)).body.data.id;

    const results = await Promise.all([
      act(owner.agent, applicationId, "accept"),
      act(owner.agent, secondApp, "accept"),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const winner = results[0].status === 200 ? applicationId : secondApp;
    const loser = winner === applicationId ? secondApp : applicationId;
    const cat = await Cat.findById(catId).lean();
    expect(String(cat?.acceptedApplicationId)).toBe(winner);
    expect((await Application.findById(loser).lean())?.status).toBe("rejected");
    expect(await Application.countDocuments({ catId, status: "accepted" })).toBe(1);
  });

  it("accept racing a withdrawal leaves a consistent state", async () => {
    const { owner, applicant, catId, applicationId } = await setup();

    await Promise.all([act(owner.agent, applicationId, "accept"), act(applicant.agent, applicationId, "withdraw")]);

    const application = await Application.findById(applicationId).lean();
    const cat = await Cat.findById(catId).lean();
    if (application?.status === "accepted") {
      expect(cat?.status).toBe("reserved");
      expect(String(cat?.acceptedApplicationId)).toBe(applicationId);
    } else {
      expect(application?.status).toBe("cancelled");
      expect(cat?.status).toBe("available");
      expect(cat?.acceptedApplicationId).toBeNull();
    }
  });

  it("applications racing an acceptance never stay pending on a reserved cat", async () => {
    for (let round = 0; round < 3; round += 1) {
      await clearTestDatabase();
      const { owner, catId, applicationId } = await setup();
      const newcomers = await Promise.all([registerAgent(), registerAgent(), registerAgent()]);

      await Promise.all([
        act(owner.agent, applicationId, "accept"),
        ...newcomers.map((newcomer) => applyFor(newcomer.agent, catId)),
      ]);

      expect((await Cat.findById(catId).lean())?.status).toBe("reserved");
      expect(await Application.countDocuments({ catId, status: "pending" })).toBe(0);
    }
  });

  it("cancel racing handover confirmation: only one succeeds", async () => {
    const { owner, applicant, catId, applicationId } = await acceptedSetup();

    const results = await Promise.all([
      act(applicant.agent, applicationId, "cancel"),
      act(owner.agent, applicationId, "confirm-handover"),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const application = await Application.findById(applicationId).lean();
    const cat = await Cat.findById(catId).lean();
    if (application?.status === "cancelled") {
      expect(application.handover.ownerConfirmedAt).toBeUndefined();
      expect(cat?.acceptedApplicationId).toBeNull();
    } else {
      expect(application?.handover.ownerConfirmedAt).toBeInstanceOf(Date);
      expect(String(cat?.acceptedApplicationId)).toBe(applicationId);
    }
  });
});

describe("Unauthenticated access", () => {
  it("requires a session for every application route", async () => {
    const { applicationId, catId } = await setup();
    expect((await request(app).get(`/api/v1/applications/${applicationId}`)).status).toBe(401);
    expect((await request(app).get("/api/v1/users/me/dashboard")).status).toBe(401);
    expect(
      (await request(app).post(`/api/v1/cats/${catId}/applications`).set("Origin", ALLOWED_ORIGIN).send({})).status,
    ).toBe(401);
  });
});
