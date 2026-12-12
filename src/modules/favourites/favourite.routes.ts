import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { writeRateLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateRequest";
import * as favouriteController from "./favourite.controller";
import { favouriteParamsSchema, listFavouritesQuerySchema } from "./favourite.validation";

// Mounted at /api/v1/users/me/favourites. All routes require a logged-in user.
export const favouriteRouter = Router();

favouriteRouter.get("/", authenticate, validateRequest({ query: listFavouritesQuerySchema }), favouriteController.list);

// PUT (not POST): "make sure this cat is saved". Repeating it changes nothing.
favouriteRouter.put(
  "/:catId",
  authenticate,
  writeRateLimiter,
  validateRequest({ params: favouriteParamsSchema }),
  favouriteController.add,
);

favouriteRouter.delete(
  "/:catId",
  authenticate,
  writeRateLimiter,
  validateRequest({ params: favouriteParamsSchema }),
  favouriteController.remove,
);
