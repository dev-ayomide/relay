import "server-only";
import { createOpenAI } from "@ai-sdk/openai";
import { APICallError, wrapLanguageModel, type LanguageModelMiddleware } from "ai";
import { env } from "@/lib/env";
import { RelayError } from "@/lib/errors";

/**
 * Models, per task, as ordered chains. The agent and tools only ask for a *task*
 * ("orchestrate", "subtask"); which provider answers is decided here.
 *
 * Meta's Model API is OpenAI-compatible (Responses API), so it's driven by @ai-sdk/openai with a
 * custom base URL. Adding another provider = add it to `PROVIDERS` and to the chains.
 */

type Effort = "minimal" | "low" | "medium" | "high";

/**
 * @ai-sdk/openai only sends `reasoning.effort` for OpenAI's own reasoning model ids, so for Muse it
 * would be dropped. We add it to the request body here instead. Effort is the biggest latency knob:
 * Muse defaults to "high", which is several seconds per step.
 */
const EFFORT: Record<string, Effort> = {
  "muse-spark-1.3": "low",
  "muse-spark-1.3-contributor": "low",
  "muse-ember-1.0": "minimal",
};

const withEffort: typeof fetch = async (input, init) => {
  if (init?.method === "POST" && typeof init.body === "string" && String(input).endsWith("/responses")) {
    try {
      const body = JSON.parse(init.body) as { model?: string; reasoning?: unknown };
      const effort = body.model ? EFFORT[body.model] : undefined;
      if (effort && !body.reasoning) init = { ...init, body: JSON.stringify({ ...body, reasoning: { effort } }) };
    } catch {
      /* not JSON: send as is */
    }
  }
  return fetch(input, init);
};

const meta = env.metaKey ? createOpenAI({ name: "meta", baseURL: "https://api.meta.ai/v1", apiKey: env.metaKey, fetch: withEffort }) : null;

const PROVIDERS = { meta } as const;
type ProviderId = keyof typeof PROVIDERS;

const spark = env.museContributor ? "muse-spark-1.3-contributor" : "muse-spark-1.3";

/** The Spark model id in use, for calls made outside the AI SDK (video understanding). */
export const sparkModelId = () => spark;

export const ROUTES = {
  /** The agent loop: picks tools, talks to the user. */
  orchestrate: [`meta:${spark}`, "meta:muse-ember-1.0"],
  /** Short structured jobs inside tools: plans, hooks, brand profiles, grouping posts. */
  subtask: ["meta:muse-ember-1.0", `meta:${spark}`],
} as const;
export type Task = keyof typeof ROUTES;

function resolve(ref: string) {
  const [provider, id] = ref.split(":") as [ProviderId, string];
  const p = PROVIDERS[provider];
  return p ? p(id) : null;
}

/** True when at least one model in the chain has a key. The route checks this before streaming. */
export function hasModel(task: Task = "orchestrate") {
  return ROUTES[task].some((ref) => resolve(ref));
}

/** Fail over on rate limits, server errors and network errors. Never on 4xx: retrying won't help. */
function shouldFailOver(e: unknown) {
  if (APICallError.isInstance(e)) return e.statusCode === undefined || e.statusCode === 429 || e.statusCode >= 500;
  return e instanceof TypeError; // fetch network failure
}

/**
 * The model for a task: the first configured model in its chain, wrapped so that if a call fails
 * *before* any output (429, 5xx, network), the same call is replayed on the next model.
 * Errors after streaming has started are not retried: the visitor has already seen partial output.
 */
export function modelFor(task: Task) {
  const chain = ROUTES[task].map(resolve).filter((m) => m !== null);
  if (chain.length === 0) throw new RelayError("no_model", "No AI model is configured on this server.", { retryable: false });
  const [first, ...rest] = chain;
  if (rest.length === 0) return first;

  const middleware: LanguageModelMiddleware = {
    async wrapGenerate({ doGenerate, params }) {
      try {
        return await doGenerate();
      } catch (e) {
        return replay(e, (m) => m.doGenerate(params));
      }
    },
    async wrapStream({ doStream, params }) {
      try {
        return await doStream();
      } catch (e) {
        return replay(e, (m) => m.doStream(params));
      }
    },
  };

  async function replay<T>(error: unknown, call: (m: (typeof rest)[number]) => PromiseLike<T>): Promise<T> {
    let last = error;
    for (const next of rest) {
      if (!shouldFailOver(last)) break;
      console.warn(`[relay] ${task}: failing over to ${next.modelId}`, APICallError.isInstance(last) ? last.statusCode : last);
      try {
        return await call(next);
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }

  return wrapLanguageModel({ model: first, middleware });
}

/** Shared call settings: one SDK-level retry before failover kicks in. */
export const CALL = { maxRetries: 1 } as const;
