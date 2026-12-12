import { Types } from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../app";
import { Cat } from "../modules/cats/cat.model";
import { Favourite } from "../modules/favourites/favourite.model";
import { User } from "../modules/users/user.model";
import { ALLOWED_ORIGIN, registerAgent } from "./helpers/auth";
import { insertCat } from "./helpers/cats";
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from "./helpers/testDatabase";

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(clearTestDatabase);

type Agent = Awaited<ReturnType<typeof registerAgent>>["agent"];

const save = (agent: Agent, catId: string) =>
  agent.put(`/api/v1/users/me/favourites/${catId}`).set("Origin", ALLOWED_ORIGIN);
const unsave = (agent: Agent, catId: string) =>
  agent.delete(`/api/v1/users/me/favourites/${catId}`).set("Origin", ALLOWED_ORIGIN);
const list = async (agent: Agent) => (await agent.get("/api/v1/users/me/favourites")).body.data;

async function ownerWithCat(overrides: Record<string, unknown> = {}) {
  const owner = await registerAgent();
  const cat = await insertCat(owner.user.id, overrides);
  return { owner, catId: String(cat._id) };
}

describe("PUT /users/me/favourites/:catId", () => {
  it("saves a cat; saving again is harmless (idempotent)", async () => {
    const { catId } = await ownerWithCat();
    const { agent, user } = await registerAgent();

    const first = await save(agent, catId);
    const second = await save(agent, catId);

    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ catId, isSaved: true });
    expect(second.body.data).toEqual({ catId, isSaved: true });
    expect(await Favourite.countDocuments({ userId: user.id, catId })).toBe(1);
  });

  it("handles simultaneous saves without creating duplicates", async () => {
    const { catId } = await ownerWithCat();
    const { agent, user } = await registerAgent();

    const results = await Promise.all([save(agent, catId), save(agent, catId), save(agent, catId)]);

    expect(results.map((result) => result.status)).toEqual([200, 200, 200]);
    expect(await Favourite.countDocuments({ userId: user.id, catId })).toBe(1);
  });

  it("blocks saving your own cat", async () => {
    const { owner, catId } = await ownerWithCat();
    expect((await save(owner.agent, catId)).status).toBe(403);
  });

  it("allows saving reserved cats but not deleted, adopted, suspended-owner or unknown ones", async () => {
    const { agent } = await registerAgent();
    const reserved = await ownerWithCat({ status: "reserved", acceptedApplicationId: new Types.ObjectId() });
    const deleted = await ownerWithCat({ deletedAt: new Date() });
    const adopted = await ownerWithCat({ status: "adopted", acceptedApplicationId: new Types.ObjectId() });
    const suspended = await ownerWithCat();
    await User.updateOne({ _id: suspended.owner.user.id }, { status: "suspended" });

    expect((await save(agent, reserved.catId)).status).toBe(200);
    expect((await save(agent, deleted.catId)).status).toBe(404);
    expect((await save(agent, adopted.catId)).status).toBe(404);
    expect((await save(agent, suspended.catId)).status).toBe(404);
    expect((await save(agent, new Types.ObjectId().toString())).status).toBe(404);
    expect((await save(agent, "not-an-id")).status).toBe(400);
  });

  it("requires a session and the Origin check", async () => {
    const { catId } = await ownerWithCat();
    const { agent } = await registerAgent();

    expect((await request(app).put(`/api/v1/users/me/favourites/${catId}`).set("Origin", ALLOWED_ORIGIN)).status).toBe(
      401,
    );
    expect((await agent.put(`/api/v1/users/me/favourites/${catId}`)).status).toBe(403);
  });
});

describe("DELETE /users/me/favourites/:catId", () => {
  it("removes a saved cat; removing again still returns 204", async () => {
    const { catId } = await ownerWithCat();
    const { agent, user } = await registerAgent();
    await save(agent, catId);

    expect((await unsave(agent, catId)).status).toBe(204);
    expect((await unsave(agent, catId)).status).toBe(204);
    expect(await Favourite.countDocuments({ userId: user.id })).toBe(0);
  });

  it("can remove a cat that has since been deleted or adopted", async () => {
    const { catId } = await ownerWithCat();
    const { agent, user } = await registerAgent();
    await save(agent, catId);
    await Cat.updateOne({ _id: catId }, { deletedAt: new Date() });

    expect((await unsave(agent, catId)).status).toBe(204);
    expect(await Favourite.countDocuments({ userId: user.id })).toBe(0);
  });

  it("only removes the current user's favourite", async () => {
    const { catId } = await ownerWithCat();
    const first = await registerAgent();
    const second = await registerAgent();
    await save(first.agent, catId);
    await save(second.agent, catId);

    await unsave(first.agent, catId);

    expect(await Favourite.countDocuments({ userId: second.user.id, catId })).toBe(1);
  });
});

describe("GET /users/me/favourites", () => {
  it("lists saved cats newest first with their current availability", async () => {
    const { agent } = await registerAgent();
    const available = await ownerWithCat({ name: "Available" });
    const reserved = await ownerWithCat({ name: "Reserved" });
    const adopted = await ownerWithCat({ name: "Adopted" });
    const deleted = await ownerWithCat({ name: "Deleted" });
    const suspended = await ownerWithCat({ name: "Suspended" });

    for (const { catId } of [available, reserved, adopted, deleted, suspended]) {
      expect((await save(agent, catId)).status).toBe(200);
    }
    // Things change after saving.
    await Cat.updateOne({ _id: reserved.catId }, { status: "reserved", acceptedApplicationId: new Types.ObjectId() });
    await Cat.updateOne({ _id: adopted.catId }, { status: "adopted", acceptedApplicationId: new Types.ObjectId() });
    await Cat.updateOne({ _id: deleted.catId }, { deletedAt: new Date() });
    await User.updateOne({ _id: suspended.owner.user.id }, { status: "suspended" });

    const data = await list(agent);

    expect(data.pagination).toMatchObject({ page: 1, total: 5 });
    expect(
      data.items.map((item: { cat: { name: string }; availability: string }) => [item.cat.name, item.availability]),
    ).toEqual([
      ["Suspended", "removed"],
      ["Deleted", "removed"],
      ["Adopted", "adopted"],
      ["Reserved", "reserved"],
      ["Available", "available"],
    ]);
  });

  it("shows only the current user's favourites, with no owner details", async () => {
    const { owner, catId } = await ownerWithCat();
    const me = await registerAgent();
    const someoneElse = await registerAgent();
    await save(someoneElse.agent, catId);

    expect((await list(me.agent)).items).toEqual([]);
    const text = JSON.stringify(await list(someoneElse.agent));
    expect(text).not.toContain(owner.user.phone);
    expect(text).not.toContain("Ananya");
  });
});

describe("isSaved on cat details", () => {
  it("is true only for the user who saved the cat", async () => {
    const { owner, catId } = await ownerWithCat();
    const saver = await registerAgent();
    const other = await registerAgent();
    await save(saver.agent, catId);

    expect((await saver.agent.get(`/api/v1/cats/${catId}`)).body.data.isSaved).toBe(true);
    expect((await other.agent.get(`/api/v1/cats/${catId}`)).body.data.isSaved).toBe(false);
    expect((await owner.agent.get(`/api/v1/cats/${catId}`)).body.data.isSaved).toBe(false);
    expect((await request(app).get(`/api/v1/cats/${catId}`)).body.data.isSaved).toBe(false);

    await unsave(saver.agent, catId);
    expect((await saver.agent.get(`/api/v1/cats/${catId}`)).body.data.isSaved).toBe(false);
  });
});
