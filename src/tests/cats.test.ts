import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../modules/uploads/upload.service", async (importOriginal) => {
  const { fakeUploadServiceModule } = await import("./helpers/cats.js");
  return fakeUploadServiceModule(importOriginal);
});

import { app } from "../app";
import { Cat } from "../modules/cats/cat.model";
import { deleteImage } from "../modules/uploads/upload.service";
import { User } from "../modules/users/user.model";
import { ALLOWED_ORIGIN, registerAgent } from "./helpers/auth";
import { catBody, catPhotoId, daysFromNow, insertCat, LONG_DESCRIPTION } from "./helpers/cats";
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from "./helpers/testDatabase";

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  vi.mocked(deleteImage).mockClear();
});

type Agent = Awaited<ReturnType<typeof registerAgent>>["agent"];

function createCat(agent: Agent, body: object) {
  return agent.post("/api/v1/cats").set("Origin", ALLOWED_ORIGIN).send(body);
}
function patchCat(agent: Agent, id: string, body: object) {
  return agent.patch(`/api/v1/cats/${id}`).set("Origin", ALLOWED_ORIGIN).send(body);
}
function deleteCat(agent: Agent, id: string) {
  return agent.delete(`/api/v1/cats/${id}`).set("Origin", ALLOWED_ORIGIN);
}

describe("POST /cats", () => {
  it("creates a listing owned by the logged-in user, keeping photo order", async () => {
    const { agent, user } = await registerAgent();

    const response = await createCat(agent, catBody(user.id));

    expect(response.status).toBe(201);
    const cat = response.body.data;
    expect(cat).toMatchObject({
      name: "Milo",
      status: "available",
      urgencyActive: false,
      needsDecision: false,
      allowedActions: { edit: true, delete: true, reopen: false },
    });
    expect(cat.photos.map((photo: { publicId: string }) => photo.publicId)).toEqual([
      catPhotoId(user.id, "one"),
      catPhotoId(user.id, "two"),
    ]);
    const stored = await Cat.findById(cat.id).lean();
    expect(String(stored?.ownerId)).toBe(user.id);
    expect(stored?.acceptedApplicationId).toBeNull();
    expect(stored?.deletedAt).toBeNull();
  });

  it("requires a session", async () => {
    const response = await request(app).post("/api/v1/cats").set("Origin", ALLOWED_ORIGIN).send({});
    expect(response.status).toBe(401);
  });

  it("rejects server-controlled fields like ownerId and status", async () => {
    const { agent, user } = await registerAgent();
    const someoneElse = new Types.ObjectId().toString();

    const withOwner = await createCat(agent, catBody(user.id, { ownerId: someoneElse }));
    const withStatus = await createCat(agent, catBody(user.id, { status: "adopted" }));

    expect(withOwner.status).toBe(400);
    expect(withStatus.status).toBe(400);
    expect(await Cat.countDocuments()).toBe(0);
  });

  it("validates required fields", async () => {
    const { agent } = await registerAgent();

    const response = await createCat(agent, { name: "Milo" });

    expect(response.status).toBe(400);
    const paths = response.body.error.fields.map((field: { path: string }) => field.path);
    expect(paths).toEqual(
      expect.arrayContaining([
        "body.ageCategory",
        "body.breed",
        "body.gender",
        "body.description",
        "body.photos",
        "body.location",
        "body.health",
      ]),
    );
  });

  it("enforces 1–5 photos and no duplicates", async () => {
    const { agent, user } = await registerAgent();
    const photo = (n: number) => ({ publicId: catPhotoId(user.id, `p${n}`) });

    const none = await createCat(agent, catBody(user.id, { photos: [] }));
    const six = await createCat(agent, catBody(user.id, { photos: [1, 2, 3, 4, 5, 6].map(photo) }));
    const duplicate = await createCat(agent, catBody(user.id, { photos: [photo(1), photo(1)] }));
    const five = await createCat(agent, catBody(user.id, { photos: [1, 2, 3, 4, 5].map(photo) }));

    expect(none.status).toBe(400);
    expect(six.status).toBe(400);
    expect(duplicate.status).toBe(400);
    expect(five.status).toBe(201);
  });

  it("rejects photos uploaded by another user", async () => {
    const { agent, user } = await registerAgent();
    const other = new Types.ObjectId().toString();

    const response = await createCat(agent, catBody(user.id, { photos: [{ publicId: catPhotoId(other, "stolen") }] }));

    expect(response.status).toBe(400);
    expect(response.body.error.fields[0].path).toBe("body.photos.0");
  });

  it("validates age, description, personality and urgency limits", async () => {
    const { agent, user } = await registerAgent();

    const cases = [
      { age: { years: 26 } },
      { age: { months: 12 } },
      { description: "Too short." },
      { personality: ["grumpy"] },
      { urgency: { reason: "short", expiresAt: daysFromNow(5).toISOString() } },
      { urgency: { reason: "Owner is moving abroad soon", expiresAt: daysFromNow(-1).toISOString() } },
      { urgency: { reason: "Owner is moving abroad soon", expiresAt: daysFromNow(31).toISOString() } },
    ];

    for (const overrides of cases) {
      const response = await createCat(agent, catBody(user.id, overrides));
      expect(response.status, JSON.stringify(overrides)).toBe(400);
    }
  });

  it("accepts free-text breeds like Mixed or Unknown", async () => {
    const { agent, user } = await registerAgent();
    const response = await createCat(agent, catBody(user.id, { breed: "Unknown" }));
    expect(response.status).toBe(201);
  });
});

describe("PATCH /cats/:id", () => {
  it("lets the owner edit, removes cleared fields, and deletes photos that were taken off", async () => {
    const { agent, user } = await registerAgent();
    const created = (await createCat(agent, catBody(user.id, { specialCare: "Needs soft food" }))).body.data;

    const response = await patchCat(agent, created.id, {
      name: null,
      specialCare: "",
      breed: "Mixed",
      photos: [{ publicId: catPhotoId(user.id, "two") }, { publicId: catPhotoId(user.id, "three") }],
    });

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ name: null, specialCare: null, breed: "Mixed" });
    expect(response.body.data.photos.map((photo: { publicId: string }) => photo.publicId)).toEqual([
      catPhotoId(user.id, "two"),
      catPhotoId(user.id, "three"),
    ]);
    expect(deleteImage).toHaveBeenCalledTimes(1);
    expect(deleteImage).toHaveBeenCalledWith(catPhotoId(user.id, "one"));
  });

  it("forbids editing someone else's listing", async () => {
    const owner = await registerAgent();
    const stranger = await registerAgent();
    const cat = await insertCat(owner.user.id);

    const response = await patchCat(stranger.agent, String(cat._id), { breed: "Mixed" });

    expect(response.status).toBe(403);
  });

  it("returns 400 for an invalid id and 404 for an unknown one", async () => {
    const { agent } = await registerAgent();

    expect((await patchCat(agent, "not-an-id", { breed: "Mixed" })).status).toBe(400);
    expect((await patchCat(agent, new Types.ObjectId().toString(), { breed: "Mixed" })).status).toBe(404);
  });

  it("makes adopted listings read-only", async () => {
    const { agent, user } = await registerAgent();
    const cat = await insertCat(user.id, {
      status: "adopted",
      acceptedApplicationId: new Types.ObjectId(),
      adoptedAt: new Date(),
    });

    const response = await patchCat(agent, String(cat._id), { breed: "Mixed" });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("STATE_CHANGED");
    expect(response.body.error.details.allowedActions).toEqual({ edit: false, delete: false, reopen: false });
  });

  it("blocks edits while a reserved cat has an accepted arrangement", async () => {
    const { agent, user } = await registerAgent();
    const cat = await insertCat(user.id, { status: "reserved", acceptedApplicationId: new Types.ObjectId() });

    const response = await patchCat(agent, String(cat._id), { breed: "Mixed" });

    expect(response.status).toBe(409);
  });

  it("allows edits to a reserved cat whose arrangement was cancelled", async () => {
    const { agent, user } = await registerAgent();
    const cat = await insertCat(user.id, { status: "reserved", acceptedApplicationId: null });

    const response = await patchCat(agent, String(cat._id), { breed: "Mixed" });

    expect(response.status).toBe(200);
    expect(response.body.data.needsDecision).toBe(true);
  });
});

describe("DELETE /cats/:id", () => {
  it("soft-deletes: the listing disappears but the document stays", async () => {
    const { agent, user } = await registerAgent();
    const cat = await insertCat(user.id);

    const response = await deleteCat(agent, String(cat._id));

    expect(response.status).toBe(204);
    const stored = await Cat.findById(cat._id).lean();
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    expect((await request(app).get(`/api/v1/cats/${cat._id}`)).status).toBe(404);
    expect((await request(app).get("/api/v1/cats")).body.data.items).toHaveLength(0);
  });

  it("forbids deleting someone else's listing", async () => {
    const owner = await registerAgent();
    const stranger = await registerAgent();
    const cat = await insertCat(owner.user.id);

    expect((await deleteCat(stranger.agent, String(cat._id))).status).toBe(403);
    expect((await Cat.findById(cat._id).lean())?.deletedAt).toBeNull();
  });

  it("refuses to delete adopted cats or cats with an accepted arrangement", async () => {
    const { agent, user } = await registerAgent();
    const adopted = await insertCat(user.id, { status: "adopted", acceptedApplicationId: new Types.ObjectId() });
    const reserved = await insertCat(user.id, { status: "reserved", acceptedApplicationId: new Types.ObjectId() });

    expect((await deleteCat(agent, String(adopted._id))).status).toBe(409);
    expect((await deleteCat(agent, String(reserved._id))).status).toBe(409);
  });

  it("allows removing a reserved cat whose arrangement was cancelled", async () => {
    const { agent, user } = await registerAgent();
    const cat = await insertCat(user.id, { status: "reserved", acceptedApplicationId: null });

    expect((await deleteCat(agent, String(cat._id))).status).toBe(204);
  });
});

describe("GET /cats (search)", () => {
  it("shows only available cats by default; reserved on request; never adopted or deleted", async () => {
    const { user } = await registerAgent();
    await insertCat(user.id, { name: "Available" });
    await insertCat(user.id, { name: "Reserved", status: "reserved", acceptedApplicationId: new Types.ObjectId() });
    await insertCat(user.id, { name: "Adopted", status: "adopted", acceptedApplicationId: new Types.ObjectId() });
    await insertCat(user.id, { name: "Deleted", deletedAt: new Date() });

    const names = async (query: string) =>
      (await request(app).get(`/api/v1/cats${query}`)).body.data.items.map((cat: { name: string }) => cat.name).sort();

    expect(await names("")).toEqual(["Available"]);
    expect(await names("?includeReserved=true")).toEqual(["Available", "Reserved"]);
  });

  it("hides listings of suspended owners", async () => {
    const active = await registerAgent();
    const suspended = await registerAgent();
    await insertCat(active.user.id, { name: "Visible" });
    const hidden = await insertCat(suspended.user.id, { name: "Hidden" });
    await User.updateOne({ _id: suspended.user.id }, { status: "suspended" });

    const list = await request(app).get("/api/v1/cats");

    expect(list.body.data.items.map((cat: { name: string }) => cat.name)).toEqual(["Visible"]);
    expect((await request(app).get(`/api/v1/cats/${hidden._id}`)).status).toBe(404);
  });

  it("filters by state, city, breed, gender and age category (case-insensitive text)", async () => {
    const { user } = await registerAgent();
    await insertCat(user.id, { name: "A", breed: "Persian", gender: "female", ageCategory: "kitten" });
    await insertCat(user.id, { name: "B", breed: "Siamese", location: { state: "Kerala", city: "Kochi" } });

    const names = async (query: string) =>
      (await request(app).get(`/api/v1/cats?${query}`)).body.data.items.map((cat: { name: string }) => cat.name);

    expect(await names("state=Kerala")).toEqual(["B"]);
    expect(await names("city=kochi")).toEqual(["B"]);
    expect(await names("breed=persian")).toEqual(["A"]);
    expect(await names("gender=female&ageCategory=kitten")).toEqual(["A"]);
  });

  it("searches name, breed, city and description, treating regex characters literally", async () => {
    const { user } = await registerAgent();
    await insertCat(user.id, { name: "Pepper" });
    await insertCat(user.id, { name: "Salt", description: `${LONG_DESCRIPTION} Loves (tuna) treats.` });

    const names = async (q: string) =>
      (await request(app).get(`/api/v1/cats?q=${encodeURIComponent(q)}`)).body.data.items.map(
        (cat: { name: string }) => cat.name,
      );

    expect(await names("pepp")).toEqual(["Pepper"]);
    expect(await names("(tuna)")).toEqual(["Salt"]);
    expect(await names(".*")).toEqual([]);
  });

  it("paginates with safe defaults and limits", async () => {
    const { user } = await registerAgent();
    for (let i = 0; i < 5; i += 1) {
      await insertCat(user.id, { name: `Cat ${i}` });
    }

    const page2 = await request(app).get("/api/v1/cats?limit=2&page=2&sort=oldest");

    expect(page2.body.data.pagination).toEqual({ page: 2, limit: 2, total: 5, totalPages: 3 });
    expect(page2.body.data.items.map((cat: { name: string }) => cat.name)).toEqual(["Cat 2", "Cat 3"]);
    expect((await request(app).get("/api/v1/cats?limit=51")).status).toBe(400);
    expect((await request(app).get("/api/v1/cats?sort=random")).status).toBe(400);
    expect((await request(app).get("/api/v1/cats?unknown=1")).status).toBe(400);
  });

  it("never exposes owner identity or phone in results", async () => {
    const { user } = await registerAgent();
    await insertCat(user.id);

    const text = JSON.stringify((await request(app).get("/api/v1/cats")).body);

    expect(text).not.toContain(user.phone);
    expect(text).not.toContain("Ananya");
    expect(text).not.toContain("ownerId");
  });
});

describe("Urgency", () => {
  it("is active only while unexpired and available, and expired urgency is hidden", async () => {
    const { user } = await registerAgent();
    const urgent = { reason: "Owner is moving abroad soon", expiresAt: daysFromNow(3) };
    const expired = { reason: "Owner is moving abroad soon", expiresAt: daysFromNow(-1) };
    await insertCat(user.id, { name: "Urgent", urgency: urgent });
    await insertCat(user.id, { name: "Expired", urgency: expired });
    await insertCat(user.id, { name: "Normal" });

    const all = (await request(app).get("/api/v1/cats")).body.data.items;
    const byName = Object.fromEntries(all.map((cat: { name: string }) => [cat.name, cat]));
    expect(byName.Urgent.urgencyActive).toBe(true);
    expect(byName.Urgent.urgency.reason).toBe(urgent.reason);
    expect(byName.Expired.urgencyActive).toBe(false);
    expect(byName.Expired.urgency).toBeNull();

    const urgentOnly = (await request(app).get("/api/v1/cats?urgent=true")).body.data.items;
    expect(urgentOnly.map((cat: { name: string }) => cat.name)).toEqual(["Urgent"]);
  });

  it("switches off while reserved and comes back automatically if reopened before expiry", async () => {
    const { user } = await registerAgent();
    const cat = await insertCat(user.id, {
      status: "reserved",
      acceptedApplicationId: null,
      urgency: { reason: "Owner is moving abroad soon", expiresAt: daysFromNow(3) },
    });

    const whileReserved = await request(app).get(`/api/v1/cats/${cat._id}`);
    expect(whileReserved.body.data.urgencyActive).toBe(false);

    await Cat.updateOne({ _id: cat._id }, { status: "available" });
    const afterReopen = await request(app).get(`/api/v1/cats/${cat._id}`);
    expect(afterReopen.body.data.urgencyActive).toBe(true);
  });

  it("sorts active urgent cats first, soonest deadline first", async () => {
    const { user } = await registerAgent();
    const reason = "Owner is moving abroad soon";
    await insertCat(user.id, { name: "Later", urgency: { reason, expiresAt: daysFromNow(10) } });
    await insertCat(user.id, { name: "Normal" });
    await insertCat(user.id, { name: "Soon", urgency: { reason, expiresAt: daysFromNow(1) } });

    const items = (await request(app).get("/api/v1/cats?sort=urgent")).body.data.items;

    expect(items.map((cat: { name: string }) => cat.name)).toEqual(["Soon", "Later", "Normal"]);
  });
});

describe("GET /cats/:id", () => {
  it("returns public details with the owner's public profile only", async () => {
    const owner = await registerAgent({ fullName: "Ananya Kumar" });
    const cat = await insertCat(owner.user.id);
    await insertCat(owner.user.id, { status: "adopted", acceptedApplicationId: new Types.ObjectId() });

    const response = await request(app).get(`/api/v1/cats/${cat._id}`);

    expect(response.status).toBe(200);
    expect(response.body.data.owner).toEqual({
      displayName: "Ananya K.",
      photo: null,
      location: { city: "Erode", state: "Tamil Nadu" },
      memberSince: expect.any(String),
      completedRehomings: 1,
      bio: null,
    });
    expect(response.body.data.isOwner).toBe(false);
    expect(response.body.data).not.toHaveProperty("allowedActions");
    const text = JSON.stringify(response.body);
    expect(text).not.toContain(owner.user.phone);
    expect(text).not.toContain("Kumar");
  });

  it("tells the owner they own it", async () => {
    const { agent, user } = await registerAgent();
    const cat = await insertCat(user.id);

    const response = await agent.get(`/api/v1/cats/${cat._id}`);

    expect(response.body.data.isOwner).toBe(true);
    expect(response.body.data.allowedActions).toEqual({ edit: true, delete: true, reopen: false });
  });

  it("hides adopted cats from everyone except the owner", async () => {
    const owner = await registerAgent();
    const stranger = await registerAgent();
    const cat = await insertCat(owner.user.id, { status: "adopted", acceptedApplicationId: new Types.ObjectId() });

    expect((await request(app).get(`/api/v1/cats/${cat._id}`)).status).toBe(404);
    expect((await stranger.agent.get(`/api/v1/cats/${cat._id}`)).status).toBe(404);
    expect((await owner.agent.get(`/api/v1/cats/${cat._id}`)).status).toBe(200);
  });
});

describe("GET /cats/:id/similar", () => {
  it("ranks by same state, then age category, then breed, then newest; max 4; available only", async () => {
    const { user } = await registerAgent();
    const other = { state: "Kerala", city: "Kochi" };
    const base = await insertCat(user.id, { name: "Base", ageCategory: "adult", breed: "Persian" });

    await insertCat(user.id, { name: "OtherState", location: other, ageCategory: "adult", breed: "Persian" });
    await insertCat(user.id, { name: "StateOnly", ageCategory: "kitten", breed: "Siamese" });
    await insertCat(user.id, { name: "StateAge", ageCategory: "adult", breed: "Siamese" });
    await insertCat(user.id, { name: "StateAgeBreed", ageCategory: "adult", breed: "persian" });
    await insertCat(user.id, { name: "StateOnlyNewer", ageCategory: "senior", breed: "Siamese" });
    await insertCat(user.id, { name: "Reserved", status: "reserved", acceptedApplicationId: new Types.ObjectId() });
    await insertCat(user.id, { name: "Deleted", deletedAt: new Date() });

    const response = await request(app).get(`/api/v1/cats/${base._id}/similar`);

    expect(response.body.data.map((cat: { name: string }) => cat.name)).toEqual([
      "StateAgeBreed",
      "StateAge",
      "StateOnlyNewer",
      "StateOnly",
    ]);
  });
});

describe("GET /users/me/cats", () => {
  it("lists my listings in every status except deleted, with owner actions", async () => {
    const me = await registerAgent();
    const someoneElse = await registerAgent();
    await insertCat(me.user.id, { name: "Available" });
    await insertCat(me.user.id, { name: "Decision", status: "reserved", acceptedApplicationId: null });
    await insertCat(me.user.id, { name: "Adopted", status: "adopted", acceptedApplicationId: new Types.ObjectId() });
    await insertCat(me.user.id, { name: "Deleted", deletedAt: new Date() });
    await insertCat(someoneElse.user.id, { name: "NotMine" });

    const response = await me.agent.get("/api/v1/users/me/cats");

    expect(response.status).toBe(200);
    const byName = Object.fromEntries(
      response.body.data.items.map((cat: { name: string }) => [cat.name, cat]),
    );
    expect(Object.keys(byName).sort()).toEqual(["Adopted", "Available", "Decision"]);
    expect(byName.Decision.needsDecision).toBe(true);
    expect(byName.Decision.allowedActions).toEqual({ edit: true, delete: true, reopen: true });
    expect(byName.Adopted.allowedActions).toEqual({ edit: false, delete: false, reopen: false });
  });
});
