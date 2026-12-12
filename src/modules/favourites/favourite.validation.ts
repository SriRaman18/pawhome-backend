import { z } from "zod";
import { objectIdSchema } from "../../utils/commonSchemas";

export const favouriteParamsSchema = z.object({ catId: objectIdSchema }).strict();

export const listFavouritesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export type FavouriteParams = z.infer<typeof favouriteParamsSchema>;
export type ListFavouritesQuery = z.infer<typeof listFavouritesQuerySchema>;
