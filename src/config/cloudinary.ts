// Default import: the package is CommonJS, and its named exports are not visible to every loader (e.g. Vitest).
import cloudinaryPackage from "cloudinary";
import { env } from "./env";

const cloudinary = cloudinaryPackage.v2;

/**
 * Cloudinary SDK, configured once. The API secret stays on the server:
 * it is used to sign upload parameters and to call the Admin API, and is never sent to the browser.
 */
cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
  secure: true,
});

export { cloudinary };
