import { MongoMemoryReplSet, MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../app";
import { connectDatabase, disconnectDatabase } from "../config/database";

describe("Database connection", () => {
  let replicaSet: MongoMemoryReplSet;
  let standalone: MongoMemoryServer;

  beforeAll(async () => {
    // Same 60 s start-up allowance as helpers/testDatabase.ts (the default 10 s is too short when the machine is busy).
    replicaSet = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 60_000 }] });
    standalone = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
  });

  afterAll(async () => {
    await disconnectDatabase();
    await replicaSet?.stop();
    await standalone?.stop();
  });

  it("refuses a standalone MongoDB server because it cannot run transactions", async () => {
    await expect(connectDatabase(standalone.getUri())).rejects.toThrow(/does not support transactions/);
  });

  it("connects to a replica set and reports healthy", async () => {
    await connectDatabase(replicaSet.getUri());

    const response = await request(app).get("/api/v1/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ data: { status: "ok", database: "connected" } });
  });
});
