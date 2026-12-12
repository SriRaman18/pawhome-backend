import type { NextFunction, Request, Response } from "express";
import type { ZodType } from "zod";
import { ApiError, type FieldError } from "../utils/ApiError";

/**
 * Validates the request body, query string and route params with Zod schemas.
 * On success the cleaned values are stored on `req.validated`, so controllers
 * read only validated data. On failure it responds 400 VALIDATION_ERROR with
 * a list of the fields that failed.
 *
 * Usage in a route:
 *   router.post("/cats", validateRequest({ body: createCatSchema }), controller.create)
 */

type RequestSchemas = {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
};

export function validateRequest(schemas: RequestSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const fields: FieldError[] = [];
    const validated: Request["validated"] = { body: undefined, query: undefined, params: undefined };

    for (const part of ["params", "query", "body"] as const) {
      const schema = schemas[part];
      if (!schema) {
        continue;
      }

      const result = schema.safeParse(req[part] ?? {});
      if (result.success) {
        validated[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          fields.push({
            path: [part, ...issue.path.map(String)].join("."),
            message: issue.message,
          });
        }
      }
    }

    if (fields.length > 0) {
      next(ApiError.validation("Validation failed", fields));
      return;
    }

    req.validated = validated;
    next();
  };
}
