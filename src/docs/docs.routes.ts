import { Router } from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { env } from "../config/env";
import { buildOpenApiDocument } from "./openapi";

/**
 * Swagger UI at /api/docs and the raw OpenAPI JSON at /api/docs/openapi.json.
 * Mounted only when env.apiDocsEnabled (on by default outside production).
 */
export function createDocsRouter(): Router {
  const document = buildOpenApiDocument();
  const router = Router();

  // The page is served over plain http locally, so the "upgrade to https" rule
  // from the global Helmet policy would break its scripts. Keep it in production.
  router.use(
    helmet.contentSecurityPolicy({
      useDefaults: true,
      directives: { upgradeInsecureRequests: env.isProduction ? [] : null },
    }),
  );

  // The OpenAPI file itself, for tools such as Postman or client generators.
  // It is not an API resource, so it is sent as-is (no { data } envelope).
  router.get("/openapi.json", (_req, res) => {
    res.json(document);
  });

  const options: swaggerUi.SwaggerUiOptions = {
    customSiteTitle: "PawHome API docs",
    swaggerOptions: {
      // Send the session cookie with "Try it out" requests.
      withCredentials: true,
      // Don't send the spec to the public swagger.io validator.
      validatorUrl: null,
      docExpansion: "list",
      displayRequestDuration: true,
      // In production (if ever enabled) the docs are read-only: no writes from the docs page.
      supportedSubmitMethods: env.isProduction ? ["get"] : ["get", "post", "put", "patch", "delete"],
    },
  };
  router.use("/", swaggerUi.serveFiles(document, options), swaggerUi.setup(document, options));

  return router;
}
