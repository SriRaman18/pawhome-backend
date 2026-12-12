import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Replace the Cloudinary SDK's network calls; keep its real signing code.
vi.mock("cloudinary", async (importOriginal) => {
  const actual = (await importOriginal()) as { default: typeof import("cloudinary") };
  actual.default.v2.api.resource = vi.fn();
  actual.default.v2.uploader.destroy = vi.fn();
  return actual;
});

import { app } from "../app";
import { cloudinary } from "../config/cloudinary";
import { verifyUploadedImage } from "../modules/uploads/upload.service";
import { ApiError } from "../utils/ApiError";
import { ALLOWED_ORIGIN, registerAgent } from "./helpers/auth";
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from "./helpers/testDatabase";

beforeAll(startTestDatabase);
afterAll(stopTestDatabase);
beforeEach(async () => {
  await clearTestDatabase();
  vi.mocked(cloudinary.api.resource).mockReset();
  vi.mocked(cloudinary.uploader.destroy).mockReset();
});

describe("POST /uploads/signature", () => {
  it("returns parameters signed for the user's own folder, without the secret", async () => {
    const { agent, user } = await registerAgent();

    const response = await agent
      .post("/api/v1/uploads/signature")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ purpose: "cat" });

    expect(response.status).toBe(200);
    const data = response.body.data;
    expect(data).toMatchObject({
      uploadUrl: "https://api.cloudinary.com/v1_1/test-cloud/image/upload",
      cloudName: "test-cloud",
      apiKey: "123456789012345",
      folder: `pawhome/cats/${user.id}`,
      allowedFormats: "jpg,png,webp",
      maxFileSizeBytes: 2 * 1024 * 1024,
    });
    const expected = cloudinary.utils.api_sign_request(
      { timestamp: data.timestamp, folder: data.folder, allowed_formats: data.allowedFormats },
      "test-cloudinary-secret",
    );
    expect(data.signature).toBe(expected);
    expect(JSON.stringify(response.body)).not.toContain("test-cloudinary-secret");
  });

  it("uses the avatars folder for profile photos", async () => {
    const { agent, user } = await registerAgent();
    const response = await agent
      .post("/api/v1/uploads/signature")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ purpose: "avatar" });
    expect(response.body.data.folder).toBe(`pawhome/avatars/${user.id}`);
  });

  it("requires a session and a valid purpose", async () => {
    const { agent } = await registerAgent();

    const anonymous = await request(app)
      .post("/api/v1/uploads/signature")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ purpose: "cat" });
    const badPurpose = await agent
      .post("/api/v1/uploads/signature")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ purpose: "document" });

    expect(anonymous.status).toBe(401);
    expect(badPurpose.status).toBe(400);
  });
});

describe("verifyUploadedImage", () => {
  const userId = "64b7f0c2a1b2c3d4e5f60718";
  const publicId = `pawhome/cats/${userId}/abc`;
  const resource = (overrides: object = {}) => ({
    public_id: publicId,
    secure_url: `https://res.cloudinary.com/test-cloud/image/upload/v1/${publicId}.jpg`,
    format: "jpg",
    bytes: 500_000,
    ...overrides,
  });

  async function expectRejected(promise: Promise<unknown>, message: string) {
    const error = await promise.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).fields?.[0]).toEqual({ path: "body.photos.0", message });
  }

  it("accepts a valid image and takes the URL from Cloudinary", async () => {
    vi.mocked(cloudinary.api.resource).mockResolvedValue(resource());

    const image = await verifyUploadedImage(publicId, "cat", userId, "body.photos.0");

    expect(image).toEqual({ url: resource().secure_url, publicId });
  });

  it("accepts images identified by asset_folder (dynamic folder accounts)", async () => {
    vi.mocked(cloudinary.api.resource).mockResolvedValue(
      resource({ public_id: "randomid123", asset_folder: `pawhome/cats/${userId}` }),
    );

    const image = await verifyUploadedImage("randomid123", "cat", userId, "body.photos.0");

    expect(image.publicId).toBe("randomid123");
  });

  it("rejects images from another user's folder without deleting them", async () => {
    vi.mocked(cloudinary.api.resource).mockResolvedValue(resource({ public_id: "pawhome/cats/someoneelse/abc" }));

    await expectRejected(
      verifyUploadedImage("pawhome/cats/someoneelse/abc", "cat", userId, "body.photos.0"),
      "This image was not uploaded by you",
    );
    expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
  });

  it("rejects and deletes images over 2 MB", async () => {
    vi.mocked(cloudinary.api.resource).mockResolvedValue(resource({ bytes: 2 * 1024 * 1024 + 1 }));

    await expectRejected(
      verifyUploadedImage(publicId, "cat", userId, "body.photos.0"),
      "Image must be 2 MB or smaller",
    );
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith(publicId, expect.anything());
  });

  it("rejects and deletes formats other than JPG, PNG or WebP", async () => {
    vi.mocked(cloudinary.api.resource).mockResolvedValue(resource({ format: "gif" }));

    await expectRejected(
      verifyUploadedImage(publicId, "cat", userId, "body.photos.0"),
      "Image must be JPG, PNG or WebP",
    );
    expect(cloudinary.uploader.destroy).toHaveBeenCalled();
  });

  it("reports images that do not exist", async () => {
    vi.mocked(cloudinary.api.resource).mockRejectedValue({ error: { http_code: 404, message: "Not found" } });

    await expectRejected(
      verifyUploadedImage(publicId, "cat", userId, "body.photos.0"),
      "Image not found. Please upload it again.",
    );
  });
});

describe("Profile photo", () => {
  it("sets a verified avatar and deletes the previous one from Cloudinary", async () => {
    const { agent, user } = await registerAgent();
    const first = `pawhome/avatars/${user.id}/first`;
    const second = `pawhome/avatars/${user.id}/second`;
    vi.mocked(cloudinary.api.resource).mockImplementation((async (id: string) => ({
      public_id: id,
      secure_url: `https://res.cloudinary.com/test-cloud/image/upload/${id}.jpg`,
      format: "png",
      bytes: 1000,
    })) as never);

    await agent
      .patch("/api/v1/users/me")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ photo: { publicId: first } });
    const response = await agent
      .patch("/api/v1/users/me")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ photo: { publicId: second } });

    expect(response.status).toBe(200);
    expect(response.body.data.photo.publicId).toBe(second);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledTimes(1);
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith(first, expect.anything());
  });

  it("rejects an avatar from the cat folder or another user", async () => {
    const { agent, user } = await registerAgent();
    vi.mocked(cloudinary.api.resource).mockImplementation((async (id: string) => ({
      public_id: id,
      secure_url: "https://res.cloudinary.com/x.jpg",
      format: "png",
      bytes: 1000,
    })) as never);

    const catFolder = await agent
      .patch("/api/v1/users/me")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ photo: { publicId: `pawhome/cats/${user.id}/x` } });

    expect(catFolder.status).toBe(400);
    expect(catFolder.body.error.fields[0].path).toBe("body.photo");
  });

  it("DELETE /users/me/photo also deletes the file from Cloudinary", async () => {
    const { agent, user } = await registerAgent();
    vi.mocked(cloudinary.api.resource).mockImplementation((async (id: string) => ({
      public_id: id,
      secure_url: "https://res.cloudinary.com/x.jpg",
      format: "webp",
      bytes: 1000,
    })) as never);
    const avatar = `pawhome/avatars/${user.id}/me`;
    await agent
      .patch("/api/v1/users/me")
      .set("Origin", ALLOWED_ORIGIN)
      .send({ photo: { publicId: avatar } });

    const response = await agent.delete("/api/v1/users/me/photo").set("Origin", ALLOWED_ORIGIN);

    expect(response.body.data.photo).toBeNull();
    expect(cloudinary.uploader.destroy).toHaveBeenCalledWith(avatar, expect.anything());
  });
});
