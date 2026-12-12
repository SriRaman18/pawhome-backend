import { z } from "zod";
import type { ZodOpenApiPathsObject } from "zod-openapi";
import { errors, jsonBody, loggedIn, ok } from "../../docs/openapi.common";
import { uploadSignatureSchema } from "./upload.validation";

export const uploadSignatureResponseSchema = z
  .strictObject({
    uploadUrl: z.url(),
    cloudName: z.string(),
    apiKey: z.string().meta({ description: "Public identifier. The API secret is never sent." }),
    timestamp: z.int(),
    folder: z.string().meta({ example: "pawhome/cats/665f1c2a9b1e4a0012345678" }),
    allowedFormats: z.string().meta({ example: "jpg,png,webp" }),
    signature: z.string(),
    maxFileSizeBytes: z.int().meta({ example: 2097152 }),
  })
  .meta({ id: "UploadSignature" });

export const uploadPaths: ZodOpenApiPathsObject = {
  "/uploads/signature": {
    post: {
      tags: ["Uploads"],
      summary: "Get a signature to upload an image straight to Cloudinary",
      description:
        "Images never pass through this API. 1) Get a signature here. 2) The browser POSTs the file to `uploadUrl` " +
        "as multipart form data with `file`, `api_key`, `timestamp`, `folder`, `allowed_formats` and `signature`. " +
        "3) Send the returned `public_id` as `{ publicId }` when creating a cat or updating your profile. " +
        "Max 2 MB; JPG, PNG or WebP. Signatures expire after about an hour.",
      security: loggedIn,
      requestBody: jsonBody(uploadSignatureSchema),
      responses: { ...ok("Upload parameters", uploadSignatureResponseSchema), ...errors(400, 401, 403, 429) },
    },
  },
};
