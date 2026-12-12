import { z } from "zod";
import { fullNameSchema, locationSchema, passwordSchema } from "../../utils/commonSchemas";
import { uploadedImageSchema } from "../uploads/upload.validation";

/**
 * Profile update: only fullName, location, bio and photo can change here.
 * Phone, password, status and other protected fields are rejected by `.strict()`.
 *
 * photo: { publicId } of an image the user uploaded with an "avatar" signature.
 * To remove the photo, use DELETE /users/me/photo.
 */
export const updateProfileSchema = z
  .object({
    fullName: fullNameSchema.optional(),
    location: locationSchema.optional(),
    // An empty string clears the bio.
    bio: z.string().trim().max(280, "Bio must be at most 280 characters").optional(),
    photo: uploadedImageSchema.optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, "Provide at least one field to update");

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(64),
    newPassword: passwordSchema,
  })
  .strict()
  .refine((body) => body.currentPassword !== body.newPassword, {
    message: "New password must be different from the current password",
    path: ["newPassword"],
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
