import { Router } from "express";
import { authenticate, optionalAuthenticate } from "../../middleware/authenticate";
import { writeRateLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateRequest";
import * as catController from "./cat.controller";
import {
  catIdParamsSchema,
  createCatSchema,
  listCatsQuerySchema,
  paginationQuerySchema,
  updateCatSchema,
} from "./cat.validation";

// Mounted at /api/v1/cats.
export const catRouter = Router();

catRouter.get("/", validateRequest({ query: listCatsQuerySchema }), catController.listCats);

catRouter.post(
  "/",
  authenticate,
  writeRateLimiter,
  validateRequest({ body: createCatSchema }),
  catController.createCat,
);

// Public, but personalised (isOwner) when a session cookie is present.
catRouter.get("/:id", optionalAuthenticate, validateRequest({ params: catIdParamsSchema }), catController.getCat);

catRouter.patch(
  "/:id",
  authenticate,
  writeRateLimiter,
  validateRequest({ params: catIdParamsSchema, body: updateCatSchema }),
  catController.updateCat,
);

catRouter.delete(
  "/:id",
  authenticate,
  writeRateLimiter,
  validateRequest({ params: catIdParamsSchema }),
  catController.deleteCat,
);

// "Needs your decision" → Option A. (Option B, remove, is DELETE /cats/:id.)
catRouter.post(
  "/:id/reopen",
  authenticate,
  writeRateLimiter,
  validateRequest({ params: catIdParamsSchema }),
  catController.reopenCat,
);

catRouter.get("/:id/similar", validateRequest({ params: catIdParamsSchema }), catController.getSimilarCats);

// Mounted at /api/v1/users/me/cats: the logged-in user's own listings.
export const myCatsRouter = Router();

myCatsRouter.get("/", authenticate, validateRequest({ query: paginationQuerySchema }), catController.listMyCats);
