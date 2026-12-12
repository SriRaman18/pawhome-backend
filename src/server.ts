import { app } from "./app";
import { connectDatabase, disconnectDatabase } from "./config/database";
import { env } from "./config/env";
import { logger } from "./config/logger";

/**
 * Entry point: connect to the database first, then start accepting requests.
 * If the database is unreachable or does not support transactions, the server
 * does not start.
 */
async function start(): Promise<void> {
  await connectDatabase(env.MONGODB_URI);

  const server = app.listen(env.PORT, () => {
    logger.info(`PawHome API listening on http://localhost:${env.PORT}`);
    if (env.apiDocsEnabled) {
      logger.info(`API docs: http://localhost:${env.PORT}/api/docs`);
    }
  });

  // Finish in-flight requests and close the database connection on shutdown.
  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

// Errors outside any request (e.g. a forgotten await) are logged instead of disappearing.
process.on("unhandledRejection", (reason: unknown) => {
  logger.error({ err: reason }, "Unhandled promise rejection");
});

// After an uncaught exception the process may be in an unknown state: log it and exit,
// so the hosting platform restarts a clean process.
process.on("uncaughtException", (error: Error) => {
  logger.fatal({ err: error }, "Uncaught exception, shutting down");
  process.exit(1);
});

start().catch((error: unknown) => {
  logger.fatal({ err: error }, "Server failed to start");
  process.exit(1);
});
