import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import * as dashboardController from "./dashboard.controller";

// Mounted at /api/v1/users/me/dashboard.
export const dashboardRouter = Router();

dashboardRouter.get("/", authenticate, dashboardController.getDashboard);
