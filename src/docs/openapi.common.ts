import { z } from "zod";
import type { ZodOpenApiResponsesObject } from "zod-openapi";
import { INDIAN_STATES } from "../utils/commonSchemas";

/**
 * Building blocks shared by every module's `*.openapi.ts` file.
 *
 * Response schemas are written with z.strictObject: an undocumented field makes
 * them fail. The OpenAPI test parses real responses with them, so the docs can't
 * drift away from what the API actually returns.
 */

// ---------- Small reusable fields ----------

export const idField = z
  .string()
  .regex(/^[a-f0-9]{24}$/)
  .meta({ example: "665f1c2a9b1e4a0012345678" });
export const dateTimeField = z.iso.datetime().meta({ example: "2026-12-12T10:30:00.000Z" });
export const photoUrlSchema = z.strictObject({ url: z.url() });
export const imageSchema = z.strictObject({ url: z.url(), publicId: z.string() }).meta({ id: "Image" });
export const publicLocationSchema = z
  .strictObject({ city: z.string(), state: z.enum(INDIAN_STATES) })
  .meta({ id: "PublicLocation" });

export const paginationSchema = z
  .strictObject({
    page: z.int().min(1),
    limit: z.int().min(1),
    total: z.int().min(0),
    totalPages: z.int().min(0),
  })
  .meta({ id: "Pagination" });

/** `{ items: [...], pagination: {...} }`, used by every paginated list. */
export function paginated<T extends z.ZodType>(item: T) {
  return z.strictObject({ items: z.array(item), pagination: paginationSchema });
}

// ---------- Success responses ----------

/** Every successful response is wrapped as `{ "data": ... }`. */
export function dataEnvelope<T extends z.ZodType>(schema: T) {
  return z.strictObject({ data: schema });
}

/** A success response: `ok("The cat", catSchema)` or `ok("Created", catSchema, 201)`. */
export function ok(description: string, schema: z.ZodType, status: 200 | 201 = 200): ZodOpenApiResponsesObject {
  return {
    [status]: {
      description,
      content: { "application/json": { schema: dataEnvelope(schema) } },
    },
  };
}

export function noContent(description: string): ZodOpenApiResponsesObject {
  return { 204: { description } };
}

// ---------- Error responses ----------

export const ERROR_CODES = [
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "DUPLICATE_RESOURCE",
  "STATE_CHANGED",
  "CSRF_REJECTED",
  "UNSUPPORTED_MEDIA_TYPE",
  "PAYLOAD_TOO_LARGE",
  "RATE_LIMIT_EXCEEDED",
  "SERVICE_UNAVAILABLE",
  "INTERNAL_SERVER_ERROR",
] as const;

export const errorResponseSchema = z
  .strictObject({
    error: z.strictObject({
      code: z.enum(ERROR_CODES),
      message: z.string(),
      fields: z
        .array(z.strictObject({ path: z.string().meta({ example: "body.phone" }), message: z.string() }))
        .optional()
        .meta({ description: "Only on VALIDATION_ERROR: one entry per invalid field." }),
      details: z
        .unknown()
        .optional()
        .meta({ description: "Only on STATE_CHANGED: the fresh resource, so the screen can update." }),
    }),
  })
  .meta({ id: "ErrorResponse" });

const ERROR_DESCRIPTIONS = {
  400: "`VALIDATION_ERROR`: the request is invalid. `fields` lists every problem.",
  401: "`UNAUTHORIZED`: not logged in, or the session expired. Log in again.",
  403: "`FORBIDDEN` (not allowed, or account suspended) or `CSRF_REJECTED` (request not sent from an allowed origin).",
  404: "`NOT_FOUND`: it doesn't exist, or you are not allowed to know it exists.",
  409: "`DUPLICATE_RESOURCE` or `STATE_CHANGED`: someone else changed it first. `details` holds the fresh data.",
  429: "`RATE_LIMIT_EXCEEDED`: too many requests. Wait a minute.",
  503: "`SERVICE_UNAVAILABLE`: the database is not connected.",
} as const;

export type ErrorStatus = keyof typeof ERROR_DESCRIPTIONS;

/** Documents the error statuses an endpoint can return: `errors(400, 401, 404)`. */
export function errors(...statuses: ErrorStatus[]): ZodOpenApiResponsesObject {
  return Object.fromEntries(
    statuses.map((status) => [
      status,
      {
        description: ERROR_DESCRIPTIONS[status],
        content: { "application/json": { schema: errorResponseSchema } },
      },
    ]),
  );
}

// ---------- Request helpers ----------

export function jsonBody(schema: z.ZodType) {
  return { required: true, content: { "application/json": { schema } } };
}

/** The session cookie. Log in with POST /auth/login and the browser sends it automatically. */
export const loggedIn: Array<Record<string, string[]>> = [{ cookieAuth: [] }];
/** Works logged out too; the response is personalised when logged in. */
export const optionallyLoggedIn: Array<Record<string, string[]>> = [{}, { cookieAuth: [] }];
