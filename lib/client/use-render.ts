"use client";

import { useCallback, useEffect, useState } from "react";
import type { ErrorBody } from "@/lib/errors";

/**
 * A render's playable URL, by job id. The browser never stores video: it asks /api/jobs/:id for a
 * fresh pre-signed URL (valid for a few hours), keeps checking while it's still rendering, and
 * refetches if a URL has expired (call `refresh` from the <video> element's onError).
 */

export type RenderState = { status: "loading" | "pending" | "processing" | "done" | "error"; progress: number; url?: string; error?: string };

const CACHE_MS = 30 * 60 * 1000;
const cache = new Map<string, { at: number; state: RenderState }>();

async function fetchRender(jobId: string, signal: AbortSignal): Promise<RenderState> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { signal, cache: "no-store" });
  if (!res.ok) {
    const failed = (await res.json().catch(() => null)) as Partial<ErrorBody> | null;
    return { status: "error", progress: 0, error: failed?.error?.message ?? "Couldn't load the video." };
  }
  // A render that failed is a normal answer: { status: "error", error: "<deAPI's reason>" }.
  const job = (await res.json()) as RenderState;
  return { status: job.status, progress: job.progress ?? 0, url: job.url, error: job.error };
}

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
        if (next.status === "pending" || next.status === "processing") timer = setTimeout(poll, 4000);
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

  const refresh = useCallback(() => {
    if (jobId) cache.delete(jobId);
    setNonce((n) => n + 1);
  }, [jobId]);

  return { ...state, refresh };
}
