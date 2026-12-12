import { createDocument, type ZodOpenApiPathsObject } from "zod-openapi";
import { applicationPaths } from "../modules/applications/application.openapi";
import { authPaths } from "../modules/auth/auth.openapi";
import { catPaths } from "../modules/cats/cat.openapi";
import { dashboardPaths } from "../modules/dashboard/dashboard.openapi";
import { favouritePaths } from "../modules/favourites/favourite.openapi";
import { happyTailPaths } from "../modules/happyTails/happyTail.openapi";
import { healthPaths } from "../modules/health/health.openapi";
import { statsPaths } from "../modules/stats/stats.openapi";
import { uploadPaths } from "../modules/uploads/upload.openapi";
import { userPaths } from "../modules/users/user.openapi";

/**
 * The OpenAPI (Swagger) description of the whole API, generated from Zod schemas.
 *
 * Request bodies, path and query parameters use the SAME Zod schemas that
 * validateRequest uses, so the docs always show the real validation rules.
 * Response schemas live in each module's `*.openapi.ts` and are checked against
 * real responses by src/tests/openapi.test.ts.
 */

/** All documented paths, relative to the server URL /api/v1. Exported for the tests. */
export const apiPaths: ZodOpenApiPathsObject = {
  ...healthPaths,
  ...authPaths,
  ...userPaths,
  ...uploadPaths,
  ...catPaths,
  ...applicationPaths,
  ...dashboardPaths,
  ...favouritePaths,
  ...happyTailPaths,
  ...statsPaths,
};

const DESCRIPTION = `
REST API for PawHome, an adoption-only platform for rehoming cats in India.

**Trying it out**
1. Call \`POST /auth/register\` or \`POST /auth/login\`. The server sets the \`ph_session\` HTTP-only cookie.
2. Every later "Try it out" request is sent with that cookie, so you are logged in.
3. \`POST /auth/logout\` logs out.

**Responses**: success is \`{ "data": ... }\`; errors are \`{ "error": { "code", "message", "fields"?, "details"? } }\`.

**Writes** (POST, PUT, PATCH, DELETE) are only accepted from allowed origins (CSRF protection) and must send JSON.
`.trim();

export function buildOpenApiDocument() {
  return createDocument({
    openapi: "3.1.0",
    info: { title: "PawHome API", version: "1.0.0", description: DESCRIPTION },
    servers: [{ url: "/api/v1", description: "This server" }],
    tags: [
      { name: "Health" },
      { name: "Auth", description: "Register, log in, log out" },
      { name: "Users", description: "My profile and password" },
      { name: "Uploads", description: "Signed direct uploads to Cloudinary" },
      { name: "Cats", description: "Listings, search and my listings" },
      { name: "Applications", description: "Applying to adopt and the adoption lifecycle" },
      { name: "Dashboard" },
      { name: "Favourites", description: "Saved cats" },
      { name: "Happy Tails", description: "Adoption stories" },
      { name: "Homepage" },
    ],
    components: {
      securitySchemes: {
        cookieAuth: {
          type: "apiKey",
          in: "cookie",
          name: "ph_session",
          description: "Set by POST /auth/login or /auth/register. The browser sends it automatically.",
        },
      },
    },
    paths: apiPaths,
  });
}
