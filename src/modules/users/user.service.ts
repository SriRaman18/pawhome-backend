import bcrypt from "bcrypt";
import type { Types } from "mongoose";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";
import { signSessionToken } from "../../utils/session";
import { deleteImage, verifyUploadedImage } from "../uploads/upload.service";
import { User, type UserDocument } from "./user.model";
import type { ChangePasswordInput, UpdateProfileInput } from "./user.validation";

/**
 * Ids of suspended users. Their listings are hidden from every public page
 * (search, details, similar cats, Happy Tails, statistics). Suspensions are rare,
 * so this list is small; using it in `$nin` keeps queries simple without
 * copying the owner's status onto every cat.
 */
export async function getSuspendedUserIds(): Promise<Types.ObjectId[]> {
  return (await User.distinct("_id", { status: "suspended" })) as Types.ObjectId[];
}

async function findUserOrFail(userId: string): Promise<UserDocument> {
  const user = await User.findById(userId);
  if (!user) {
    // authenticate already confirmed the user exists; this only happens if it was removed meanwhile.
    throw ApiError.unauthorized();
  }
  return user;
}

export async function getCurrentUser(userId: string): Promise<UserDocument> {
  return findUserOrFail(userId);
}

export async function updateProfile(userId: string, input: UpdateProfileInput): Promise<UserDocument> {
  const user = await findUserOrFail(userId);

  if (input.fullName !== undefined) {
    user.fullName = input.fullName;
  }
  if (input.location !== undefined) {
    user.location = { city: input.location.city, state: input.location.state, country: "IN" };
  }
  if (input.bio !== undefined) {
    user.bio = input.bio === "" ? undefined : input.bio;
  }

  // The previous photo is deleted from Cloudinary only after the new one is saved.
  let replacedPhotoId: string | undefined;
  if (input.photo && input.photo.publicId !== user.photo?.publicId) {
    const verified = await verifyUploadedImage(input.photo.publicId, "avatar", userId, "body.photo");
    replacedPhotoId = user.photo?.publicId;
    user.photo = verified;
  }

  await user.save();

  if (replacedPhotoId) {
    await deleteImage(replacedPhotoId);
  }
  return user;
}

/** Removes the profile photo from the profile, then deletes the file from Cloudinary. */
export async function removeProfilePhoto(userId: string): Promise<UserDocument> {
  const user = await findUserOrFail(userId);
  const oldPhotoId = user.photo?.publicId;

  user.photo = undefined;
  await user.save();

  if (oldPhotoId) {
    await deleteImage(oldPhotoId);
  }
  return user;
}

/**
 * Changes the password and returns a new session token.
 * Incrementing tokenVersion invalidates every session issued before this moment,
 * including ones on other devices.
 */
export async function changePassword(userId: string, input: ChangePasswordInput): Promise<string> {
  const user = await User.findById(userId).select("+passwordHash");
  if (!user) {
    throw ApiError.unauthorized();
  }

  const currentPasswordMatches = await bcrypt.compare(input.currentPassword, user.passwordHash);
  if (!currentPasswordMatches) {
    // 400, not 401: the user is logged in; they typed the wrong current password.
    // A 401 would make the frontend treat it as an expired session.
    throw ApiError.validation("Validation failed", [
      { path: "body.currentPassword", message: "Current password is incorrect" },
    ]);
  }

  const newPasswordHash = await bcrypt.hash(input.newPassword, env.BCRYPT_ROUNDS);

  // Conditional update: only succeeds if nobody changed the password in the meantime.
  const updated = await User.findOneAndUpdate(
    { _id: user._id, tokenVersion: user.tokenVersion },
    { $set: { passwordHash: newPasswordHash }, $inc: { tokenVersion: 1 } },
    { returnDocument: "after" },
  );
  if (!updated) {
    throw ApiError.stateChanged("Your password was changed by another request. Please log in again.");
  }

  return signSessionToken(updated.id, updated.tokenVersion);
}
