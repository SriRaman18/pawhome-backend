import type { Request, Response } from "express";
import { sendData, sendNoContent } from "../../utils/ApiResponse";
import { clearSessionCookie, setSessionCookie } from "../../utils/session";
import { toCurrentUserDto } from "../users/user.dto";
import * as authService from "./auth.service";
import type { LoginInput, RegisterInput } from "./auth.validation";

export async function register(req: Request, res: Response): Promise<void> {
  const input = req.validated.body as RegisterInput;
  const { user, token } = await authService.registerUser(input);

  setSessionCookie(res, token);
  sendData(res, 201, toCurrentUserDto(user));
}

export async function login(req: Request, res: Response): Promise<void> {
  const input = req.validated.body as LoginInput;
  const { user, token } = await authService.loginUser(input);

  setSessionCookie(res, token);
  sendData(res, 200, toCurrentUserDto(user));
}

export function logout(_req: Request, res: Response): void {
  clearSessionCookie(res);
  sendNoContent(res);
}
