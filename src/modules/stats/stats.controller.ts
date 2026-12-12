import type { Request, Response } from "express";
import { sendData } from "../../utils/ApiResponse";
import * as statsService from "./stats.service";

export async function getStats(_req: Request, res: Response): Promise<void> {
  sendData(res, 200, await statsService.getPlatformStats());
}
