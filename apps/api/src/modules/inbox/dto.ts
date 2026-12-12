import { z } from "zod";

export const suggestionParams = z.object({ id: z.uuid() });
export type SuggestionParams = z.infer<typeof suggestionParams>;
export const answerBody = z.object({ to: z.enum(["dismissed", "done"]) });
export type AnswerBody = z.infer<typeof answerBody>;
