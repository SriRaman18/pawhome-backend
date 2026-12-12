import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app";
import { Cat } from "../modules/cats/cat.model";
import { User } from "../modules/users/user.model";
import { ALLOWED_ORIGIN, registerAgent } from "./helpers/auth";
import { daysFromNow, insertCat } from "./helpers/cats";
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from "./helpers/testDatabase";

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

type Agent = Awaited<ReturnType<typeof registerAgent>>["agent"];

const STORY = "Luna now rules a sunny flat in Kochi and sleeps on her new family's bookshelf.";

const publish = (agent: Agent, catId: string, body: object = { story: STORY, consent: true }) =>
  agent.put(`/api/v1/cats/${catId}/happy-tail`).set("Origin", ALLOWED_ORIGIN).send(body);
const unpublish = (agent: Agent, catId: string) =>
  agent.delete(`/api/v1/cats/${catId}/happy-tail`).set("Origin", ALLOWED_ORIGIN);

async function adoptedCat(overrides: Record<string, unknown> = {}) {
  const owner = await registerAgent({ fullName: "Ananya Kumar" });
  const applicationId = new Types.ObjectId();
  const adoptedAt = new Date("2026-11-20T10:00:00Z");
  const cat = await insertCat(owner.user.id, {
    name: "Luna",
    status: "adopted",
    acceptedApplicationId: applicationId,
    adoptedAt,
    ...overrides,
  });
  return { owner, catId: String(cat._id), applicationId, adoptedAt };
}

describe("PUT /cats/:id/happy-tail", () => {
  it("publishes a story, changing only the happyTail fields", async () => {
    const { owner, catId, applicationId, adoptedAt } = await adoptedCat();
    const before = await Cat.findById(catId).lean();

    const response = await publish(owner.agent, catId);

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ catId, story: STORY, isPublished: true });
    expect(response.body.data.publishedAt).not.toBeNull();

    const after = await Cat.findById(catId).lean();
    expect(after?.status).toBe("adopted");
    expect(after?.adoptedAt).toEqual(adoptedAt);
    expect(String(after?.acceptedApplicationId)).toBe(String(applicationId));
    expect(after?.updatedAt).toEqual(before?.updatedAt);
  });

  it("edits a published story and keeps the original publish date", async () => {
    const { owner, catId } = await adoptedCat();
    const first = await publish(owner.agent, catId);

    const edited = await publish(owner.agent, catId, {
      story: `${STORY} Update: she has a sister now.`,
      consent: true,
    });

    expect(edited.body.data.story).toContain("sister");
    expect(edited.body.data.publishedAt).toBe(first.body.data.publishedAt);
  });

  it("requires explicit consent and a 20–1000 character story", async () => {
    const { owner, catId } = await adoptedCat();

    expect((await publish(owner.agent, catId, { story: STORY })).status).toBe(400);
    expect((await publish(owner.agent, catId, { story: STORY, consent: false })).status).toBe(400);
    expect((await publish(owner.agent, catId, { story: "Too short", consent: true })).status).toBe(400);
    expect((await publish(owner.agent, catId, { story: "x".repeat(1001), consent: true })).status).toBe(400);
    expect((await publish(owner.agent, catId, { story: STORY, consent: true, isPublished: false })).status).toBe(400);
  });

  it("only the owner of an adopted cat can publish", async () => {
    const { catId } = await adoptedCat();
    const stranger = await registerAgent();
    const owner = await registerAgent();
    const available = await insertCat(owner.user.id);
    const reserved = await insertCat(owner.user.id, {
      status: "reserved",
      acceptedApplicationId: new Types.ObjectId(),
    });

    expect((await publish(stranger.agent, catId)).status).toBe(403);
    expect((await publish(owner.agent, String(available._id))).status).toBe(409);
    expect((await publish(owner.agent, String(reserved._id))).status).toBe(409);
    expect((await publish(owner.agent, new Types.ObjectId().toString())).status).toBe(404);
    const anonymous = await request(app)
      .put(`/api/v1/cats/${catId}/happy-tail`)
      .set("Origin", ALLOWED_ORIGIN)
      .send({ story: STORY, consent: true });
    expect(anonymous.status).toBe(401);
  });

  it("shows the story to the owner in their listings", async () => {
    const { owner, catId } = await adoptedCat();
    await publish(owner.agent, catId);

    const listing = (await owner.agent.get("/api/v1/users/me/cats")).body.data.items[0];

    expect(listing.happyTail).toMatchObject({ story: STORY, isPublished: true });
    expect(listing.canShareHappyTail).toBe(true);
  });
});

describe("DELETE /cats/:id/happy-tail", () => {
  it("unpublishes but keeps the story and adoption history", async () => {
    const { owner, catId, applicationId } = await adoptedCat();
    await publish(owner.agent, catId);

    const response = await unpublish(owner.agent, catId);

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ story: STORY, isPublished: false });
    const stored = await Cat.findById(catId).lean();
    expect(stored?.happyTail?.story).toBe(STORY);
    expect(stored?.status).toBe("adopted");
    expect(String(stored?.acceptedApplicationId)).toBe(String(applicationId));
    expect((await request(app).get("/api/v1/happy-tails")).body.data.items).toEqual([]);

    // It can be published again.
    expect((await publish(owner.agent, catId)).body.data.isPublished).toBe(true);
  });

  it("returns 404 when there is no story, and 403 for non-owners", async () => {
    const { owner, catId } = await adoptedCat();
    const stranger = await registerAgent();

    expect((await unpublish(owner.agent, catId)).status).toBe(404);
    await publish(owner.agent, catId);
    expect((await unpublish(stranger.agent, catId)).status).toBe(403);
  });
});

describe("GET /happy-tails", () => {
  it("returns only the approved public fields, newest first", async () => {
    const first = await adoptedCat({ name: "First" });
    const second = await adoptedCat({ name: "Second" });
    await publish(first.owner.agent, first.catId);
    await publish(second.owner.agent, second.catId);

    const response = await request(app).get("/api/v1/happy-tails");

    expect(response.status).toBe(200);
    expect(response.body.data.pagination).toMatchObject({ total: 2 });
    const item = response.body.data.items[0];
    expect(Object.keys(item).sort()).toEqual(["adoptionMonth", "catName", "city", "id", "photos", "story"]);
    expect(item).toMatchObject({ catName: "Second", city: "Erode", adoptionMonth: "2026-11", story: STORY });
    expect(Object.keys(item.photos[0])).toEqual(["url"]);

    const text = JSON.stringify(response.body);
    expect(text).not.toContain("Ananya");
    expect(text).not.toContain(first.owner.user.phone);
    expect(text).not.toContain("acceptedApplicationId");
  });

  it("hides unpublished, deleted and suspended-owner stories", async () => {
    const visible = await adoptedCat({ name: "Visible" });
    const suspended = await adoptedCat({ name: "Suspended" });
    const unpublished = await adoptedCat({ name: "Unpublished" });
    for (const { owner, catId } of [visible, suspended, unpublished]) {
      await publish(owner.agent, catId);
    }
    await unpublish(unpublished.owner.agent, unpublished.catId);
    await User.updateOne({ _id: suspended.owner.user.id }, { status: "suspended" });

    const names = (await request(app).get("/api/v1/happy-tails")).body.data.items.map(
      (item: { catName: string }) => item.catName,
    );

    expect(names).toEqual(["Visible"]);
  });
});

describe("Homepage: recently listed and urgent cats", () => {
  it("flags available cats listed in the last 7 days", async () => {
    const owner = await registerAgent();
    await insertCat(owner.user.id, { name: "New" });
    const old = await insertCat(owner.user.id, { name: "Old" });
    await Cat.collection.updateOne({ _id: old._id }, { $set: { createdAt: daysFromNow(-8) } });

    const items = (await request(app).get("/api/v1/cats?sort=newest")).body.data.items;
    const flags = Object.fromEntries(
      items.map((cat: { name: string; isRecentlyListed: boolean }) => [cat.name, cat.isRecentlyListed]),
    );

    expect(flags).toEqual({ New: true, Old: false });
  });

  it("finds urgent cats with ?urgent=true&sort=urgent", async () => {
    const owner = await registerAgent();
    await insertCat(owner.user.id, {
      name: "Urgent",
      urgency: { reason: "Owner is moving abroad soon", expiresAt: daysFromNow(2) },
    });
    await insertCat(owner.user.id, { name: "Calm" });

    const items = (await request(app).get("/api/v1/cats?urgent=true&sort=urgent")).body.data.items;

    expect(items.map((cat: { name: string }) => cat.name)).toEqual(["Urgent"]);
  });
});

describe("GET /stats", () => {
  it("returns null for every value below 10", async () => {
    const owner = await registerAgent();
    await insertCat(owner.user.id);

    const response = await request(app).get("/api/v1/stats");

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ catsAdopted: null, catsAvailable: null, activeMembers: null });
  });

  it("counts real data: adopted cats, visible available cats and active members", async () => {
    const users = [];
    for (let i = 0; i < 12; i += 1) {
      users.push(await registerAgent());
    }
    const [owner, suspendedOwner] = users;
    for (let i = 0; i < 11; i += 1) {
      await insertCat(owner.user.id, { status: "adopted", acceptedApplicationId: new Types.ObjectId() });
    }
    for (let i = 0; i < 10; i += 1) {
      await insertCat(owner.user.id);
    }
    // These must not be counted as available.
    await insertCat(owner.user.id, { deletedAt: new Date() });
    await insertCat(owner.user.id, { status: "reserved", acceptedApplicationId: new Types.ObjectId() });
    await insertCat(suspendedOwner.user.id);
    await User.updateOne({ _id: suspendedOwner.user.id }, { status: "suspended" });

    const response = await request(app).get("/api/v1/stats");

    expect(response.body.data).toEqual({ catsAdopted: 11, catsAvailable: 10, activeMembers: 11 });
  });
});
