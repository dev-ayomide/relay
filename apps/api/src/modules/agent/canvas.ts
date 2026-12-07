import type { UIMessageStreamWriter } from "ai";
import { reportError } from "@/http/errors";
import type { NodePart } from "@relay/shared/schemas";
import type { RelayUIMessage } from "@relay/shared/ui";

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

/** Every tool runs in here: on failure the node turns red, and the model sees the same safe message. */
export async function runOnNode<T>(node: CanvasNode, body: () => Promise<T>): Promise<T> {
  try {
    return await body();
  } catch (e) {
    const error = reportError(`Tool ${node.id} failed`, e);
    node.fail(error.message);
    throw error;
  }
}
