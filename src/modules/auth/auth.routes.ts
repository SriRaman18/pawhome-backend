import { Router } from "express";
import { authRateLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateRequest";
import * as authController from "./auth.controller";
import { loginSchema, registerSchema } from "./auth.validation";

// Mounted at /api/v1/auth. All routes here share the per-IP auth rate limit.
export const authRouter = Router();

authRouter.use(authRateLimiter);

authRouter.post("/register", validateRequest({ body: registerSchema }), authController.register);
authRouter.post("/login", validateRequest({ body: loginSchema }), authController.login);

// Logout needs no session check: clearing a cookie is always safe.
authRouter.post("/logout", authController.logout);
