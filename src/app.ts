import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import { env } from "./config/env";
import { logger } from "./config/logger";
import { errorHandler } from "./middleware/errorHandler";
import { notFound } from "./middleware/notFound";
import { validateOrigin } from "./middleware/validateOrigin";
import { createDocsRouter } from "./docs/docs.routes";
import {
  applicationRouter,
  catApplicationsRouter,
  myApplicationsRouter,
} from "./modules/applications/application.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { catRouter, myCatsRouter } from "./modules/cats/cat.routes";
import { dashboardRouter } from "./modules/dashboard/dashboard.routes";
import { favouriteRouter } from "./modules/favourites/favourite.routes";
import { catHappyTailRouter, happyTailsRouter } from "./modules/happyTails/happyTail.routes";
import { healthRouter } from "./modules/health/health.routes";
import { statsRouter } from "./modules/stats/stats.routes";
import { uploadRouter } from "./modules/uploads/upload.routes";
import { userRouter } from "./modules/users/user.routes";

/**
 * Builds the Express application. The order of middleware matters:
 * each request passes through them top to bottom.
 */
export const app = express();

// Behind a reverse proxy (production host), trust its X-Forwarded-* headers so
// req.ip and secure cookies work correctly. 0 = no proxy (local development).
app.set("trust proxy", env.TRUST_PROXY);

// 1. Security headers.
app.use(helmet());

// 2. Request logging: one short line per request (method, URL, status, duration).
app.use(
  pinoHttp({
    logger,
    serializers: {
      req: (req: { id: unknown; method: string; url: string }) => ({
        id: req.id,
        method: req.method,
        url: req.url,
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
  }),
);

// 3. CORS: only our frontend origins may call the API from a browser, with cookies.
app.use(
  cors({
    origin(origin, callback) {
      // Requests without an Origin header (same-origin, curl, health checks) are not CORS requests.
      callback(null, !origin || env.corsOrigins.includes(origin));
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE"],
    allowedHeaders: ["Content-Type"],
  }),
);

// 4. CSRF protection: Origin/Referer + JSON-only check on every write, before any auth.
app.use(validateOrigin);

// 5. Parse JSON bodies (small limit: we never receive files, only JSON) and cookies.
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

// 6. API routes.
app.use("/api/v1/health", healthRouter);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/users/me/cats", myCatsRouter);
app.use("/api/v1/users/me/applications", myApplicationsRouter);
app.use("/api/v1/users/me/dashboard", dashboardRouter);
app.use("/api/v1/users/me/favourites", favouriteRouter);
app.use("/api/v1/users", userRouter);
app.use("/api/v1/cats/:id/applications", catApplicationsRouter);
app.use("/api/v1/cats/:id/happy-tail", catHappyTailRouter);
app.use("/api/v1/cats", catRouter);
app.use("/api/v1/applications", applicationRouter);
app.use("/api/v1/happy-tails", happyTailsRouter);
app.use("/api/v1/stats", statsRouter);
app.use("/api/v1/uploads", uploadRouter);

// 7. API docs (Swagger UI), unless turned off. See src/docs.
if (env.apiDocsEnabled) {
  app.use("/api/docs", createDocsRouter());
}

// 8. Unknown routes, then the central error handler (always last).
app.use(notFound);
app.use(errorHandler);
