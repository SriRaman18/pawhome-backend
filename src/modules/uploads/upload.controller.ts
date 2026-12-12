import type { Request, Response } from "express";
import { sendData } from "../../utils/ApiResponse";
import * as uploadService from "./upload.service";
import type { UploadSignatureInput } from "./upload.validation";

export function createSignature(req: Request, res: Response): void {
  const { purpose } = req.validated.body as UploadSignatureInput;
  sendData(res, 200, uploadService.createUploadSignature(purpose, req.user!.id));
}
