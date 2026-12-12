import type { ZodOpenApiPathsObject } from "zod-openapi";
import { errors, jsonBody, noContent, ok } from "../../docs/openapi.common";
import { currentUserSchema } from "../users/user.openapi";
import { loginSchema, registerSchema } from "./auth.validation";

const SESSION_NOTE = "Sets the `ph_session` HTTP-only cookie (7 days). The browser sends it on later requests.";

export const authPaths: ZodOpenApiPathsObject = {
  "/auth/register": {
    post: {
      tags: ["Auth"],
      summary: "Create an account (and log in)",
      description: `${SESSION_NOTE} Limited to 10 requests per minute per IP across all /auth routes.`,
      requestBody: jsonBody(registerSchema),
      responses: {
        ...ok("Account created and logged in", currentUserSchema, 201),
        ...errors(400, 403, 409, 429),
      },
    },
  },
  "/auth/login": {
    post: {
      tags: ["Auth"],
      summary: "Log in",
      description: `${SESSION_NOTE} **In Swagger UI, call this first**: the other "Try it out" calls then run as this user.`,
      requestBody: jsonBody(loginSchema),
      responses: {
        ...ok("Logged in", currentUserSchema),
        ...errors(400, 401, 403, 429),
      },
    },
  },
  "/auth/logout": {
    post: {
      tags: ["Auth"],
      summary: "Log out",
      description: "Clears the session cookie. Always succeeds, even when not logged in.",
      responses: { ...noContent("Logged out"), ...errors(403, 429) },
    },
  },
};
