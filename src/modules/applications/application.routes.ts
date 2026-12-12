import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { writeRateLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateRequest";
import { catIdParamsSchema } from "../cats/cat.validation";
import * as applicationController from "./application.controller";
import { applicationIdParamsSchema, applySchema, myApplicationsQuerySchema } from "./application.validation";

// Every application route requires a logged-in user.

// Mounted at /api/v1/applications.
export const applicationRouter = Router();

applicationRouter.get(
  "/:id",
  authenticate,
  validateRequest({ params: applicationIdParamsSchema }),
  applicationController.getOne,
);

// Dedicated lifecycle endpoints (no generic "status" update exists). They take no body.
const transitions = {
  accept: applicationController.accept,
  reject: applicationController.reject,
  withdraw: applicationController.withdraw,
  cancel: applicationController.cancel,
  "confirm-handover": applicationController.confirmHandover,
  "confirm-receipt": applicationController.confirmReceipt,
};

for (const [action, handler] of Object.entries(transitions)) {
  applicationRouter.post(
    `/:id/${action}`,
    authenticate,
    writeRateLimiter,
    validateRequest({ params: applicationIdParamsSchema }),
    handler,
  );
}

// Mounted at /api/v1/cats/:id/applications. mergeParams gives access to the cat's :id.
export const catApplicationsRouter = Router({ mergeParams: true });

catApplicationsRouter.post(
  "/",
  authenticate,
  writeRateLimiter,
  validateRequest({ params: catIdParamsSchema, body: applySchema }),
  applicationController.apply,
);

catApplicationsRouter.get(
  "/",
  authenticate,
  validateRequest({ params: catIdParamsSchema }),
  applicationController.listForCat,
);

// Mounted at /api/v1/users/me/applications.
export const myApplicationsRouter = Router();

myApplicationsRouter.get(
  "/",
  authenticate,
  validateRequest({ query: myApplicationsQuerySchema }),
  applicationController.listMine,
);
