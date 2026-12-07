import { z } from "zod";

// ---- Requests ----
/** Which platforms exist is the service's rule: an unknown one ends on the popup's own error page. */
export const platformParams = z.object({ platform: z.string().max(40) });
export type PlatformParams = z.infer<typeof platformParams>;

export const startQuery = z.object({ login: z.string().optional().catch(undefined), project: z.uuid().optional().catch(undefined) });
export type StartQuery = z.infer<typeof startQuery>;

const text = z.string().optional().catch(undefined);
export const callbackQuery = z.object({ code: text, state: text, error: text, error_description: text });
export type CallbackQuery = z.infer<typeof callbackQuery>;
