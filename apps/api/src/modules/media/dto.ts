import type { HandleUploadBody } from "@vercel/blob/client";
import { z } from "zod";

// ---- Requests ----
/** Vercel Blob's client-upload handshake. Blob's own handler checks the rest of the payload. */
export const uploadBody = z.looseObject({
  type: z.literal("blob.generate-client-token"),
  payload: z.looseObject({ pathname: z.string().max(300) }),
});
export type UploadBody = Extract<HandleUploadBody, { type: "blob.generate-client-token" }>;

// ---- Responses ----
export type UploadLimits = { direct: boolean; maxBytes: number };
export type UploadedFile = { fileId: string; name: string; size: number };
