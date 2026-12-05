import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, safeValidateUIMessages, toUIMessageStream } from "ai";
import { z } from "zod";
import { createRelayAgent } from "@/lib/agent/agent";
import { hasModel } from "@/lib/agent/models";
import { nodePartSchema, projectContextSchema } from "@/lib/agent/schemas";
import type { RelayUIMessage } from "@/lib/agent/ui-types";
import { errorResponse, RelayError, toPublicError } from "@/lib/errors";
import { takeRun } from "@/lib/security/usage";
import { readAccounts } from "@/lib/security/session";
import { originOf, readJson } from "@/lib/http";

/** Vercel Hobby's ceiling. The agent's step budget keeps a run well under it. */
export const maxDuration = 300;

const MAX_BODY = 1_500_000;
const body = z.object({
  messages: z.array(z.unknown()).min(1).max(80),
  project: projectContextSchema,
});

/**
 * POST /api/agent: one agent run, streamed as a UI message stream.
 * Stateless: the browser sends the chat's messages and the project; nothing is kept here.
 */
export async function POST(req: Request) {
  let cookie: string;
  let messages: RelayUIMessage[];
  let project: z.infer<typeof projectContextSchema>;

  try {
    if (!hasModel()) throw new RelayError("no_model", "No AI model is configured on this server.", { retryable: false });
    const input = await readJson(req, body, { maxBytes: MAX_BODY, invalid: "The request was malformed." });

    const valid = await safeValidateUIMessages<RelayUIMessage>({ messages: input.messages, dataSchemas: { node: nodePartSchema } });
    if (!valid.success) throw new RelayError("bad_request", "The chat history couldn't be read. Start a new chat.", { cause: valid.error, retryable: false });

    cookie = takeRun(req);
    messages = valid.data;
    project = input.project;
  } catch (e) {
    return errorResponse(e);
  }

  const stream = createUIMessageStream<RelayUIMessage>({
    execute: async ({ writer }) => {
      const agent = createRelayAgent({ writer, project, accounts: readAccounts(req), origin: originOf(req) });
      const result = await agent.stream({
        messages: await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true }),
        abortSignal: req.signal,
      });
      writer.merge(
        toUIMessageStream({
          stream: result.stream,
          // When the chat ends in an assistant message (an approval answered, a browser tool's result
          // added), this run continues that same message, so its tool parts can finish in place.
          originalMessages: messages,
          sendReasoning: false,
          // Tool errors are already visitor-safe (RelayError messages), so show them as they are.
          redactToolErrors: false,
          onError: (e) => toPublicError(e).message,
        }),
      );
    },
    onError: (e) => toPublicError(e).message,
  });

  return createUIMessageStreamResponse({ stream, headers: { "Set-Cookie": cookie } });
}
