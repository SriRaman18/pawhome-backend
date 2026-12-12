import type { Response } from "express";

/**
 * Helpers that keep every success response in the approved shape: { "data": ... }.
 * Controllers use these instead of calling res.json() with ad-hoc objects.
 */

export function sendData(res: Response, statusCode: number, data: unknown): void {
  res.status(statusCode).json({ data });
}

export function sendNoContent(res: Response): void {
  res.status(204).end();
}
