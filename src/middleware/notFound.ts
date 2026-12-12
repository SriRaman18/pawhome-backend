import type { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/ApiError";

// Runs when no route matched the request.
export function notFound(req: Request, _res: Response, next: NextFunction): void {
  next(ApiError.notFound(`Route ${req.method} ${req.path} not found`));
}
