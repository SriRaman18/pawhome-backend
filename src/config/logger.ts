import pino from "pino";
import { env } from "./env";

/**
 * Structured (JSON) logger. In development the output is made human-readable
 * with pino-pretty; in production it stays JSON so a log service can search it.
 * Logging is silenced during tests to keep test output clean.
 */
export const logger = pino({
  level: env.isTest ? "silent" : env.LOG_LEVEL,
  // Never write session cookies or passwords to the logs.
  redact: {
    paths: [
      "req.headers.cookie",
      "req.headers.authorization",
      'res.headers["set-cookie"]',
      "*.password",
      "*.currentPassword",
      "*.newPassword",
    ],
    censor: "[REDACTED]",
  },
  transport:
    env.NODE_ENV === "development"
      ? { target: "pino-pretty", options: { colorize: true, translateTime: "SYS:standard" } }
      : undefined,
});
