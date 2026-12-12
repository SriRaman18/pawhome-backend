# PawHome Backend

REST API for **PawHome**, an adoption-only platform that connects people rehoming cats with people who want to adopt them. There is no buying or selling. Every registered user can both list cats and apply to adopt.

> Status: **MVP backend complete (Phases 1–7)**: every endpoint in the approved API contract is implemented, reviewed and tested (177 tests). Interactive API docs (Swagger) at `/api/docs`. See [DEVELOPMENT_PROGRESS.md](DEVELOPMENT_PROGRESS.md).

## Technology stack

| Concern             | Choice                                                               |
| ------------------- | -------------------------------------------------------------------- |
| Runtime / framework | Node.js 20+, Express 5, TypeScript                                   |
| Database            | MongoDB (Atlas or a replica set), Mongoose 9                         |
| Validation          | Zod 4                                                                |
| Auth                | JWT in an HTTP-only cookie, bcrypt                                   |
| Images              | Cloudinary signed direct uploads                                     |
| Security            | Helmet, CORS allowlist, Origin/Referer CSRF check, rate limiting     |
| Logging             | pino (pino-pretty in development)                                    |
| Tests               | Vitest 4, Supertest, mongodb-memory-server                           |
| API docs            | OpenAPI 3.1 generated from the Zod schemas (zod-openapi), Swagger UI |

## Prerequisites

- Node.js 20 or newer (developed on Node 24)
- A MongoDB Atlas cluster (free tier is fine). See [Database setup](#database-setup)

## Installation and local development

```bash
cd backend
npm install
cp .env.example .env      # then fill in MONGODB_URI and JWT_SECRET
npm run dev               # starts on http://localhost:5000 with auto-reload
```

Check it is running: open `http://localhost:5000/api/v1/health`. You should see
`{"data":{"status":"ok","database":"connected"}}`.

API docs: open **http://localhost:5000/api/docs**. See [API documentation (Swagger)](#api-documentation-swagger).

| Script                 | What it does                                                     |
| ---------------------- | ---------------------------------------------------------------- |
| `npm run dev`          | Run from TypeScript source with auto-reload                      |
| `npm run typecheck`    | TypeScript type check without building                           |
| `npm test`             | Run all tests once                                               |
| `npm run test:watch`   | Re-run tests on file changes                                     |
| `npm run build`        | Compile to `dist/`                                               |
| `npm start`            | Run the compiled build (production)                              |
| `npm run format`       | Format every file with Prettier (settings in `.prettierrc.json`) |
| `npm run format:check` | Check formatting without changing files                          |

## Environment variables

All variables are validated at startup in `src/config/env.ts`. The server refuses to start if a required value is missing or malformed.

With `NODE_ENV=production` it also refuses to start unless `CORS_ORIGINS` is set and every origin uses `https://`, `COOKIE_DOMAIN` is set, and `JWT_SECRET` is not the placeholder from `.env.example`.

| Variable                                             | Required   | Description                                                                                    |
| ---------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                           | no         | `development` (default), `test` or `production`                                                |
| `PORT`                                               | no         | Default `5000`                                                                                 |
| `LOG_LEVEL`                                          | no         | Default `info`                                                                                 |
| `MONGODB_URI`                                        | yes        | MongoDB connection string. Must be a replica set (Atlas is)                                    |
| `JWT_SECRET`                                         | yes        | At least 32 random characters                                                                  |
| `BCRYPT_ROUNDS`                                      | no         | bcrypt cost factor, default `12`                                                               |
| `RATE_LIMIT_AUTH_PER_MINUTE`                         | no         | Per-IP limit on `/auth` routes, default `10`                                                   |
| `RATE_LIMIT_WRITE_PER_MINUTE`                        | no         | Per-user limit on write routes, default `60`                                                   |
| `CORS_ORIGINS`                                       | production | Comma-separated exact frontend origins. Defaults to `http://localhost:3000` outside production |
| `COOKIE_DOMAIN`                                      | production | `.pawhome.in` in production; empty in development                                              |
| `TRUST_PROXY`                                        | no         | Number of reverse proxies in front of the API. `0` locally, usually `1` in production          |
| `ENABLE_API_DOCS`                                    | no         | `true` / `false`. Swagger UI at `/api/docs`. Default: on in development, **off in production** |
| `CLOUDINARY_CLOUD_NAME` / `_API_KEY` / `_API_SECRET` | yes        | Cloudinary credentials. The key needs upload, read and delete permissions                      |

Generate a JWT secret:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Never commit `.env`. It is listed in `.gitignore`.

## Database setup

PawHome **requires MongoDB transactions**: accepting an application and completing an adoption change several documents together, and those changes must succeed or fail as a unit. Transactions only work on a **replica set** or sharded cluster, not on a standalone `mongod`. MongoDB Atlas clusters, including the free tier, are replica sets.

At startup the server checks the deployment type and **refuses to start on a standalone server** rather than silently running unsafe writes.

Setting up Atlas:

1. Create an account at mongodb.com/atlas and create a free **M0** cluster.
2. **Database Access** → add a database user with a username and password (role: _Read and write to any database_).
3. **Network Access** → add your current IP address. Allowing `0.0.0.0/0` is easier but less safe; avoid it for production.
4. **Connect** → _Drivers_ → copy the `mongodb+srv://...` string. Replace `<password>` and add the database name `pawhome` before the `?`:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/pawhome?retryWrites=true&w=majority`
5. Put it in `.env` as `MONGODB_URI`, then run `npm run dev`.

If your password contains special characters (`@ : / ? # %`), URL-encode them.

Tests do **not** use Atlas. They start a temporary in-memory replica set with `mongodb-memory-server`. The first test run downloads a MongoDB binary.

## Folder structure

```text
src/
  config/          env validation, logger, database connection, Cloudinary client
  middleware/      CSRF origin check, request validation, authentication,
                   rate limiting, 404, central error handler
  modules/         one folder per feature (routes → controller → service → model)
    health/        GET /health
    auth/          register, login, logout
    users/         User model, profile, password change, public user DTO
    uploads/       Cloudinary upload signatures, image verification and deletion
    cats/          Cat model, listings, search, owner listings, reopen/remove
    applications/  Application model and the whole adoption lifecycle
    dashboard/     "Your turn" and "Waiting" groups
    favourites/    saved cats
    happyTails/    publish/unpublish stories, public list
    stats/         homepage statistics
  utils/           ApiError, response helpers, shared Zod schemas, session cookie,
                   transaction helper
  types/           Express type extensions (req.user, req.validated)
  docs/            OpenAPI document builder, Swagger UI route, shared doc helpers
  tests/           Vitest + Supertest tests and helpers (not part of the build)
  app.ts           builds the Express app (middleware order lives here)
  server.ts        connects to the database, then starts listening
scripts/
  vitest.mjs       starts Vitest with an upper-case Windows drive letter (see Troubleshooting)
```

Each module folder uses the same file names: `*.routes.ts`, `*.controller.ts`, `*.service.ts`, `*.validation.ts`, `*.model.ts`, `*.dto.ts` and `*.openapi.ts` (its Swagger docs) (DTO = the exact shape sent to the client).

Responsibilities:

- **Routes** declare endpoints and attach auth, validation and controllers.
- **Controllers** read validated input, call a service and send the response. They contain no business rules.
- **Services** hold business rules and database work. They never see `req` or `res`.
- **Models** hold the Mongoose schemas, constraints and indexes.

## Database models

| Collection       | Important fields                                                                                                                                                                                                                                                                                 | Indexes                                                                                                                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **users**        | `fullName`, `phone` (E.164, `+91…`), `passwordHash` (never selected by default), `tokenVersion`, `location {city, state}`, `bio`, `photo`, `status` (active / suspended)                                                                                                                         | `phone` unique; `status`                                                                                                                                                                                           |
| **cats**         | `ownerId`, `name`, `age`, `ageCategory`, `breed`, `gender`, `description`, `photos` (1–5), `location`, `personality`, `health`, `urgency {reason, expiresAt}`, `status` (available / reserved / adopted), `acceptedApplicationId`, `adoptedAt`, `happyTail`, `deletedAt` (soft delete)           | `{status, deletedAt, createdAt}`; `{location.state, status, createdAt}`; `{ownerId, deletedAt, createdAt}`; `{urgency.expiresAt}`                                                                                  |
| **applications** | `catId`, `applicantId`, `ownerId`, `answers`, `contactPhone` + `phoneConsentAt`, `status` (pending / accepted / rejected / withdrawn / cancelled / completed), `isActive`, `rejectionReason`, `cancelledBy`, `cancelledFrom`, `handover {ownerConfirmedAt, applicantConfirmedAt}`, `completedAt` | **partial unique** `{catId, applicantId}` where `isActive: true` (one active application per person per cat); `{catId, status, createdAt}`; `{applicantId, isActive, updatedAt}`; `{ownerId, isActive, updatedAt}` |
| **favourites**   | `userId`, `catId`                                                                                                                                                                                                                                                                                | `{userId, catId}` unique; `{userId, createdAt}`                                                                                                                                                                    |

Rules that the database itself enforces (not just the code): one account per phone number, one active application per applicant per cat, and one saved entry per user per cat. Two requests racing each other cannot break these rules.

Indexes are created automatically when the server starts (Mongoose `autoIndex`). On a busy production database you can turn that off and create them once with `Model.syncIndexes()`.

## Request pipeline and security

Every request passes through `src/app.ts` in this order:

1. **Helmet** sets security headers.
2. **pino-http** writes one log line per request. Cookies and passwords are redacted.
3. **CORS** gives credentialed access only to origins in `CORS_ORIGINS`.
4. **Origin/Referer check** (`validateOrigin`) applies to every `POST/PUT/PATCH/DELETE`, before authentication:
   - The `Origin` header must exactly match an allowed origin. Without `Origin`, the origin of the `Referer` URL is used.
   - If neither header is present, or the origin isn't allowed, the response is `403 CSRF_REJECTED`.
   - A request with a body must be `application/json`, otherwise the response is `415 UNSUPPORTED_MEDIA_TYPE`. Bodyless requests such as logout may omit `Content-Type`.
5. **JSON body parser** (100 kb limit).
6. **Routes**.
7. **404 handler**, then the **central error handler**.

Why this is enough CSRF protection: the session cookie is `SameSite=Lax`, browsers always send an `Origin` header a page cannot forge, and another site cannot send a JSON body cross-origin without a CORS preflight, which the allowlist blocks. If the frontend and API ever end up on different _sites_ (not just subdomains), add a CSRF token.

## Authentication and sessions

- **Register/login** set a cookie named `ph_session` containing a signed JWT (HS256, 7 days).
- The cookie is `HttpOnly` (page JavaScript cannot read it), `SameSite=Lax`, `Path=/`, and in production also `Secure` with `Domain=.pawhome.in`. The token is never put in localStorage.
- The frontend must send cookies: Axios `withCredentials: true`.
- The JWT contains only the user id and `tokenVersion`. On **every** protected request, `authenticate` checks the database:
  - unknown user or outdated `tokenVersion` → `401` and the cookie is cleared;
  - suspended account → `403` and the cookie is cleared.
- **Changing the password** increments `tokenVersion`, which logs out every other device, and sends this device a fresh cookie.
- Login gives the same `401` for an unknown phone and a wrong password, and takes the same time for both, so it doesn't reveal which numbers are registered.
- Passwords are hashed with bcrypt. `passwordHash` is excluded from queries by default and never appears in a response.
- Phone numbers are stored in E.164 form (`+91XXXXXXXXXX`). The API accepts `9876543210`, `09876543210`, `+91 98765 43210` and similar.

Rate limits (in memory; correct for a single server process): 10 requests per minute per IP on `/auth/*`, and 60 writes per minute per logged-in user.

## Image uploads (Cloudinary)

Image files never pass through the API. The flow is:

1. `POST /api/v1/uploads/signature` with `{ "purpose": "cat" }` or `{ "purpose": "avatar" }` returns `uploadUrl`, `apiKey`, `timestamp`, `folder`, `allowedFormats`, `signature` and `maxFileSizeBytes`.
2. The browser POSTs the file to `uploadUrl` as multipart form data, with `file`, `api_key`, `timestamp`, `folder`, `allowed_formats` and `signature`. The signature locks the folder (`pawhome/cats/<userId>` or `pawhome/avatars/<userId>`) and the formats. Changing either makes Cloudinary reject the upload.
3. The browser sends only the returned `public_id` to the API: `photos: [{ "publicId": "..." }]` for cats, `photo: { "publicId": "..." }` for the profile.
4. The API checks each new image with Cloudinary's Admin API. It must be in the user's own folder, be JPG, PNG or WebP, and be **at most 2 MB**. Wrong-format or oversized files are deleted. The stored URL comes from Cloudinary.
5. Photos removed from a listing, and replaced or removed avatars, are deleted from Cloudinary.

Notes:

- The browser should also check size (2 MB) and type before uploading, for a better experience. The server check is the one that's enforced.
- Each _new_ photo costs one Admin API call. The Cloudinary free plan allows about 500 Admin API calls per hour, which is plenty for the MVP.
- Images uploaded but never attached to a cat or profile are not cleaned up automatically (deferred; it would need a scheduled job).

## Cats

- **Search** `GET /cats` accepts `q`, `state`, `city`, `breed`, `gender`, `ageCategory`, `urgent`, `includeReserved`, `sort` (`newest`/`oldest`/`urgent`), `page` (default 1) and `limit` (default 12, max 50). It returns `{ items, pagination: { page, limit, total, totalPages } }`.
  - Only available cats are shown by default. `includeReserved=true` adds reserved cats. Adopted, deleted and suspended-owner listings never appear.
  - `q` searches name, breed, city and description. Search text is escaped, so it's always matched literally.
- **Urgency** is active only while `urgency.expiresAt` is in the future _and_ the cat is available. The server calculates `urgencyActive` on every read, so expired urgency disappears on its own and comes back if a cat is reopened before it expires.
- **Editing and deleting** are owner-only. A listing is read-only when it is adopted, or reserved with an accepted arrangement. Changes in those states return `409 STATE_CHANGED` with the current listing in `error.details`. Delete is a soft delete (`deletedAt`).
- **Cat details** include the owner's public profile only: display name, photo, city and state, member since, completed rehomings and bio. Never the full name or phone. Adopted cats are visible only to their owner.
- **Similar cats** returns up to 4 available cats ranked by same state, then age category, then breed (ignoring case), then newest.

## Adoption lifecycle

Statuses: cat `available → reserved → adopted`; application `pending → accepted → completed`, or `rejected` / `cancelled`. Each step has its own endpoint. There is no generic status update.

| Step             | Who                      | Endpoint                                  | Effect                                                                                                                                                                                                    |
| ---------------- | ------------------------ | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apply            | any user (not the owner) | `POST /cats/:id/applications`             | Body `{ answers, phoneConsent: true }`. Creates `pending`. The owner and the phone number are taken from the server.                                                                                      |
| Reject           | owner                    | `POST /applications/:id/reject`           | `rejected` / `owner_decision`. The cat stays available.                                                                                                                                                   |
| Accept           | owner                    | `POST /applications/:id/accept`           | **Transaction:** the cat becomes `reserved` with `acceptedApplicationId` set, and every other pending application becomes `rejected` / `another_accepted`.                                                |
| Confirm handover | owner                    | `POST /applications/:id/confirm-handover` | Sets `handover.ownerConfirmedAt`. The application stays `accepted`.                                                                                                                                       |
| Confirm receipt  | applicant                | `POST /applications/:id/confirm-receipt`  | **Transaction:** the application becomes `completed` and the cat `adopted`. `acceptedApplicationId` is kept forever.                                                                                      |
| Withdraw         | applicant                | `POST /applications/:id/withdraw`         | Pending only: `cancelled` from `pending`.                                                                                                                                                                 |
| Cancel           | owner or applicant       | `POST /applications/:id/cancel`           | Accepted, and only **before** the owner confirms handover. **Transaction:** `cancelled` from `accepted`. The cat stays `reserved` with `acceptedApplicationId: null` and is marked "Needs your decision". |
| Reopen           | owner                    | `POST /cats/:id/reopen`                   | Reserved and no accepted application: the cat becomes `available`. Old rejections stay, and unexpired urgency comes back.                                                                                 |
| Remove           | owner                    | `DELETE /cats/:id`                        | **Transaction:** soft delete, and pending applications become `rejected` / `listing_removed`.                                                                                                             |

Once the owner has confirmed handover, nothing can be cancelled. If the applicant never confirms, the application stays `accepted` until it is resolved manually. There is no automatic timeout.

**Concurrency.** Every transition updates the document _only if_ it is still in the expected state, and the expected state is part of the update's filter. Steps that change several documents run in a MongoDB transaction. Applying also writes to the cat, so it conflicts with a simultaneous acceptance or removal, and MongoDB retries one of them. A request that loses a race gets `409 STATE_CHANGED` with the current application in `error.details`.

**Role-aware responses.** `GET /applications/:id` returns `viewerRole`, `allowedActions` (`accept`, `reject`, `withdraw`, `cancel`, `confirmHandover`, `confirmReceipt`), `nextActor`, `stage` (`review`, `handover`, `receipt` or `null`), `timeline`, `cancellation` (with a label such as "Withdrawn by you" or "Cancelled by Ananya K."), a cat summary and the `counterpart`.

- The owner sees the applicant's full name, answers and `contactPhone`, but the phone only while the application is pending or accepted.
- The applicant sees the owner's public profile only, plus their own phone and answers.
- Anyone else gets `404`.

**Dashboard.** `GET /users/me/dashboard` returns `{ yourTurn, waiting }`. Each active application goes in the group matching whether the viewer is its `nextActor`. Listings that need a reopen/remove decision are always in `yourTurn`.

## Favourites

- `PUT /users/me/favourites/:catId` saves a cat and returns `{ catId, isSaved: true }`. Repeating it changes nothing; simultaneous requests are safe because of the unique `{ userId, catId }` index. Available and reserved cats can be saved. Your own cat → `403`. Deleted, adopted, suspended-owner or unknown cats → `404`.
- `DELETE /users/me/favourites/:catId` always returns `204`, even if the cat wasn't saved or no longer exists.
- `GET /users/me/favourites` (`page`, `limit`) lists saved cats newest first. Each item has an `availability` of `available`, `reserved`, `adopted` or `removed` (the reason for removal isn't revealed), plus a small cat summary.
- Cat details include `isSaved` for the logged-in viewer.

## Happy Tails, homepage and statistics

- **Publish or edit** with `PUT /cats/:id/happy-tail` and `{ "story": "...", "consent": true }` (story 20–1000 characters). Only the owner of an **adopted** cat can do this. It changes only `happyTail.story`, `isPublished`, `publishedAt` (kept when editing a published story) and `happyTail.updatedAt`. The cat's status, `adoptedAt`, `acceptedApplicationId`, its applications, and even the cat's own `updatedAt` are left untouched. Publishing makes the story public immediately; there's no moderation.
- **Unpublish** with `DELETE /cats/:id/happy-tail`. The story text is kept and can be published again.
- **Public list:** `GET /happy-tails` (`page`, `limit`) returns only `id`, `catName`, `photos` (URLs), `city`, `adoptionMonth` (`YYYY-MM`) and `story`. Owner and adopter details are never included. Stories of suspended owners are hidden.
- **The owner's listing view** (`GET /users/me/cats`) includes `happyTail` (published or not) and `canShareHappyTail`.
- **Homepage cats** come from `GET /cats`:
  - urgent cats: `?urgent=true&sort=urgent`;
  - recently listed: `?sort=newest`, showing cards where `isRecentlyListed` is true (available and listed within the last 7 days, calculated by the server).
- **Statistics:** `GET /stats` returns `{ catsAdopted, catsAvailable, activeMembers }`, all counted from real data. `catsAvailable` matches what search shows (no deleted listings, no suspended owners), and `activeMembers` counts active users. **Any value below 10 is `null`**, and the frontend shows the strip only when all three are present.

## API documentation (Swagger)

With the server running in development:

| What                                                                    | Link                                        |
| ----------------------------------------------------------------------- | ------------------------------------------- |
| Swagger UI (interactive docs)                                           | http://localhost:5000/api/docs              |
| Raw OpenAPI 3.1 JSON (import into Postman, Insomnia, client generators) | http://localhost:5000/api/docs/openapi.json |

**Trying requests in Swagger UI**

1. Open `POST /auth/register` (or `/auth/login`) → _Try it out_ → _Execute_. The server sets the `ph_session` cookie in your browser.
2. Every other _Try it out_ now runs as that user. The lock icons mark endpoints that need a login.
3. `POST /auth/logout` logs out.

The docs page is served by the API itself (`http://localhost:5000`), so in development that origin is also allowed to send writes (the CSRF check). Production never allows it.

**How the docs are made.** Nothing is written by hand in YAML:

- Request bodies, path and query parameters use the **same Zod schemas** as `validateRequest`, so the docs always show the real validation rules.
- Response shapes are Zod schemas in each module's `*.openapi.ts`, next to the DTOs they describe.
- `src/docs/openapi.ts` combines them with `zod-openapi`; `src/docs/docs.routes.ts` serves Swagger UI with `swagger-ui-express`.

**The docs are tested** (`src/tests/openapi.test.ts`):

- every route in the app is documented, and every documented route exists;
- a full adoption flow runs, and **every real response is checked against its documented schema**. Response schemas are strict, so a field added to a DTO but not to the docs fails the test.

**Adding an endpoint:** add the route, then add it to the module's `*.openapi.ts` (request schemas, responses with `ok(...)` and `errors(...)`). The tests tell you if you forget.

**Production:** the docs are off by default. Set `ENABLE_API_DOCS=true` to publish them. They are then read-only: _Try it out_ works for GET requests only.

## Response format

Success:

```json
{ "data": { "id": "..." } }
```

Error:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed",
    "fields": [{ "path": "body.name", "message": "..." }]
  }
}
```

| Status | Code                                   | When                                           |
| ------ | -------------------------------------- | ---------------------------------------------- |
| 400    | `VALIDATION_ERROR`                     | Invalid input, malformed JSON, invalid id      |
| 401    | `UNAUTHORIZED`                         | Not logged in or session invalid               |
| 403    | `FORBIDDEN` / `CSRF_REJECTED`          | Not allowed, suspended account, bad origin     |
| 404    | `NOT_FOUND`                            | Missing, or private to someone else            |
| 409    | `DUPLICATE_RESOURCE` / `STATE_CHANGED` | Duplicate, or the resource changed state first |
| 413    | `PAYLOAD_TOO_LARGE`                    | JSON body over 100 kb                          |
| 415    | `UNSUPPORTED_MEDIA_TYPE`               | Write request body is not JSON                 |
| 429    | `RATE_LIMIT_EXCEEDED`                  | Too many requests                              |
| 503    | `SERVICE_UNAVAILABLE`                  | Health check: database not connected           |
| 500    | `INTERNAL_SERVER_ERROR`                | Unexpected error (details only in server logs) |

## API endpoints

All routes are prefixed with `/api/v1`.

| Method | Endpoint                                                  | Phase  |
| ------ | --------------------------------------------------------- | ------ |
| GET    | `/health`                                                 | 1 ✅   |
| POST   | `/auth/register`                                          | 2 ✅   |
| POST   | `/auth/login`                                             | 2 ✅   |
| POST   | `/auth/logout`                                            | 2 ✅   |
| GET    | `/users/me`                                               | 2 ✅   |
| PATCH  | `/users/me` (fullName, location, bio, photo)              | 2–3 ✅ |
| DELETE | `/users/me/photo` (also deletes the file from Cloudinary) | 2 ✅   |
| PATCH  | `/users/me/password`                                      | 2 ✅   |
| POST   | `/uploads/signature`                                      | 3 ✅   |
| GET    | `/cats`                                                   | 3 ✅   |
| POST   | `/cats`                                                   | 3 ✅   |
| GET    | `/cats/:id`                                               | 3 ✅   |
| PATCH  | `/cats/:id`                                               | 3 ✅   |
| DELETE | `/cats/:id` (also rejects pending applications)           | 3–4 ✅ |
| POST   | `/cats/:id/reopen`                                        | 4 ✅   |
| GET    | `/cats/:id/applications` (owner)                          | 4 ✅   |
| POST   | `/cats/:id/applications` (apply)                          | 4 ✅   |
| GET    | `/users/me/applications?group=active\|past`               | 4 ✅   |
| GET    | `/applications/:id`                                       | 4 ✅   |
| POST   | `/applications/:id/accept`                                | 4 ✅   |
| POST   | `/applications/:id/reject`                                | 4 ✅   |
| POST   | `/applications/:id/withdraw`                              | 4 ✅   |
| POST   | `/applications/:id/cancel`                                | 4 ✅   |
| POST   | `/applications/:id/confirm-handover`                      | 4 ✅   |
| POST   | `/applications/:id/confirm-receipt`                       | 4 ✅   |
| GET    | `/users/me/dashboard`                                     | 4 ✅   |
| GET    | `/users/me/favourites`                                    | 5 ✅   |
| PUT    | `/users/me/favourites/:catId`                             | 5 ✅   |
| DELETE | `/users/me/favourites/:catId`                             | 5 ✅   |
| PUT    | `/cats/:id/happy-tail`                                    | 6 ✅   |
| DELETE | `/cats/:id/happy-tail`                                    | 6 ✅   |
| GET    | `/happy-tails`                                            | 6 ✅   |
| GET    | `/stats`                                                  | 6 ✅   |
| GET    | `/cats/:id/similar`                                       | 3 ✅   |
| GET    | `/users/me/cats`                                          | 3 ✅   |

## Deployment requirements

Before going live, check every item:

1. **`NODE_ENV=production`**: enables secure cookies, the cookie domain and the production checks.
2. **`CORS_ORIGINS=https://pawhome.in,https://www.pawhome.in`**: only https origins are accepted.
3. **`COOKIE_DOMAIN=.pawhome.in`**: lets the frontend and the API subdomain share the session cookie.
4. **A fresh `JWT_SECRET`** for production, different from development. Changing it logs everyone out.
5. **`TRUST_PROXY=1`** if the API runs behind one load balancer or reverse proxy (most hosts: Render, Railway, Fly, Nginx). Without it every user appears to have the proxy's IP, so the per-IP login limit would be shared by everyone.
6. **HTTPS** in front of the API. Secure cookies are never sent over plain http.
7. **MongoDB Atlas**: a separate production database user with a strong password, and **Network Access** limited to your host's outbound IPs where the host provides them.
8. **Cloudinary**: the API key's role needs upload, read (Admin API) and delete permissions.
9. **Run one instance.** Rate-limit counters are kept in memory, so with several instances each would count separately. Scaling out later needs a shared store, which is outside the MVP.
10. Build and start: `npm ci && npm run build && npm start`. Health check path: `/api/v1/health` (503 while the database is unreachable).

The process logs an error for unhandled promise rejections and exits on an uncaught exception, so the host restarts it in a clean state. Configure the host to restart on exit.

## Approved decisions

- Validation errors use HTTP **400** with code `VALIDATION_ERROR`.
- Maximum image size is **2 MB** for both cat photos and profile photos (JPG, PNG or WebP).
- Homepage statistics: cats adopted, cats available, active members (each `null` below 10).

## Troubleshooting

- **"Vitest failed to find the runner" / "Cannot read properties of undefined (reading 'config')":** on Windows the terminal sometimes reports the folder as `c:\...` instead of `C:\...`, and Vitest then loads some files twice. `npm test` goes through `scripts/vitest.mjs`, which fixes the drive letter. Run tests with `npm test`, not `npx vitest` directly.
- **"Instance failed to start" in tests:** the temporary MongoDB took too long to start, for example while the machine was busy. Every test database has a 60-second start-up limit; run `npm test` again.
- **Cloudinary upload returns 403 "missing permissions"**: the API key's role can't create assets. Give it a role with upload and delete permissions in the Cloudinary console.

## Postponed features (not in the MVP)

- SMS OTP and phone verification
- Forgot password and password recovery
- Phone number changes
