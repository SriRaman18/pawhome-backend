import bcrypt from "bcrypt";
import { env } from "../../config/env";
import { ApiError } from "../../utils/ApiError";
import { signSessionToken } from "../../utils/session";
import { User, type UserDocument } from "../users/user.model";
import type { LoginInput, RegisterInput } from "./auth.validation";

type AuthResult = {
  user: UserDocument;
  token: string;
};

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

export async function registerUser(input: RegisterInput): Promise<AuthResult> {
  const alreadyRegistered = await User.exists({ phone: input.phone });
  if (alreadyRegistered) {
    throw ApiError.duplicate("This phone number is already registered");
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

  let user: UserDocument;
  try {
    user = await User.create({
      fullName: input.fullName,
      phone: input.phone,
      passwordHash,
      location: { city: input.location.city, state: input.location.state, country: "IN" },
    });
  } catch (error) {
    // Two registrations with the same phone at the same moment: the unique index catches it.
    if (isDuplicateKeyError(error)) {
      throw ApiError.duplicate("This phone number is already registered");
    }
    throw error;
  }

  return { user, token: signSessionToken(user.id, user.tokenVersion) };
}

// A real bcrypt hash used when the phone number is unknown, so a failed login takes
// the same time either way. Otherwise response timing would reveal which numbers are registered.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync("pawhome-dummy-password-1", env.BCRYPT_ROUNDS);

export async function loginUser(input: LoginInput): Promise<AuthResult> {
  const user = await User.findOne({ phone: input.phone }).select("+passwordHash");

  const passwordMatches = await bcrypt.compare(input.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);

  // Same message for "unknown phone" and "wrong password".
  if (!user || !passwordMatches) {
    throw ApiError.unauthorized("Incorrect phone number or password");
  }

  // Checked only after the password, so the account status is never revealed to someone without it.
  if (user.status === "suspended") {
    throw ApiError.forbidden("This account has been suspended");
  }

  return { user, token: signSessionToken(user.id, user.tokenVersion) };
}
