import { z } from "zod";
import { objectIdSchema } from "../../utils/commonSchemas";

export const publishHappyTailSchema = z
  .object({
    story: z
      .string()
      .trim()
      .min(20, "Story must be at least 20 characters")
      .max(1000, "Story must be at most 1000 characters"),
    // Publishing makes the story public immediately, so the owner must agree explicitly.
    consent: z.literal(true, { message: "You must agree to publish this story publicly" }),
  })
  .strict();

export const happyTailCatParamsSchema = z.object({ id: objectIdSchema }).strict();

export const listHappyTailsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .strict();

export type PublishHappyTailInput = z.infer<typeof publishHappyTailSchema>;
export type HappyTailCatParams = z.infer<typeof happyTailCatParamsSchema>;
export type ListHappyTailsQuery = z.infer<typeof listHappyTailsQuerySchema>;
