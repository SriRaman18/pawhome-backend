import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { writeRateLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateRequest";
import * as userController from "./user.controller";
import { changePasswordSchema, updateProfileSchema } from "./user.validation";

// Mounted at /api/v1/users. Every route here requires a logged-in user.
// (The Origin/CSRF check already ran globally in app.ts, before authentication.)
export const userRouter = Router();

userRouter.get("/me", authenticate, userController.getMe);

userRouter.patch(
  "/me",
  authenticate,
  writeRateLimiter,
  validateRequest({ body: updateProfileSchema }),
  userController.updateMe,
);

userRouter.delete("/me/photo", authenticate, writeRateLimiter, userController.deleteMyPhoto);

userRouter.patch(
  "/me/password",
  authenticate,
  writeRateLimiter,
  validateRequest({ body: changePasswordSchema }),
  userController.changeMyPassword,
);
