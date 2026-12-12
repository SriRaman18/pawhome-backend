import { vi } from "vitest";
import { Cat, type CatRecord } from "../../modules/cats/cat.model";

/**
 * Tests never call the real Cloudinary. Test files that create or edit cats use
 * this fake in place of verifyUploadedImage. Like the real one, it only accepts
 * images inside the user's own folder.
 */
export async function fakeUploadServiceModule(importOriginal: () => Promise<unknown>) {
  const actual = (await importOriginal()) as typeof import("../../modules/uploads/upload.service");
  const { ApiError } = await import("../../utils/ApiError.js");

  return {
    ...actual,
    verifyUploadedImage: vi.fn(
      async (publicId: string, purpose: "cat" | "avatar", userId: string, fieldPath: string) => {
        if (!publicId.startsWith(`${actual.getUploadFolder(purpose, userId)}/`)) {
          throw ApiError.validation("Validation failed", [
            { path: fieldPath, message: "This image was not uploaded by you" },
          ]);
        }
        return { url: `https://res.cloudinary.com/test-cloud/image/upload/${publicId}.jpg`, publicId };
      },
    ),
    deleteImage: vi.fn(async () => undefined),
  };
}

export function catPhotoId(userId: string, name: string): string {
  return `pawhome/cats/${userId}/${name}`;
}

export const LONG_DESCRIPTION = "Milo is a gentle, curious cat who loves sunny windowsills and evening play sessions.";

/** A valid POST /cats body for the given owner. */
export function catBody(userId: string, overrides: Record<string, unknown> = {}) {
  return {
    name: "Milo",
    age: { years: 2, months: 3 },
    ageCategory: "adult",
    breed: "Indian Domestic",
    gender: "male",
    description: LONG_DESCRIPTION,
    photos: [{ publicId: catPhotoId(userId, "one") }, { publicId: catPhotoId(userId, "two") }],
    location: { state: "Tamil Nadu", city: "Erode" },
    personality: ["friendly", "playful"],
    health: { vaccination: "vaccinated", neutered: "yes" },
    ...overrides,
  };
}

/** Inserts a cat straight into the database (to set up states like reserved/adopted). */
export async function insertCat(ownerId: string, overrides: Record<string, unknown> = {}): Promise<CatRecord> {
  const cat = await Cat.create({
    ownerId,
    name: "Luna",
    ageCategory: "adult",
    breed: "Persian",
    gender: "female",
    description: LONG_DESCRIPTION,
    photos: [
      { url: "https://res.cloudinary.com/test-cloud/image/upload/x.jpg", publicId: `pawhome/cats/${ownerId}/x` },
    ],
    location: { state: "Tamil Nadu", city: "Erode", country: "IN" },
    health: { vaccination: "vaccinated", neutered: "yes" },
    ...overrides,
  });
  return cat.toObject() as CatRecord;
}

export function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}
