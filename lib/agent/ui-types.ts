import type { InferUITools, UIMessage } from "ai";
import type { NodePart } from "./schemas";
import type { RelayTools } from "./tools";

/**
 * The message type shared by the route and the browser: text, typed tool parts for every Relay
 * tool, and `data-node` parts that draw the canvas. (Type-only import: no server code reaches the
 * browser bundle.)
 */
export type RelayUIMessage = UIMessage<never, { node: NodePart }, InferUITools<RelayTools>>;
export type RelayPart = RelayUIMessage["parts"][number];
