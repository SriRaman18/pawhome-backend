import { Router } from "express";
import * as statsController from "./stats.controller";

// Mounted at /api/v1/stats (public).
export const statsRouter = Router();

statsRouter.get("/", statsController.getStats);
