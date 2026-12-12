import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { logger } from "../config/logger";
import { ApiError } from "../utils/ApiError";

/**
 * The single place where errors become HTTP responses.
 *
 * Every error ends up here (Express 5 forwards errors thrown in async handlers
 * automatically). Known errors are mapped to the approved shape:
 *   { "error": { "code", "message", "fields"? } }
 * Anything unexpected becomes a generic 500. Stack traces and database internals
 * are logged on the server but never sent to the client.
 */

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }

  if (error instanceof ZodError) {
    return ApiError.validation(
      "Validation failed",
      error.issues.map((issue) => ({ path: issue.path.map(String).join("."), message: issue.message })),
    );
  }

  // Errors raised by Express's JSON body parser.
  if (typeof error === "object" && error !== null && "type" in error) {
    if (error.type === "entity.parse.failed") {
      return ApiError.validation("Request body is not valid JSON");
    }
    if (error.type === "entity.too.large") {
      return new ApiError(413, "PAYLOAD_TOO_LARGE", "Request body is too large");
    }
  }

  // A database-level rule rejected the data (normally Zod catches this first).
  if (error instanceof mongoose.Error.ValidationError) {
    return ApiError.validation(
      "Validation failed",
      Object.values(error.errors).map((fieldError) => ({
        path: `body.${fieldError.path}`,
        message: fieldError.message,
      })),
    );
  }

  // A value that is not a valid MongoDB id reached a query (normally Zod catches this first).
  if (error instanceof mongoose.Error.CastError) {
    return ApiError.validation(`Invalid value for ${error.path}`);
  }

  // A unique index was violated (e.g. a phone number that is already registered).
  if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
    return ApiError.duplicate("This resource already exists");
  }

  return new ApiError(500, "INTERNAL_SERVER_ERROR", "Something went wrong");
}

// Express recognises an error handler by its four parameters, so `_next` must stay.
export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction): void {
  const apiError = toApiError(error);

  if (apiError.statusCode >= 500) {
    logger.error({ err: error, method: req.method, path: req.path }, "Unhandled error");
  }

  const body: Record<string, unknown> = {
    code: apiError.code,
    message: apiError.message,
  };
  if (apiError.fields && apiError.fields.length > 0) {
    body.fields = apiError.fields;
  }
  if (apiError.details !== undefined) {
    body.details = apiError.details;
  }

  res.status(apiError.statusCode).json({ error: body });
}
