import mongoose from "mongoose";
import { logger } from "./logger";

// Ignore filter fields that are not in a schema instead of letting them through.
mongoose.set("strictQuery", true);

/**
 * Connects to MongoDB and checks that the deployment supports transactions.
 *
 * The adoption workflow (accepting an application, completing an adoption)
 * changes several documents at once and must use transactions. Transactions only
 * work on a replica set or a sharded cluster (MongoDB Atlas is always one of these),
 * never on a standalone server. We check this at startup and refuse to run,
 * rather than silently doing unsafe multi-document writes later.
 */
export async function connectDatabase(uri: string): Promise<void> {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error("MongoDB connection opened without a database handle");
  }

  const hello = await db.admin().command({ hello: 1 });
  const isReplicaSet = typeof hello.setName === "string";
  const isShardedCluster = hello.msg === "isdbgrid";

  if (!isReplicaSet && !isShardedCluster) {
    await mongoose.disconnect();
    throw new Error(
      "MongoDB is running as a standalone server, which does not support transactions. " +
        "Use MongoDB Atlas or a replica-set deployment (see README: Database setup).",
    );
  }

  logger.info({ database: db.databaseName }, "Connected to MongoDB (transactions supported)");
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}
