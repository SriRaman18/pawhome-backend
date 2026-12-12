# PawHome Backend: Development Progress

## Phase overview

| Phase | Scope                                | Status      |
| ----- | ------------------------------------ | ----------- |
| 1     | Project foundation                   | ✅ Complete |
| 2     | Authentication and users             | ✅ Complete |
| 3     | Cats and Cloudinary uploads          | ✅ Complete |
| 4     | Applications and adoption lifecycle  | ✅ Complete |
| 5     | Favourites                           | ✅ Complete |
| 6     | Happy Tails, homepage data, stats    | ✅ Complete |
| 7     | Final testing, security review, docs | ✅ Complete |
| +     | Swagger / OpenAPI documentation      | ✅ Complete |

## Decisions confirmed by the product owner

- Validation errors → HTTP **400** `VALIDATION_ERROR` (not 422).
- Maximum image size → **2 MB** for all images (cat photos and profile photos).
- Homepage statistics (Phase 6) → **cats adopted, cats available, active members**. Each is `null` when below 10.
- Git → no commits during development; everything is committed once at the end.

## Open questions

None at the moment.

## Addition: Swagger / OpenAPI documentation (2026-12-12)

### Implemented

- Swagger UI at `/api/docs` and the OpenAPI 3.1 JSON at `/api/docs/openapi.json`. All 35 operations, 20 reusable schemas, cookie login scheme.
- The docs are generated from the Zod schemas (`zod-openapi`): request bodies and parameters reuse the validation schemas; response schemas live in each module's `*.openapi.ts`.
- `ENABLE_API_DOCS` (default on in development and off in production). When enabled in production the page is read-only (GET only).

### Implementation decisions

- **Generated, not hand-written:** validation and docs can't disagree.
- **Strict response schemas, checked by tests:** a real adoption flow is run and every response is parsed with its documented schema. A route missing from the docs, or a documented route that doesn't exist, also fails a test.
- **"Try it out" and CSRF:** in development the API's own origin (`http://localhost:PORT`) is added to the origins allowed to write, because the docs page is served by the API. Production never adds it.
- **Helmet:** the docs route drops `upgrade-insecure-requests` in development only (the page is plain http locally). Swagger UI needs no inline scripts, so `script-src 'self'` stays.
- `/api/docs/openapi.json` is sent without the `{ data }` envelope: it is a standard file for tools, not an API resource.

### Problems found and fixed

- **Root cause of the old "flaky" Vitest errors found.** "Vitest failed to find the runner" happens when the terminal reports the folder as `c:\...` (lower-case drive). Vitest then loads files twice. Earlier phases blamed the cache and Vitest 5; neither was the cause. `npm test` now starts Vitest through `scripts/vitest.mjs`, which uses an upper-case drive letter. Verified from the lower-case shell where it used to fail.
- Documented descriptions corrected against the code: removed cats return 404 even to their owner; the owner-only application list returns 404 (not 403) to others.

### Files created or changed

- New: `src/docs/openapi.common.ts`, `src/docs/openapi.ts`, `src/docs/docs.routes.ts`, `src/modules/*/*.openapi.ts` (10 files), `src/tests/openapi.test.ts`, `scripts/vitest.mjs`
- Changed: `src/app.ts`, `src/server.ts` (logs the docs URL), `src/config/env.ts` (`ENABLE_API_DOCS`, `writeOrigins`), `src/middleware/validateOrigin.ts`, `src/utils/commonSchemas.ts` (descriptions and examples), `package.json` (`zod-openapi`, `swagger-ui-express`, test scripts), `README.md`, `.env.example`
- Packages: `zod-openapi` ^6, `swagger-ui-express` ^5, `@types/swagger-ui-express` (dev). `npm audit`: 0 vulnerabilities.

### Verification

- `npm run typecheck`: passes. `npm test`: **14 files, 177 tests, all passing** (10 new).
- Built server started against Atlas: `/api/docs` loads, all Swagger UI assets return 200, the CSP allows them, `openapi.json` is served, a login from the docs origin reaches the API (401 for an unknown number) while another origin gets `CSRF_REJECTED`. Server stopped; nothing was written to Atlas.

## Phase 7: Final testing, security review and documentation (2026-12-12)

### Reviews done

- **Endpoints:** all 34 contract endpoints plus `/health` exist with the right method, path and protection. Every write route uses `authenticate` + the per-user write limiter; auth routes use the per-IP auth limiter; the Origin/CSRF check covers every write globally.
- **DTO privacy:** no DTO returns `passwordHash`, `tokenVersion` or another user's full name. Phone numbers appear only in the owner's view of a pending or accepted application (the applicant gave consent). Public user DTOs carry no id.
- **Authorization:** every service checks ownership or participation. Private records (applications, removed or adopted cats) return 404 to outsiders, so ids can't be probed. Changing a public listing you don't own returns 403 (the listing is public anyway). Participants who aren't allowed an action, such as an applicant trying to accept, also get 403.
- **Transactions and races:** apply, accept, cancel-accepted, confirm-receipt and cat delete run in transactions; state changes use conditional updates and return `409 STATE_CHANGED` with fresh data. Covered by race tests.
- **Indexes:** compared the models with the real Atlas database (`diffIndexes`); nothing missing or extra.
- **Code scans:** no raw `res.json`, no `console`, no TODOs, no generic status endpoint, no Multer/Redis/queues. `npm audit --omit=dev`: 0 vulnerabilities.

### Problems found and fixed

- **Unsafe production configuration could start.** `env.ts` now refuses to start in production without https `CORS_ORIGINS`, without `COOKIE_DOMAIN`, or with the placeholder `JWT_SECRET`.
- **Mongoose validation errors became 500.** If a schema rule fired that Zod hadn't caught, the client got "Something went wrong". The error handler now returns `400 VALIDATION_ERROR` with field paths.
- **No process-level crash handling.** `server.ts` now logs unhandled promise rejections and logs and exits on uncaught exceptions (the host restarts the process).

### Files created or changed

- `src/config/env.ts` (production checks; `loadEnv` exported for tests), `src/middleware/errorHandler.ts`, `src/server.ts`
- `src/tests/config.test.ts` (new: 11 tests for the env rules and error mapping)
- `README.md` (database models, full folder structure, deployment requirements), `.env.example`, this file

### Verification

- `npm run typecheck`: passes.
- `npm test`: **13 files, 167 tests, all passing.**
- `npm run build` compiles to `dist/` (tests excluded). The compiled server was started against Atlas: health `ok`/`connected`, stats, 404, a CSRF rejection and the Helmet headers all checked. Then stopped.

### Remaining configuration (deployment only)

See README → _Deployment requirements_: production env values, `TRUST_PROXY=1`, HTTPS, Atlas network access, a single instance.

## Phase 6: Happy Tails, homepage data and statistics (2026-12-12)

### Implemented

- `PUT /cats/:id/happy-tail` (publish or edit; requires `consent: true`; story 20–1000) and `DELETE /cats/:id/happy-tail` (unpublish, keeping the text). Owner of an **adopted** cat only.
- Public `GET /happy-tails` with only the approved fields (photos, cat name, city, adoption month, story), newest first, suspended owners hidden.
- `GET /stats` → `{ catsAdopted, catsAvailable, activeMembers }` from real queries, `null` below 10.
- `isRecentlyListed` on every cat card (available and created within 7 days).
- Owner listing view: `happyTail` and `canShareHappyTail`.
- `getSuspendedUserIds()` moved to `users/user.service.ts` and shared by cats, Happy Tails and stats.

### Implementation decisions

- **Recently listed has no new endpoint or query parameter.** The approved API contract has no homepage endpoint and `GET /cats` has a fixed parameter list, so the server calculates `isRecentlyListed` on each card instead. The homepage calls `GET /cats?sort=newest` and shows the flagged cards. Urgent cats use the existing `?urgent=true&sort=urgent`.
- **Publishing doesn't change the cat's `updatedAt`** (`timestamps: false`). Only the four `happyTail` fields change, as the spec requires.
- **`publishedAt` is kept when editing** an already-published story, and set again when republishing after an unpublish.
- **Publishing on a non-adopted cat → 409 `STATE_CHANGED`**; non-owner → 403; unpublishing with no story → 404.
- **`catsAdopted` counts every adopted cat**, including those of owners suspended later: a completed adoption is a historical fact. `catsAvailable` uses the same visibility rules as search.
- **`adoptionMonth` is `YYYY-MM`**; the exact adoption date isn't public.

### Files created or changed

- New: `src/modules/happyTails/happyTail.{validation,service,controller,routes}.ts`
- New: `src/modules/stats/stats.{service,controller,routes}.ts`
- New: `src/tests/happyTails.test.ts`
- Changed: `src/app.ts` (new routes), `src/modules/cats/cat.{dto,service}.ts` (`isRecentlyListed`, owner `happyTail`, shared suspended-users helper), `src/modules/users/user.service.ts` (`getSuspendedUserIds`), `README.md`

### Verification

- `npm run typecheck` passes with 0 errors.
- `npm test`: **156/156 tests pass** in 12 files (13 new). 3 of 3 full runs passed.
- Against **Atlas**: publish → public list shows only the approved fields with no owner name; adoption fields and the cat's `updatedAt` unchanged; unpublish removes it from the public list; `/stats` returns all `null` (fewer than 10 of everything yet). Test data removed afterwards.

### Missing external configuration

- None.

## Phase 5: Favourites (2026-12-12)

### Implemented

- `Favourite` model `{ userId, catId, createdAt }` with a unique `{ userId, catId }` index and a `{ userId, createdAt }` index for the list.
- `PUT /users/me/favourites/:catId`: idempotent add (atomic upsert; a duplicate-key error from simultaneous requests is treated as success). Own cat → 403. Deleted, adopted, suspended-owner or unknown cat → 404. Reserved cats can be saved.
- `DELETE /users/me/favourites/:catId`: idempotent, always 204, works for cats that were deleted or adopted after saving.
- `GET /users/me/favourites`: paginated, newest first, each with `availability` (`available`/`reserved`/`adopted`/`removed`) and a small cat summary.
- `isSaved` on `GET /cats/:id` (false when logged out, and for the owner).

### Implementation decisions

- **PUT returns 200 `{ catId, isSaved: true }`** rather than 201 or 204, so a repeated request gets the same answer.
- **"removed" hides the reason.** A deleted listing and one hidden because its owner was suspended look the same, so suspensions aren't revealed.
- **Unavailable saved cats keep a summary** (name, breed, primary photo, city/state) so the user can recognise what they're removing.

### Problems found and fixed

- **One full test run failed in `database.test.ts`** (1 file failed, 2 tests skipped). That file starts its own MongoDB instances and still had the default 10-second start-up limit. It now has the same 60-second limit as every other test database. Afterwards: 9 of 9 full runs passed.

### Files created or changed

- New: `src/modules/favourites/favourite.{model,validation,service,controller,routes}.ts`, `src/tests/favourites.test.ts`
- Changed: `src/app.ts` (favourites route), `src/modules/cats/cat.{service,dto}.ts` (`isSaved`), `src/tests/database.test.ts` (start-up limit), `README.md`

### Verification

- `npm run typecheck` passes with 0 errors.
- `npm test`: **143/143 tests pass** in 11 files (11 new). Consistent across repeated runs.
- Against **Atlas**: 3 simultaneous saves → all 200, 1 stored; unique index present; `isSaved: true`; list shows availability; own cat → 403; removing twice → 204, 204. Test data removed afterwards.

### Missing external configuration

- None.

## Phase 4: Applications and the adoption lifecycle (2026-12-12)

### Implemented

- `Application` model with the approved fields, a **partial unique index** `{ catId, applicantId }` where `isActive: true`, and indexes for owner lists, my applications and the dashboard.
- Apply (`POST /cats/:id/applications`): mandatory phone consent; `ownerId` and `contactPhone` taken from the server; own, unavailable, deleted and suspended-owner cats blocked; duplicate active application → 409 `DUPLICATE_RESOURCE`; re-applying after rejection or cancellation allowed.
- Lifecycle endpoints: accept, reject, withdraw, cancel, confirm-handover, confirm-receipt, and `POST /cats/:id/reopen`. `DELETE /cats/:id` now rejects pending applications (`listing_removed`).
- **Transactions** for apply, accept, cancel (accepted), confirm-receipt and listing removal (`utils/transaction.ts`).
- Role-aware DTO: `viewerRole`, `allowedActions`, `nextActor`, `stage`, `timeline`, `cancellation` labels, cat summary, `counterpart`, and phone privacy after terminal states.
- `GET /applications/:id`, `GET /cats/:id/applications` (owner), `GET /users/me/applications?group=active|past`.
- `GET /users/me/dashboard` → `{ yourTurn, waiting }`, including "Needs your decision" listings.
- Cat details: `activeApplicationId` for the viewer; adopted cats visible to the adopter. My listings: `pendingApplications` count.

### Implementation decisions

- **Expected state in every update filter.** For example, accept only matches `status: "pending"`. A request that arrives late changes nothing and gets 409 `STATE_CHANGED` with the fresh application in `error.details`.
- **Apply writes to the cat inside its transaction** (it updates `updatedAt`), so it conflicts with a simultaneous acceptance or removal. MongoDB retries one of them, so an application can never stay pending on a cat that was just reserved. Because of this, `updatedAt` is no longer included in cat responses.
- **403 vs 404:** someone unrelated to an application gets 404 (it "doesn't exist" for them). The other party trying the wrong action, such as the applicant trying to accept, gets 403.
- **Cancellation labels** use `cancelledFrom` and `cancelledBy` only, never `decidedAt`. The owner sees the applicant's full name ("Cancelled by Ravi Shankar"); the applicant sees the owner's display name ("Cancelled by Ananya K.").
- **Dashboard items are per application** (no grouping per cat), oldest-waiting first.
- **`rejectionReason` is returned raw** (`owner_decision`, `another_accepted`, `listing_removed`); the frontend chooses the wording.

### Problems found and fixed

- **Intermittent Vitest 5.1.2 loading failures** (whole run fails with "Vitest failed to find the runner" or "reading 'config'"). Seen 4 times across Phases 2–4. Disabling Vitest 5's file cache did _not_ fix it. **Switched to Vitest 4.1.12** (the maintained stable line). Afterwards: 3 of 3 full runs passed, with source files changed before each run, the situation that used to fail.
- **Temporary test MongoDB failed to start within 10 s once** (the machine was busy). Run directly, it starts in about 5 s. The start-up limit is now 60 s, and a locked leftover temp folder was removed.

### Files created or changed

- New: `src/modules/applications/application.{model,dto,validation,service,controller,routes}.ts`
- New: `src/modules/dashboard/dashboard.{service,controller,routes}.ts`
- New: `src/utils/transaction.ts`, `src/tests/applications.test.ts`
- Changed: `src/modules/cats/cat.{service,dto,controller,routes}.ts` (delete transaction, reopen, activeApplicationId, adopter access, pending counts, no `updatedAt`), `src/app.ts` (new routes), `src/tests/helpers/testDatabase.ts` (60 s start-up limit), `vitest.config.mts`, `package.json` (Vitest 4), `README.md`

### Verification

- `npm run typecheck` passes with 0 errors.
- `npm test`: **132/132 tests pass** in 10 files (33 new: full lifecycle, privacy, labels and timelines, dashboard, transaction rollback, and 4 race-condition tests with simultaneous requests).
- Against **real Atlas and Cloudinary**: 3 users; cat created; 2 applications; accept (competitor → `another_accepted`; new applications blocked with 409); confirm handover; confirm receipt → cat `adopted`, `acceptedApplicationId` still pointing to the completed application; the adopter can view the cat and a stranger gets 404. All test data was removed afterwards.

### Missing external configuration

- None.

## Phase 3: Cats and Cloudinary uploads (2026-12-12)

### Implemented

- `Cat` model with all approved fields, enums, 1–5 photos, soft delete, `acceptedApplicationId` (default null), `happyTail` sub-document (used in Phase 6), and indexes for search, state, owner listings and urgency.
- Cat endpoints: `GET /cats` (search, filters, pagination, newest/oldest/urgent sort), `POST /cats`, `GET /cats/:id`, `PATCH /cats/:id`, `DELETE /cats/:id`, `GET /cats/:id/similar`, `GET /users/me/cats`.
- Server-calculated `urgencyActive` (unexpired and available). Expired urgency is hidden publicly. The owner still sees it as `urgencySettings`.
- Read-only rules: adopted, or reserved with an accepted application, returns 409 `STATE_CHANGED` with the fresh listing. Reserved with `acceptedApplicationId: null` can be edited or removed, and is flagged `needsDecision`.
- Owner `allowedActions` (`edit`, `delete`, `reopen`) on owner views.
- Suspended owners' listings are hidden from search, details and similar cats.
- `optionalAuthenticate` middleware for public routes that personalise (`isOwner`).
- Public user DTO for cat details (no full name or phone; includes completed rehomings).
- Signed Cloudinary uploads (`POST /uploads/signature`), server-side verification of every new image (owner folder, JPG/PNG/WebP, 2 MB), and deletion of replaced or removed images.
- Profile photo set via `PATCH /users/me { photo: { publicId } }`. `DELETE /users/me/photo` now also deletes the file from Cloudinary.

### Implementation decisions

- **Clients send only `publicId`** for images. The server gets the URL from Cloudinary, so a client can't attach an arbitrary URL.
- **The 2 MB limit is enforced at save time** through Cloudinary's Admin API, because a signed upload can restrict folder and format but not file size.
- **Suspended owners** are excluded with `ownerId: { $nin: <suspended user ids> }`. Suspensions are rare, so the list is small, and no `ownerActive` field is duplicated onto cats.
- **Search text** is regex-escaped and matched case-insensitively. Exact-match filters (city, breed) are also case-insensitive.
- **Edits and deletes use a conditional update** that repeats the "editable" rule, so a listing reserved at the same moment can't be overwritten (409 instead).
- **Adopted cat details** are visible only to the owner for now. Phase 4 adds the adopter.
- **Removed listing photos are deleted from Cloudinary**; soft-deleted listings keep their photos (history, and Happy Tails later).
- **Services in the cats module return DTOs**, because responses combine several collections (cat, owner, counts).

### Deferred to Phase 4 (explicitly)

- Rejecting pending applications with `listing_removed` when a cat is deleted (needs the Application model; it will run in the same transaction as the delete).
- `POST /cats/:id/reopen`, `GET /cats/:id/applications`, and `activeApplicationId` on cat details. (`isSaved` comes in Phase 5.)
- Letting the adopter view an adopted cat's details.

### Problems found and fixed

- **Cloudinary API key lacked upload permission** (403 "missing permissions"). The product owner updated the key's role; uploads now work.
- **`import { v2 } from "cloudinary"` was undefined under Vitest** (CommonJS package). Switched to the default import in `config/cloudinary.ts`.
- **TypeScript:** the shared `EDITABLE_FILTER` needed an explicit `QueryFilter<CatRecord>` type; `User.distinct` returns `unknown[]`; dynamic imports in tests need `.js` extensions under NodeNext.
- **Intermittent test-loader failures** right after many file edits ("reading 'config'", "failed to find the runner"). Five later runs, including one from a cleared cache, all passed. Workaround documented in the README.

### Files created or changed

- New: `src/config/cloudinary.ts`, `src/utils/mongooseSchemas.ts`
- New: `src/modules/cats/cat.{model,dto,validation,service,controller,routes}.ts`
- New: `src/modules/uploads/upload.{service,validation,controller,routes}.ts`
- New: `src/tests/cats.test.ts`, `src/tests/uploads.test.ts`, `src/tests/helpers/cats.ts`
- Changed: `src/app.ts` (cat, my-cats and upload routes), `src/config/env.ts` (Cloudinary vars now required), `src/middleware/authenticate.ts` (`optionalAuthenticate`), `src/modules/users/user.{model,dto,validation,service}.ts` (shared sub-schemas, public DTO, profile photo), `src/tests/setupEnv.ts`, `README.md`

### Verification

- `npm run typecheck` passes with 0 errors.
- `npm test`: **99/99 tests pass** in 9 files (5 consecutive full runs).
- Real Cloudinary: signed upload succeeds; an upload with a tampered folder is rejected by Cloudinary (401); verification accepts the owner and rejects other users; delete works.
- Full flow against **real Atlas and Cloudinary**: register → signature → upload 2 photos → create urgent cat (201, `urgencyActive: true`, URL from Cloudinary) → public detail (no phone, display name "Smoke T.") → search finds it → edit removes a photo (also deleted from Cloudinary) → delete (204, then 404, document kept with `deletedAt`). All test data was removed afterwards.

### Missing external configuration

- None.

## Phase 2: Authentication and users (2026-12-12)

### Implemented

- `User` model: E.164 phone (unique), bcrypt `passwordHash` (`select: false`), `tokenVersion`, location (country `IN`), bio, photo, status (`active`/`suspended`), timestamps.
- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`.
- JWT session in the HTTP-only `ph_session` cookie (Lax, 7 days, Secure and `.pawhome.in` in production).
- `authenticate` middleware: checks the token signature, expiry, the current `tokenVersion` and suspension against the database on every request, and clears the cookie when the session is invalid.
- `GET /users/me`, `PATCH /users/me` (fullName, location, bio), `DELETE /users/me/photo`, `PATCH /users/me/password` (verifies the current password, increments `tokenVersion`, issues a new cookie, returns 204).
- Rate limiting: 10/min per IP on `/auth/*`, 60/min per user on write routes (configurable).
- Current-user DTO and the display-name rule (first name + last initial).
- Shared Zod schemas: phone normalization, password rules, full name, the 36 states/UTs, ObjectId.

### Implementation decisions

- **Wrong current password → 400** (field `body.currentPassword`), not 401, so the frontend doesn't treat it as an expired session and log the user out.
- **Login timing:** an unknown phone still runs a bcrypt comparison against a dummy hash, so response time doesn't reveal registered numbers. The suspension status is checked only after the password matches.
- **Password byte limit:** besides 8–64 characters, a password must fit in bcrypt's 72-byte input limit (matters only for non-English characters).
- **`utils/session.ts`** replaces the suggested `generateToken.ts`, because it holds token signing _and_ the cookie set/clear helpers, which must share the same options.
- **`users/user.dto.ts`** was added to hold the explicit DTO mappers.
- **Password change uses a conditional update** on `tokenVersion`, so two simultaneous changes can't both succeed.

### Deferred to Phase 3 (explicitly)

- **Setting a profile photo** through `PATCH /users/me`: the backend must first verify the Cloudinary upload (owner folder, format, 2 MB). This comes with the signed-upload module.
- **Deleting the image file from Cloudinary** when the photo is removed. For now `DELETE /users/me/photo` removes the photo from the profile only.
- **Public user DTO** (completed rehomings count needs the Cat model). It's only used inside cat details.

### Files created or changed

- New: `src/modules/auth/auth.{routes,controller,service,validation}.ts`
- New: `src/modules/users/user.{model,dto,routes,controller,service,validation}.ts`
- New: `src/middleware/authenticate.ts`, `src/middleware/rateLimiter.ts`
- New: `src/utils/session.ts`, `src/utils/commonSchemas.ts`
- New: `src/tests/auth.test.ts`, `users.test.ts`, `rateLimit.test.ts`, `helpers/testDatabase.ts`, `helpers/auth.ts`
- Changed: `src/app.ts` (cookie-parser, auth and user routes), `src/config/env.ts` (bcrypt and rate-limit settings; named dotenv import), `src/types/express.d.ts` (`req.user`), `src/tests/setupEnv.ts`, `.env.example`, `README.md`
- `.env`: added the `pawhome` database name to `MONGODB_URI` (it had none, so data would have gone to `test`).

### Verification

- `npm run typecheck` passes with 0 errors.
- `npm test`: **55/55 tests pass** in 7 files.
- Manual check against the **real Atlas cluster**: register → `/users/me` → change password (204) → old cookie rejected (401) → new cookie accepted (200) → logout (204). The test user was deleted afterwards.

### Missing external configuration

- None. MongoDB Atlas and Cloudinary are configured in `.env`.

## Phase 1: Project foundation (2026-12-12)

### Implemented

- TypeScript project setup (module `NodeNext`, strict mode) and npm scripts.
- Environment validation with Zod (`src/config/env.ts`). Startup fails fast with a clear message.
- pino structured logging, with cookies and passwords redacted.
- MongoDB connection that **refuses standalone servers** (no transaction support).
- Express app: Helmet, credentialed CORS allowlist, Origin/Referer CSRF check plus a JSON-only write check, a 100 kb JSON body limit, a 404 handler and a central error handler using the approved `{ error: { code, message, fields } }` shape.
- `validateRequest` Zod middleware (body, query and params; results on `req.validated`).
- `ApiError` and `sendData`/`sendNoContent` response helpers.
- `GET /api/v1/health` returns 200 when connected and 503 when not.
- `.env.example`, a local `.env` (generated JWT secret, MongoDB placeholder), `.gitignore`, README.

### Files created or changed

- `package.json` (scripts, dependencies), `tsconfig.json`, `tsconfig.build.json`, `vitest.config.mts`
- `.env.example`, `.env` (local only, git-ignored), `.gitignore`, `README.md`, `DEVELOPMENT_PROGRESS.md`
- `src/app.ts`, `src/server.ts`
- `src/config/env.ts`, `src/config/logger.ts`, `src/config/database.ts`
- `src/middleware/validateOrigin.ts`, `validateRequest.ts`, `errorHandler.ts`, `notFound.ts`
- `src/utils/ApiError.ts`, `src/utils/ApiResponse.ts`
- `src/types/express.d.ts`
- `src/modules/health/health.routes.ts`
- `src/tests/setupEnv.ts`, `app.test.ts`, `validateOrigin.test.ts`, `validateRequest.test.ts`, `database.test.ts`

### Deviations from the suggested structure (with reasons)

- **No `asyncHandler.ts`:** Express 5 forwards errors from async handlers by itself, so the wrapper would be dead code.
- **Added `config/logger.ts`:** the logger is shared by the app, the database code and the error handler.
- **Added `modules/health/`:** a small health-check route. It has no business logic, so it has no controller or service.
- **`config/cloudinary.ts` and `middleware/authenticate.ts`, `rateLimiter.ts`** are created in the phases that use them (3 and 2).

### Verification

- `npm run typecheck` passes with 0 errors.
- `npm test`: **22/22 tests pass** in 4 files (app foundation, CORS, CSRF origin/content-type, request validation, database connection).
- Compiled server started against a temporary MongoDB replica set: health returned `200 connected`, and a write with no Origin returned `403 CSRF_REJECTED`.
- Startup against an unreachable database and with a missing `MONGODB_URI` exits with a clear fatal error.

### Missing external configuration

- (Resolved in Phase 2) `MONGODB_URI` configured.
- (Resolved) Cloudinary credentials configured.

### Next steps

- Phase 2: User model, register, login and logout, JWT cookie, authentication middleware, token version, suspension checks, profile endpoints, password change, rate limiting, tests.

## Next steps

- Commit everything to git (one commit, as agreed), then deploy using the README checklist.
- Frontend integration.

## Earlier next-steps note (Phase 6, done)

- Phase 6: Happy Tails publish/edit (`PUT /cats/:id/happy-tail`) and unpublish (`DELETE`), public `GET /happy-tails`, recently listed and urgent cats for the homepage, `GET /stats` (cats adopted, cats available, active members; `null` below 10), tests.

## Earlier next-steps note (Phase 5, done)

- Phase 5: Favourite model (unique `{ userId, catId }`), idempotent PUT/DELETE `/users/me/favourites/:catId`, GET list with current cat status, own-cat blocked, unavailable cats handled, `isSaved` on cat details, tests.

## Earlier next-steps note (Phase 4, done)

- Phase 4: Application model (partial unique index), apply, owner application list, role-aware application details with allowedActions/nextActor/timeline, accept (transaction) and reject, withdraw, accepted cancellation, reopen/remove decision (delete rejects pending applications), handover and receipt confirmation (transaction), STATE_CHANGED race handling, dashboard groups, phone privacy, tests.
