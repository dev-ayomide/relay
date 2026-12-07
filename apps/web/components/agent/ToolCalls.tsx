"use client";

import { AnimatePresence, motion } from "motion/react";
import { Brain, Check, Loader2, Globe, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ToolCall } from "@/lib/types";
import { PlatformIcon, ToolMark, RelayMark, type Platform, type ToolId } from "@/components/icons/brands";

export type ToolCallsProps = { calls: ToolCall[]; onFocus: (nodeId: string) => void };

const PLATFORMS = ["instagram", "tiktok", "facebook"];

function ViaIcon({ via, size = 20 }: { via: ToolCall["via"]; size?: number }) {
  if (via === "core") return <RelayMark size={size} />;
  if (via === "memory") return <span className="grid place-items-center rounded-md bg-accent-soft text-accent" style={{ width: size, height: size }}><Brain className="size-3" /></span>;
  if (via === "site") return <span className="grid place-items-center rounded-md bg-surface-2" style={{ width: size, height: size }}><Globe className="size-3" /></span>;
  if (PLATFORMS.includes(via)) return <PlatformIcon platform={via as Platform} size={size * 0.58} mode="tile" />;
  return <ToolMark tool={via as ToolId} size={size} />;
}

const dur = (c: ToolCall) => (c.endedAt ? `${((c.endedAt - c.startedAt) / 1000).toFixed(1)}s` : "");

function Status({ c, size = 14 }: { c: ToolCall; size?: number }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      {c.status === "error" ? (
        <motion.span key="e" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} className="grid place-items-center rounded-full bg-danger text-white" style={{ width: size, height: size }}>
          <X style={{ width: size * 0.6, height: size * 0.6 }} strokeWidth={3} />
        </motion.span>
      ) : c.status === "running" ? (
        <motion.span key="r" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6, filter: "blur(2px)" }}>
          <Loader2 className="animate-spin text-accent" style={{ width: size, height: size }} />
        </motion.span>
      ) : (
        <motion.span key="d" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", bounce: 0.5 }} className="grid place-items-center rounded-full bg-mint text-white" style={{ width: size, height: size }}>
          <Check style={{ width: size * 0.65, height: size * 0.65 }} strokeWidth={3} />
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/* A — compact rows: one line each, result replaces args when done */
export function ToolRows({ calls }: ToolCallsProps) {
  return (
    <div className="space-y-1">
      {calls.map((c) => (
        <motion.div key={c.id} layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2.5 py-0.5 text-[13px]">
          <ViaIcon via={c.via} size={18} />
          <span title={c.title} className={cn("max-w-[65%] min-w-0 shrink truncate", c.status === "running" ? "shimmer-text" : "text-ink-2")}>{c.title}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-faint">
            {c.status === "error" ? `✕ ${c.result ?? "Failed"}` : c.status === "done" ? (c.result ? `→ ${c.result}` : "") : c.progress !== undefined ? `${Math.round(c.progress * 100)}%` : Object.values(c.args).join(" · ")}
          </span>
          <span className="font-mono text-[10.5px] text-faint tabular-nums">{dur(c)}</span>
          <Status c={c} />
        </motion.div>
      ))}
    </div>
  );
}

