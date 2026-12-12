import { z } from "zod";
import { objectIdSchema } from "../../utils/commonSchemas";

function requiredText(label: string, min: number, max: number) {
  return z
    .string()
    .trim()
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`);
}

function optionalText(label: string, max: number) {
  return z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .transform((value) => (value === "" ? undefined : value))
    .optional();
}

// The client sends only the answers and consent. catId comes from the URL; applicantId
// from the session; ownerId and contactPhone are looked up on the server.
export const applySchema = z
  .object({
    answers: z
      .object({
        motivation: requiredText("Motivation", 50, 1000),
        experience: requiredText("Experience", 20, 1000),
        homeEnvironment: requiredText("Home environment", 50, 1000),
        existingPets: optionalText("Existing pets", 500),
        longTermPlan: requiredText("Long-term plan", 50, 1000),
        message: optionalText("Message", 1000),
      })
      .strict(),
    phoneConsent: z.literal(true, {
      message: "You must agree to share your phone number with the cat's owner",
    }),
  })
  .strict();

export const applicationIdParamsSchema = z.object({ id: objectIdSchema }).strict();

export const myApplicationsQuerySchema = z
  .object({
    group: z.enum(["active", "past"]).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export type ApplyInput = z.infer<typeof applySchema>;
export type ApplicationIdParams = z.infer<typeof applicationIdParamsSchema>;
export type MyApplicationsQuery = z.infer<typeof myApplicationsQuerySchema>;
