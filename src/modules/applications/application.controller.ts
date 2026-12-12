import type { Request, Response } from "express";
import { sendData } from "../../utils/ApiResponse";
import type { CatIdParams } from "../cats/cat.validation";
import * as applicationService from "./application.service";
import type { ApplicationIdParams, ApplyInput, MyApplicationsQuery } from "./application.validation";

export async function apply(req: Request, res: Response): Promise<void> {
  const { id: catId } = req.validated.params as CatIdParams;
  const input = req.validated.body as ApplyInput;
  sendData(res, 201, await applicationService.applyForCat(req.user!.id, catId, input));
}

export async function listForCat(req: Request, res: Response): Promise<void> {
  const { id: catId } = req.validated.params as CatIdParams;
  sendData(res, 200, await applicationService.listApplicationsForCat(req.user!.id, catId));
}

export async function listMine(req: Request, res: Response): Promise<void> {
  const query = req.validated.query as MyApplicationsQuery;
  sendData(res, 200, await applicationService.listMyApplications(req.user!.id, query));
}

export async function getOne(req: Request, res: Response): Promise<void> {
  const { id } = req.validated.params as ApplicationIdParams;
  sendData(res, 200, await applicationService.getApplicationDetail(id, req.user!.id));
}

/** One handler per lifecycle transition; each responds with the updated application. */
type Transition = (applicationId: string, userId: string) => Promise<unknown>;

function transitionHandler(transition: Transition) {
  return async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated.params as ApplicationIdParams;
    sendData(res, 200, await transition(id, req.user!.id));
  };
}

export const accept = transitionHandler(applicationService.acceptApplication);
export const reject = transitionHandler(applicationService.rejectApplication);
export const withdraw = transitionHandler(applicationService.withdrawApplication);
export const cancel = transitionHandler(applicationService.cancelAcceptedArrangement);
export const confirmHandover = transitionHandler(applicationService.confirmHandover);
export const confirmReceipt = transitionHandler(applicationService.confirmReceipt);
