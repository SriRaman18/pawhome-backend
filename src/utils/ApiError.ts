/**
 * An error we throw on purpose, carrying the HTTP status and a stable error code.
 * Services throw these; the central error handler turns them into the approved
 * response shape: { "error": { "code", "message", "fields"? } }.
 */

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "DUPLICATE_RESOURCE"
  | "STATE_CHANGED"
  | "CSRF_REJECTED"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMIT_EXCEEDED"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_SERVER_ERROR";

export type FieldError = {
  path: string;
  message: string;
};

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly fields?: FieldError[];
  // Optional extra payload, e.g. a fresh copy of a resource after a STATE_CHANGED conflict.
  readonly details?: unknown;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    options: { fields?: FieldError[]; details?: unknown } = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.fields = options.fields;
    this.details = options.details;
  }

  static validation(message: string, fields: FieldError[] = []) {
    return new ApiError(400, "VALIDATION_ERROR", message, { fields });
  }

  static unauthorized(message = "Authentication required") {
    return new ApiError(401, "UNAUTHORIZED", message);
  }

  static forbidden(message = "You are not allowed to do this") {
    return new ApiError(403, "FORBIDDEN", message);
  }

  static notFound(message = "Resource not found") {
    return new ApiError(404, "NOT_FOUND", message);
  }

  static duplicate(message: string) {
    return new ApiError(409, "DUPLICATE_RESOURCE", message);
  }

  static stateChanged(message: string, details?: unknown) {
    return new ApiError(409, "STATE_CHANGED", message, { details });
  }
}
