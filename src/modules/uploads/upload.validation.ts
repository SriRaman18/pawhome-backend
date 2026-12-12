import { z } from "zod";

export const uploadSignatureSchema = z
  .object({
    purpose: z.enum(["cat", "avatar"], { message: "purpose must be 'cat' or 'avatar'" }),
  })
  .strict();

export type UploadSignatureInput = z.infer<typeof uploadSignatureSchema>;

/** How clients refer to an uploaded image: by its Cloudinary publicId only. */
export const uploadedImageSchema = z
  .object({
    publicId: z
      .string()
      .trim()
      .min(1, "publicId is required")
      .max(255)
      .regex(/^[\w\-/]+$/, "Invalid image id"),
  })
  .strict();
