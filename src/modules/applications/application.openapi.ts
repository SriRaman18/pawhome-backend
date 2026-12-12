import { z } from "zod";
import type { ZodOpenApiOperationObject, ZodOpenApiPathsObject } from "zod-openapi";
import {
  dateTimeField,
  errors,
  idField,
  jsonBody,
  loggedIn,
  ok,
  paginated,
  photoUrlSchema,
  publicLocationSchema,
} from "../../docs/openapi.common";
import { CAT_STATUSES } from "../cats/cat.model";
import { catIdParamsSchema } from "../cats/cat.validation";
import { APPLICATION_STATUSES, REJECTION_REASONS } from "./application.model";
import { applicationIdParamsSchema, applySchema, myApplicationsQuerySchema } from "./application.validation";

// ---------- Response schemas (mirror application.dto.ts) ----------

const applicationActionsSchema = z
  .strictObject({
    accept: z.boolean(),
    reject: z.boolean(),
    withdraw: z.boolean(),
    cancel: z.boolean(),
    confirmHandover: z.boolean(),
    confirmReceipt: z.boolean(),
  })
  .meta({
    id: "ApplicationActions",
    description: "Which buttons to show. The server decides; the frontend only renders.",
  });

const counterpartSchema = z
  .discriminatedUnion("role", [
    z.strictObject({
      role: z.literal("applicant"),
      fullName: z.string(),
      displayName: z.string(),
      photo: photoUrlSchema.nullable(),
      location: publicLocationSchema,
      memberSince: dateTimeField,
      contactPhone: z
        .string()
        .nullable()
        .meta({ description: "Shown to the owner only while the application is pending or accepted." }),
    }),
    z.strictObject({
      role: z.literal("owner"),
      displayName: z.string(),
      photo: photoUrlSchema.nullable(),
      location: publicLocationSchema,
      memberSince: dateTimeField,
    }),
  ])
  .meta({ id: "Counterpart", description: "The other party. The owner's phone is never shared." });

const applicationFields = {
  id: idField,
  viewerRole: z.enum(["owner", "applicant"]),
  status: z.enum(APPLICATION_STATUSES),
  stage: z.enum(["review", "handover", "receipt"]).nullable(),
  nextActor: z.enum(["owner", "applicant"]).nullable().meta({ description: "Whose turn it is. Null when finished." }),
  allowedActions: applicationActionsSchema,
  cat: z.strictObject({
    id: idField,
    name: z.string().nullable(),
    breed: z.string(),
    photo: photoUrlSchema.nullable(),
    location: publicLocationSchema,
    status: z.enum(CAT_STATUSES),
    isDeleted: z.boolean(),
  }),
  counterpart: counterpartSchema,
  rejectionReason: z.enum(REJECTION_REASONS).nullable(),
  cancellation: z
    .strictObject({
      by: z.enum(["applicant", "owner"]),
      from: z.enum(["pending", "accepted"]),
      at: dateTimeField.nullable(),
      label: z.string().meta({ example: "Withdrawn by you" }),
    })
    .nullable(),
  handover: z.strictObject({
    ownerConfirmedAt: dateTimeField.nullable(),
    applicantConfirmedAt: dateTimeField.nullable(),
  }),
  createdAt: dateTimeField,
  decidedAt: dateTimeField.nullable(),
  completedAt: dateTimeField.nullable(),
  updatedAt: dateTimeField,
};

/** The short version used in lists and the dashboard. */
export const applicationSummarySchema = z.strictObject(applicationFields).meta({ id: "ApplicationSummary" });

export const applicationDetailSchema = z
  .strictObject({
    ...applicationFields,
    answers: z.strictObject({
      motivation: z.string(),
      experience: z.string(),
      homeEnvironment: z.string(),
      existingPets: z.string().nullable(),
      longTermPlan: z.string(),
      message: z.string().nullable(),
    }),
    contactPhone: z.string().optional().meta({ description: "Only for the applicant: the number they shared." }),
    phoneConsentAt: dateTimeField,
    timeline: z.array(
      z.strictObject({
        type: z.enum([
          "applied",
          "accepted",
          "rejected",
          "withdrawn",
          "cancelled",
          "handover_confirmed",
          "receipt_confirmed",
          "completed",
        ]),
        at: dateTimeField,
      }),
    ),
  })
  .meta({ id: "ApplicationDetail" });

// ---------- Paths ----------

function transition(summary: string, description: string): { post: ZodOpenApiOperationObject } {
  return {
    post: {
      tags: ["Applications"],
      summary,
      description: `${description} No request body. If someone else changed the application first, the response is 409 \`STATE_CHANGED\` with the fresh application in \`error.details\`.`,
      security: loggedIn,
      requestParams: { path: applicationIdParamsSchema },
      responses: { ...ok("The updated application", applicationDetailSchema), ...errors(400, 401, 403, 404, 409, 429) },
    },
  };
}

export const applicationPaths: ZodOpenApiPathsObject = {
  "/cats/{id}/applications": {
    post: {
      tags: ["Applications"],
      summary: "Apply to adopt a cat",
      description:
        "`phoneConsent` must be `true`: your phone number is shared with the owner while the application is active. " +
        "One active application per cat; you can't apply to your own cat.",
      security: loggedIn,
      requestParams: { path: catIdParamsSchema },
      requestBody: jsonBody(applySchema),
      responses: {
        ...ok("Your new application", applicationDetailSchema, 201),
        ...errors(400, 401, 403, 404, 409, 429),
      },
    },
    get: {
      tags: ["Applications"],
      summary: "Applications for my cat (owner only)",
      description: "Newest first, including finished ones. For anyone but the owner the cat does not exist (404).",
      security: loggedIn,
      requestParams: { path: catIdParamsSchema },
      responses: {
        ...ok("Every application for this cat", z.array(applicationSummarySchema)),
        ...errors(400, 401, 404),
      },
    },
  },
  "/users/me/applications": {
    get: {
      tags: ["Applications"],
      summary: "Applications I sent",
      description: "`group=active` (pending/accepted) or `group=past`. Leave it out for all.",
      security: loggedIn,
      requestParams: { query: myApplicationsQuerySchema },
      responses: { ...ok("A page of your applications", paginated(applicationSummarySchema)), ...errors(400, 401) },
    },
  },
  "/applications/{id}": {
    get: {
      tags: ["Applications"],
      summary: "Application details (owner or applicant)",
      description: "Role-aware: each party sees what they may see. Anyone else gets 404.",
      security: loggedIn,
      requestParams: { path: applicationIdParamsSchema },
      responses: { ...ok("The application", applicationDetailSchema), ...errors(400, 401, 404) },
    },
  },
  "/applications/{id}/accept": transition(
    "Accept (owner)",
    "The cat becomes reserved and every other pending application is rejected with `another_accepted`.",
  ),
  "/applications/{id}/reject": transition("Reject (owner)", "Only while pending."),
  "/applications/{id}/withdraw": transition("Withdraw (applicant)", "Only while pending."),
  "/applications/{id}/cancel": transition(
    "Cancel an accepted arrangement (either party)",
    "Only before the owner confirms the handover. The owner then decides to reopen or remove the listing.",
  ),
  "/applications/{id}/confirm-handover": transition(
    "Confirm handover (owner)",
    "The owner confirms the cat was handed over. Then it's the applicant's turn.",
  ),
  "/applications/{id}/confirm-receipt": transition(
    "Confirm receipt (applicant)",
    "Completes the adoption: the application becomes `completed` and the cat `adopted`.",
  ),
};
