import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { connectDatabase, disconnectDatabase } from "../../config/database";

/**
 * Each test file gets its own temporary in-memory MongoDB replica set
 * (a replica set, so transactions work exactly like on Atlas).
 * Nothing ever touches the development or production database.
 */

let replicaSet: MongoMemoryReplSet | undefined;

export async function startTestDatabase(): Promise<void> {
  // launchTimeout: allow a slow first start (e.g. antivirus scanning the MongoDB binary).
  replicaSet = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    instanceOpts: [{ launchTimeout: 60_000 }],
  });
  await connectDatabase(replicaSet.getUri("pawhome-test"));
  // Build unique indexes before tests rely on them (e.g. duplicate phone numbers).
  await mongoose.connection.syncIndexes();
}

export async function stopTestDatabase(): Promise<void> {
  await disconnectDatabase();
  await replicaSet?.stop();
}

/** Empties every collection but keeps indexes. */
export async function clearTestDatabase(): Promise<void> {
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}
