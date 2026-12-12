import { isValidObjectId } from "mongoose";
import { z } from "zod";

/**
 * Zod schemas reused by several modules (users now; cats and applications later).
 */

export const INDIAN_STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
] as const;

/** A MongoDB ObjectId given as a 24-character hex string. */
export const objectIdSchema = z
  .string()
  .refine((value) => isValidObjectId(value) && /^[a-f0-9]{24}$/i.test(value), "Invalid id")
  .meta({ description: "24-character id", example: "665f1c2a9b1e4a0012345678" });

/**
 * Turns an Indian mobile number into E.164 format (+91XXXXXXXXXX).
 * Accepts "+91 98765 43210", "919876543210", "09876543210" or "9876543210".
 * Returns null when it is not a valid Indian mobile number (10 digits starting 6–9).
 */
export function normalizeIndianPhone(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  const match = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(digits);
  return match ? `+91${match[1]}` : null;
}

export const phoneSchema = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const normalized = normalizeIndianPhone(value);
    if (!normalized) {
      ctx.addIssue({ code: "custom", message: "Enter a valid 10-digit Indian mobile number" });
      return z.NEVER;
    }
    return normalized;
  })
  .meta({ description: "Indian mobile number. Spaces, +91, 91 or 0 prefixes are accepted.", example: "9876543210" });

export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(64, "Password must be at most 64 characters")
  .regex(/[A-Za-z]/, "Password must contain at least one letter")
  .regex(/\d/, "Password must contain at least one digit")
  // bcrypt only uses the first 72 bytes; non-English characters can take several bytes each.
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, "Password is too long")
  .meta({ description: "8–64 characters, at least one letter and one digit.", example: "Example123" });

export const fullNameSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(2, "Full name must be at least 2 characters")
      .max(60, "Full name must be at most 60 characters")
      .regex(/^[\p{L} .'-]+$/u, "Full name may contain only letters, spaces, periods, apostrophes and hyphens"),
  )
  .meta({
    description: "2–60 characters: letters, spaces, periods, apostrophes and hyphens.",
    example: "Ananya Kumar",
  });

export const locationSchema = z
  .object({
    state: z.enum(INDIAN_STATES, { message: "Choose a valid Indian state or union territory" }),
    city: z.string().trim().min(2, "City must be at least 2 characters").max(60, "City must be at most 60 characters"),
  })
  .strict();
