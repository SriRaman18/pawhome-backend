import type { Request, Response } from "express";
import { sendData } from "../../utils/ApiResponse";
import * as happyTailService from "./happyTail.service";
import type { HappyTailCatParams, ListHappyTailsQuery, PublishHappyTailInput } from "./happyTail.validation";

export async function publish(req: Request, res: Response): Promise<void> {
  const { id } = req.validated.params as HappyTailCatParams;
  const { story } = req.validated.body as PublishHappyTailInput;
  sendData(res, 200, await happyTailService.publishHappyTail(req.user!.id, id, story));
}

export async function unpublish(req: Request, res: Response): Promise<void> {
  const { id } = req.validated.params as HappyTailCatParams;
  sendData(res, 200, await happyTailService.unpublishHappyTail(req.user!.id, id));
}

export async function listPublished(req: Request, res: Response): Promise<void> {
  const query = req.validated.query as ListHappyTailsQuery;
  sendData(res, 200, await happyTailService.listPublishedHappyTails(query));
}
