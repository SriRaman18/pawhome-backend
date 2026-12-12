import type { Request, Response } from "express";
import { sendData, sendNoContent } from "../../utils/ApiResponse";
import * as catService from "./cat.service";
import type { CatIdParams, CreateCatInput, ListCatsQuery, PaginationQuery, UpdateCatInput } from "./cat.validation";

export async function listCats(req: Request, res: Response): Promise<void> {
  const query = req.validated.query as ListCatsQuery;
  sendData(res, 200, await catService.listCats(query));
}

export async function createCat(req: Request, res: Response): Promise<void> {
  const input = req.validated.body as CreateCatInput;
  sendData(res, 201, await catService.createCat(req.user!.id, input));
}

export async function getCat(req: Request, res: Response): Promise<void> {
  const { id } = req.validated.params as CatIdParams;
  // req.user is set only when a valid session cookie was sent (optionalAuthenticate).
  sendData(res, 200, await catService.getCatDetail(id, req.user?.id));
}

export async function updateCat(req: Request, res: Response): Promise<void> {
  const { id } = req.validated.params as CatIdParams;
  const input = req.validated.body as UpdateCatInput;
  sendData(res, 200, await catService.updateCat(req.user!.id, id, input));
}

export async function deleteCat(req: Request, res: Response): Promise<void> {
  const { id } = req.validated.params as CatIdParams;
  await catService.deleteCat(req.user!.id, id);
  sendNoContent(res);
}

export async function reopenCat(req: Request, res: Response): Promise<void> {
  const { id } = req.validated.params as CatIdParams;
  sendData(res, 200, await catService.reopenCat(req.user!.id, id));
}

export async function getSimilarCats(req: Request, res: Response): Promise<void> {
  const { id } = req.validated.params as CatIdParams;
  sendData(res, 200, await catService.getSimilarCats(id));
}

export async function listMyCats(req: Request, res: Response): Promise<void> {
  const query = req.validated.query as PaginationQuery;
  sendData(res, 200, await catService.listMyCats(req.user!.id, query));
}
