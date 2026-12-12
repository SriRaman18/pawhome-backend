import { cloudinary } from "../../config/cloudinary";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { ApiError } from "../../utils/ApiError";

/**
 * How image uploads work (signed direct upload):
 *
 * 1. The browser asks POST /uploads/signature for permission to upload a cat photo or avatar.
 * 2. We return parameters signed with our Cloudinary secret. The signature locks the
 *    upload into this user's own folder (e.g. pawhome/cats/<userId>) and to JPG/PNG/WebP.
 *    The browser cannot change those values without breaking the signature.
 * 3. The browser uploads the file straight to Cloudinary (the file never passes through our server).
 * 4. When the user saves a cat or profile, they send us the Cloudinary publicId.
 *    We ask Cloudinary about that image and check it is in their folder, is an allowed
 *    format and is at most 2 MB. A signature cannot limit file size, so this check is
 *    where the 2 MB limit is enforced. The stored URL comes from Cloudinary, not the client.
 */

export type UploadPurpose = "cat" | "avatar";

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
export const ALLOWED_IMAGE_FORMATS = ["jpg", "png", "webp"];

export type StoredImage = {
  url: string;
  publicId: string;
};

export function getUploadFolder(purpose: UploadPurpose, userId: string): string {
  const subfolder = purpose === "cat" ? "cats" : "avatars";
  return `pawhome/${subfolder}/${userId}`;
}

export function createUploadSignature(purpose: UploadPurpose, userId: string) {
  const timestamp = Math.round(Date.now() / 1000);
  const folder = getUploadFolder(purpose, userId);
  const allowedFormats = ALLOWED_IMAGE_FORMATS.join(",");

  // Every parameter the browser sends to Cloudinary (except file, api_key, signature)
  // must be included here, or Cloudinary rejects the upload.
  const signature = cloudinary.utils.api_sign_request(
    { timestamp, folder, allowed_formats: allowedFormats },
    env.CLOUDINARY_API_SECRET,
  );

  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`,
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY, // public identifier; safe to share (unlike the secret)
    timestamp,
    folder,
    allowedFormats,
    signature,
    maxFileSizeBytes: MAX_IMAGE_BYTES,
  };
}

type CloudinaryResource = {
  public_id: string;
  secure_url: string;
  format: string;
  bytes: number;
  folder?: string;
  asset_folder?: string;
};

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("error" in error)) {
    return false;
  }
  const inner = (error as { error?: { http_code?: number } }).error;
  return inner?.http_code === 404;
}

/**
 * Confirms an uploaded image may be attached to this user's profile or cat listing.
 * `fieldPath` names the request field in the validation error (e.g. "body.photos.0").
 */
export async function verifyUploadedImage(
  publicId: string,
  purpose: UploadPurpose,
  userId: string,
  fieldPath: string,
): Promise<StoredImage> {
  const invalid = (message: string) => ApiError.validation("Validation failed", [{ path: fieldPath, message }]);

  let resource: CloudinaryResource;
  try {
    resource = (await cloudinary.api.resource(publicId, {
      resource_type: "image",
      type: "upload",
    })) as CloudinaryResource;
  } catch (error) {
    if (isNotFoundError(error)) {
      throw invalid("Image not found. Please upload it again.");
    }
    throw error;
  }

  // Depending on the Cloudinary account's folder mode, the folder shows up either
  // in the public_id prefix or in asset_folder; accept either.
  const folder = getUploadFolder(purpose, userId);
  const isInUsersFolder =
    resource.public_id.startsWith(`${folder}/`) || resource.asset_folder === folder || resource.folder === folder;
  if (!isInUsersFolder) {
    // Not ours to delete: it may belong to someone else.
    throw invalid("This image was not uploaded by you");
  }

  if (!ALLOWED_IMAGE_FORMATS.includes(resource.format)) {
    await deleteImage(resource.public_id);
    throw invalid("Image must be JPG, PNG or WebP");
  }

  if (resource.bytes > MAX_IMAGE_BYTES) {
    await deleteImage(resource.public_id);
    throw invalid("Image must be 2 MB or smaller");
  }

  return { url: resource.secure_url, publicId: resource.public_id };
}

/**
 * Deletes an image from Cloudinary. Only ever called with publicIds read from our own
 * database (or just verified to be in the user's folder), never with a raw client value.
 * A failure is logged but does not fail the user's request: a leftover file is harmless.
 */
export async function deleteImage(publicId: string): Promise<void> {
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
  } catch (error) {
    logger.warn({ err: error, publicId }, "Failed to delete image from Cloudinary");
  }
}
