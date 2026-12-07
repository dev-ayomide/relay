import { convertToModelMessages, createUIMessageStream, safeValidateUIMessages, toUIMessageStream } from "ai";
import { nodePartSchema } from "@relay/shared/schemas";
import type { RelayUIMessage } from "@relay/shared/ui";
import { env } from "@/config/env";
import { AppError, reportError } from "@/http";
import type { LinkedAccounts } from "@/security/session";
import { createRelayAgent } from "./agent";
import type { RunBody } from "./dto";

// The response is already streaming by now, so failures travel inside the stream.
const onError = (e: unknown) => reportError("Agent run failed", e).message;

export class AgentService {
  run = async ({ messages: raw, project }: RunBody, accounts: LinkedAccounts, signal: AbortSignal) => {
    const valid = await safeValidateUIMessages<RelayUIMessage>({ messages: raw, dataSchemas: { node: nodePartSchema } });
    if (!valid.success) throw new AppError("bad_request", "The chat history couldn't be read. Start a new chat.", { cause: valid.error });
    const messages = valid.data;

    return createUIMessageStream<RelayUIMessage>({
      execute: async ({ writer }) => {
        const agent = createRelayAgent({ writer, project, accounts, origin: env.appUrl });
        const result = await agent.stream({
          messages: await convertToModelMessages(messages, { ignoreIncompleteToolCalls: true }),
          abortSignal: signal,
        });
        writer.merge(
          toUIMessageStream({
            stream: result.stream,
            // Lets an answered approval or browser tool result finish inside the same message.
            originalMessages: messages,
            sendReasoning: false,
            // Tool errors are already visitor-safe: runOnNode turns them into AppErrors.
            redactToolErrors: false,
            onError,
          }),
        );
      },
      onError,
    });
  };
}
