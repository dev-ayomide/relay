"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { ErrorBody } from "@relay/shared/errors";
import type { Story } from "@relay/shared/story";
import { ensureReel, reelState, subscribeReel } from "./render-reel";

/**
 * A video by id, ready to show. The browser keeps only the id and asks /api/jobs/:id when it
 * needs the video:
 * - a story (st_…) comes back as its storyboard, which plays at once in the Remotion Player; if
 *   its MP4 doesn't exist yet, this browser renders and uploads it (see render-reel.ts);
 * - an older deAPI render comes back as a fresh pre-signed URL, polled while it renders.
 * Call `refresh` from a <video>'s onError to refetch an expired URL.
 */

export type RenderState = {
  status: "loading" | "pending" | "processing" | "rendering" | "done" | "error";
  progress: number;
  url?: string;
  error?: string;
  story?: Story;
  /** For stories: what the browser is doing to finish the MP4. */
  phase?: "queued" | "rendering" | "uploading";
};

const CACHE_MS = 30 * 60 * 1000;
const cache = new Map<string, { at: number; state: RenderState }>();

async function fetchRender(jobId: string, signal: AbortSignal): Promise<RenderState> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { signal, cache: "no-store" });
  if (!res.ok) {
    const failed = (await res.json().catch(() => null)) as Partial<ErrorBody> | null;
    return { status: "error", progress: 0, error: failed?.error?.message ?? "Couldn't load the video." };
  }
  const job = (await res.json()) as RenderState;
  return { status: job.status, progress: job.progress ?? 0, url: job.url, error: job.error, story: job.story };
}

const noop = () => () => {};

export function useRender(jobId: string | undefined): RenderState & { refresh: () => void } {
  const [state, setState] = useState<RenderState>(() => {
    const cached = jobId ? cache.get(jobId) : undefined;
    return cached && Date.now() - cached.at < CACHE_MS ? cached.state : { status: "loading", progress: 0 };
  });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!jobId) return;
    const hit = cache.get(jobId);
    if (hit && Date.now() - hit.at < CACHE_MS && hit.state.status === "done" && nonce === 0) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const next = await fetchRender(jobId, ctrl.signal);
        if (next.status === "done") cache.set(jobId, { at: Date.now(), state: next });
        setState(next);
        if (next.status === "rendering" && next.story) ensureReel(next.story);
        else if (next.status === "pending" || next.status === "processing") timer = setTimeout(poll, 4000);
      } catch {
        /* aborted on unmount */
      }
    };
    poll();
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [jobId, nonce]);

  // The local render of a story, if one is running or has finished in this page.
  const id = state.story?.id;
  const local = useSyncExternalStore(
    id ? (fn) => subscribeReel(id, fn) : noop,
    () => (id ? reelState(id) : undefined),
    () => undefined,
  );

  const refresh = useCallback(() => {
    if (jobId) cache.delete(jobId);
    setNonce((n) => n + 1);
  }, [jobId]);

  if (state.story && state.status === "rendering" && local) {
    if (local.phase === "done") return { ...state, status: "done", progress: 100, url: local.url, refresh };
    if (local.phase === "error") return { ...state, status: "error", error: local.error, refresh };
    return { ...state, status: "rendering", progress: local.progress, phase: local.phase, refresh };
  }
  return { ...state, refresh };
}
