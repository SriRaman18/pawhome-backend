import { Router } from "express";
import { authenticate } from "../../middleware/authenticate";
import { writeRateLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateRequest";
import * as uploadController from "./upload.controller";
import { uploadSignatureSchema } from "./upload.validation";

// Mounted at /api/v1/uploads.
export const uploadRouter = Router();

uploadRouter.post(
  "/signature",
  authenticate,
  writeRateLimiter,
  validateRequest({ body: uploadSignatureSchema }),
  uploadController.createSignature,
);
