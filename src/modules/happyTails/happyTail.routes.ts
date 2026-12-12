import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { writeRateLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateRequest";
import * as happyTailController from "./happyTail.controller";
import { happyTailCatParamsSchema, listHappyTailsQuerySchema, publishHappyTailSchema } from "./happyTail.validation";

// Mounted at /api/v1/cats/:id/happy-tail (owner only). mergeParams gives access to :id.
export const catHappyTailRouter = Router({ mergeParams: true });

catHappyTailRouter.put(
  "/",
  authenticate,
  writeRateLimiter,
  validateRequest({ params: happyTailCatParamsSchema, body: publishHappyTailSchema }),
  happyTailController.publish,
);

catHappyTailRouter.delete(
  "/",
  authenticate,
  writeRateLimiter,
  validateRequest({ params: happyTailCatParamsSchema }),
  happyTailController.unpublish,
);

// Mounted at /api/v1/happy-tails (public).
export const happyTailsRouter = Router();

happyTailsRouter.get("/", validateRequest({ query: listHappyTailsQuerySchema }), happyTailController.listPublished);
