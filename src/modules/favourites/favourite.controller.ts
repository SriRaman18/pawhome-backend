import type { Request, Response } from "express";
import { sendData, sendNoContent } from "../../utils/ApiResponse";
import * as favouriteService from "./favourite.service";
import type { FavouriteParams, ListFavouritesQuery } from "./favourite.validation";

export async function list(req: Request, res: Response): Promise<void> {
  const query = req.validated.query as ListFavouritesQuery;
  sendData(res, 200, await favouriteService.listFavourites(req.user!.id, query));
}

export async function add(req: Request, res: Response): Promise<void> {
  const { catId } = req.validated.params as FavouriteParams;
  sendData(res, 200, await favouriteService.addFavourite(req.user!.id, catId));
}

export async function remove(req: Request, res: Response): Promise<void> {
  const { catId } = req.validated.params as FavouriteParams;
  await favouriteService.removeFavourite(req.user!.id, catId);
  sendNoContent(res);
}
