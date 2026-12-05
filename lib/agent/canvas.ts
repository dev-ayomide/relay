import "server-only";
import type { UIMessageStreamWriter } from "ai";
import { RelayError, toPublicError } from "@/lib/errors";
import type { NodePart } from "./schemas";
import type { RelayUIMessage } from "./ui-types";

type Writer = UIMessageStreamWriter<RelayUIMessage>;

/**
 * A canvas node owned by one tool call. Each method writes a `data-node` part with the same id,
 * so the browser replaces the node in place: running → progress → done (or error).
 */
export function canvasNode(writer: Writer, base: { action: NodePart["action"]; title: string; call: string }) {
  const id = `${base.action}-${base.call}`;
  let last: NodePart = { id, action: base.action, title: base.title, call: base.call, status: "running", detail: "" };
  const write = (p: Partial<NodePart>) => {
    last = { ...last, ...p };
    writer.write({ type: "data-node", id, data: last });
  };
  return {
    id,
    start: (detail: string) => write({ status: "running", detail }),
    step: (detail: string, progress?: number) => write({ detail, progress }),
    done: (detail: string, data?: NodePart["data"]) => write({ status: "done", detail, progress: undefined, data }),
    fail: (detail: string) => write({ status: "error", detail, progress: undefined }),
  };
}
export type CanvasNode = ReturnType<typeof canvasNode>;

/**
 * Run a tool body with uniform failure handling: the node turns red with a readable reason, and the
 * error is rethrown as a RelayError so the model (and the chat) see the same safe message.
 */
export async function runOnNode<T>(node: CanvasNode, body: () => Promise<T>): Promise<T> {
  try {
    return await body();
  } catch (e) {
    const err = toPublicError(e);
    node.fail(err.message);
    throw e instanceof RelayError ? e : new RelayError(err.code, err.message, { cause: e, retryable: err.retryable });
  }
}
