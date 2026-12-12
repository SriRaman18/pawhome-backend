import { config as loadDotenv } from "dotenv";
import { z } from "zod";

loadDotenv({ quiet: true });

/**
 * Every environment variable the app uses is read and validated here, once,
 * at startup. If something required is missing or malformed the process stops
 * immediately with a clear message, instead of failing later in a confusing way.
 * The rest of the code imports `env` instead of reading `process.env` directly.
 */

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(5000),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),

  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),

  // Signs session tokens. 32+ characters keeps it hard to guess.
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),

  // bcrypt cost factor: each +1 doubles the time to hash. 12 is a good production value;
  // tests use a low value so they run fast.
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

  // Requests per minute: per IP on /auth routes, per logged-in user on write routes.
  RATE_LIMIT_AUTH_PER_MINUTE: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_WRITE_PER_MINUTE: z.coerce.number().int().positive().default(60),

  // Comma-separated list of exact frontend origins, e.g. "https://pawhome.in,https://www.pawhome.in".
  CORS_ORIGINS: z.string().optional(),

  // ".pawhome.in" in production. Leave unset in development.
  COOKIE_DOMAIN: z.string().optional(),

  // Number of reverse proxies in front of the app (1 behind a typical host/load balancer).
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  // Cloudinary image hosting (signed direct uploads from the browser).
  CLOUDINARY_CLOUD_NAME: z.string().min(1, "CLOUDINARY_CLOUD_NAME is required"),
  CLOUDINARY_API_KEY: z.string().min(1, "CLOUDINARY_API_KEY is required"),
  CLOUDINARY_API_SECRET: z.string().min(1, "CLOUDINARY_API_SECRET is required"),

  // Swagger UI at /api/docs. Default: on in development and test, off in production.
  ENABLE_API_DOCS: z.enum(["true", "false"]).optional(),
});

/** Validates a set of environment values. Exported so tests can check production rules. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env) {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }

  const values = result.data;
  const isProduction = values.NODE_ENV === "production";

  const corsOrigins = (values.CORS_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  // Extra safety checks for production: mistakes here would break logins or weaken security silently.
  if (isProduction) {
    const problems: string[] = [];
    if (!values.CORS_ORIGINS) {
      problems.push("CORS_ORIGINS is required in production");
    }
    if (corsOrigins.some((origin) => !origin.startsWith("https://"))) {
      problems.push("CORS_ORIGINS must use https:// in production");
    }
    if (!values.COOKIE_DOMAIN) {
      problems.push("COOKIE_DOMAIN is required in production (e.g. .pawhome.in)");
    }
    if (values.JWT_SECRET.startsWith("replace_with")) {
      problems.push("JWT_SECRET is still the placeholder from .env.example");
    }
    if (problems.length > 0) {
      throw new Error(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
    }
  }

  const apiDocsEnabled = values.ENABLE_API_DOCS ? values.ENABLE_API_DOCS === "true" : !isProduction;

  // Origins allowed to send writes (the CSRF check). In development the Swagger UI page
  // is served by the API itself, so its "Try it out" requests come from the API's own origin.
  const writeOrigins =
    apiDocsEnabled && !isProduction
      ? [...corsOrigins, `http://localhost:${values.PORT}`, `http://127.0.0.1:${values.PORT}`]
      : corsOrigins;

  return {
    ...values,
    isProduction,
    apiDocsEnabled,
    writeOrigins,
    isTest: values.NODE_ENV === "test",
    corsOrigins,
    COOKIE_DOMAIN: values.COOKIE_DOMAIN || undefined,
  };
}

export const env = loadEnv();
