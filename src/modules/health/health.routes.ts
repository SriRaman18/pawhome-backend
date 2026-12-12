import { Router } from "express";
import { isDatabaseConnected } from "../../config/database";
import { ApiError } from "../../utils/ApiError";
import { sendData } from "../../utils/ApiResponse";

/**
 * GET /api/v1/health — lets a hosting platform or uptime monitor check that the
 * server is running and connected to the database. It has no business logic,
 * so the handler lives here instead of in separate controller/service files.
 */
export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  if (!isDatabaseConnected()) {
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "Database is not connected");
  }
  sendData(res, 200, { status: "ok", database: "connected" });
});
