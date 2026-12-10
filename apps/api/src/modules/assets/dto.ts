import { z } from "zod";

// ---- Requests ----
export const assetParams = z.object({ id: z.uuid("No such project.") });
export type AssetParams = z.infer<typeof assetParams>;

export const addAssetBody = z.object({ url: z.string().url().max(500), name: z.string().max(120) });
export type AddAssetBody = z.infer<typeof addAssetBody>;
