import { z } from "zod";
import { fullNameSchema, locationSchema, passwordSchema, phoneSchema } from "../../utils/commonSchemas";

// `.strict()` rejects any extra field (e.g. "status": "active"), so clients
// can only send what we expect. This blocks mass-assignment attacks.

export const registerSchema = z
  .object({
    fullName: fullNameSchema,
    phone: phoneSchema,
    password: passwordSchema,
    location: locationSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    phone: phoneSchema,
    // Only length is checked here: the password rules apply when choosing a password,
    // and a login attempt should just be compared against the stored hash.
    password: z.string().min(1, "Password is required").max(64, "Password is too long"),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
