import type { Request, Response } from "express";
import { sendData } from "../../utils/ApiResponse";
import * as dashboardService from "./dashboard.service";

export async function getDashboard(req: Request, res: Response): Promise<void> {
  sendData(res, 200, await dashboardService.getDashboard(req.user!.id));
}
