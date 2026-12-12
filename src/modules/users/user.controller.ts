import type { Request, Response } from "express";
import { sendData, sendNoContent } from "../../utils/ApiResponse";
import { setSessionCookie } from "../../utils/session";
import { toCurrentUserDto } from "./user.dto";
import * as userService from "./user.service";
import type { ChangePasswordInput, UpdateProfileInput } from "./user.validation";

// `req.user!` is safe here: these routes always run after `authenticate`.

export async function getMe(req: Request, res: Response): Promise<void> {
  const user = await userService.getCurrentUser(req.user!.id);
  sendData(res, 200, toCurrentUserDto(user));
}

export async function updateMe(req: Request, res: Response): Promise<void> {
  const input = req.validated.body as UpdateProfileInput;
  const user = await userService.updateProfile(req.user!.id, input);
  sendData(res, 200, toCurrentUserDto(user));
}

export async function deleteMyPhoto(req: Request, res: Response): Promise<void> {
  const user = await userService.removeProfilePhoto(req.user!.id);
  sendData(res, 200, toCurrentUserDto(user));
}

export async function changeMyPassword(req: Request, res: Response): Promise<void> {
  const input = req.validated.body as ChangePasswordInput;
  const newToken = await userService.changePassword(req.user!.id, input);

  // The old cookie is now invalid; replace it so this device stays logged in.
  setSessionCookie(res, newToken);
  sendNoContent(res);
}
