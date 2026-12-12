import mongoose, { type ClientSession } from "mongoose";

/**
 * Runs `work` inside a MongoDB transaction: either every write in it is saved, or none is.
 *
 * Pass the `session` to every query inside (e.g. `{ session }`), otherwise that query
 * runs outside the transaction.
 *
 * If two transactions change the same document at the same time, MongoDB aborts one
 * with a temporary "write conflict"; Mongoose then runs `work` again from the start,
 * so it sees the other transaction's result. Any other error aborts the transaction
 * and is re-thrown.
 *
 * Transactions require a replica set (Atlas always is one); config/database.ts refuses
 * to start on a standalone server, so this never silently runs without a transaction.
 */
export function runInTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(work);
}
