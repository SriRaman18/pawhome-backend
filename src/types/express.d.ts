// Adds our own properties to Express's Request type.
import "express";

declare global {
  namespace Express {
    interface Request {
      /**
       * Values that passed Zod validation (set by validateRequest).
       * Controllers cast these to the schema's inferred type, e.g.
       *   const body = req.validated.body as CreateCatInput;
       */
      validated: {
        body: unknown;
        query: unknown;
        params: unknown;
      };

      /** The logged-in user, set by the authenticate middleware. */
      user?: {
        id: string;
      };
    }
  }
}

export {};
