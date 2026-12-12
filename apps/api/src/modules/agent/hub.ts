import type { InferUIMessageChunk } from "ai";
import type { RelayUIMessage } from "@relay/shared/ui";
import type { RunHeader } from "@relay/shared/workspace";
import { AppError } from "@/http/errors";

export type Chunk = InferUIMessageChunk<RelayUIMessage>;
/** `null` means the run is over. */
type Listener = (chunk: Chunk | null) => void;

export type LiveRun = {
  id: string;
  threadId: string;
  workspaceId: string;
  header: RunHeader;
  chunks: Chunk[];
  listeners: Set<Listener>;
  done: boolean;
  controller: AbortController;
  finished: Promise<void>;
  /** Stopped by a shutdown, not by the user: left open, to carry on after the restart. */
  shuttingDown?: boolean;
};

/** How long a finished run's chunks stay in memory for a browser that reconnects late. */
const KEEP_MS = 2 * 60_000;

/**
 * Runs in progress, in this process. A run belongs to the server: browsers subscribe to it and can
 * come and go; only an explicit stop ends it early. Every chunk is kept until the run is over, so a
 * browser that reconnects mid-run gets the whole message replayed. Afterwards the database has it.
 */
export class RunHub {
  private runs = new Map<string, LiveRun>();
  /** Threads whose run is being set up: between the check and `start`, a run isn't in `runs` yet. */
  private starting = new Set<string>();

  /**
   * Reserves a thread for one new run, synchronously, so two requests at once (a double click on
   * Approve, two tabs) can't both start one. Release it once the run has started or failed to.
   */
  claim(threadId: string) {
    if (this.activeIn(threadId) || this.starting.has(threadId)) throw new AppError("bad_request", "Relay is still working in this chat. Wait for it to finish, or stop it.");
    this.starting.add(threadId);
    return () => void this.starting.delete(threadId);
  }

  /** Takes over a stream of chunks. Resolves `finished` once it has been read to the end. */
  start(o: { id: string; threadId: string; workspaceId: string; base: RelayUIMessage | null; controller: AbortController; stream: ReadableStream<Chunk> }) {
    let finish!: () => void;
    const run: LiveRun = {
      id: o.id,
      threadId: o.threadId,
      workspaceId: o.workspaceId,
      // Its own copy: the model stream appends to the message it continues, and a late browser must get it as it started.
      header: { type: "relay-run", runId: o.id, threadId: o.threadId, base: o.base && structuredClone(o.base) },
      chunks: [],
      listeners: new Set(),
      done: false,
      controller: o.controller,
      finished: new Promise((r) => (finish = r)),
    };
    this.runs.set(run.id, run);

    void (async () => {
      const reader = o.stream.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          run.chunks.push(value);
          for (const l of run.listeners) l(value);
        }
      } finally {
        run.done = true;
        for (const l of run.listeners) l(null);
        run.listeners.clear();
        finish();
        setTimeout(() => this.runs.get(run.id) === run && this.runs.delete(run.id), KEEP_MS).unref();
      }
    })();
    return run;
  }

  get(id: string, workspaceId: string) {
    const run = this.runs.get(id);
    return run && run.workspaceId === workspaceId ? run : undefined;
  }

  /** The unfinished run in a thread, if any. */
  activeIn(threadId: string) {
    for (const run of this.runs.values()) if (run.threadId === threadId && !run.done) return run;
    return undefined;
  }

  /** Replays what the run has said so far, then follows it live. Returns an unsubscribe function. */
  subscribe(run: LiveRun, listener: Listener) {
    for (const c of run.chunks) listener(c);
    if (run.done) {
      listener(null);
      return () => {};
    }
    run.listeners.add(listener);
    return () => run.listeners.delete(listener);
  }

  stop(run: LiveRun) {
    run.controller.abort();
  }

  /** On shutdown: let running work finish, up to a limit, then stop the rest (they resume after the restart). */
  async drain(maxMs: number) {
    const open = [...this.runs.values()].filter((r) => !r.done);
    if (!open.length) return;
    const timer = new Promise<void>((r) => setTimeout(r, maxMs).unref());
    await Promise.race([Promise.all(open.map((r) => r.finished)), timer]);
    for (const r of open)
      if (!r.done) {
        r.shuttingDown = true;
        r.controller.abort();
      }
    await Promise.race([Promise.all(open.map((r) => r.finished)), new Promise((r) => setTimeout(r, 5_000).unref())]);
  }
}

export const runHub = new RunHub();
