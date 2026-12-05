"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronRight, Loader2, Globe, ArrowUpRight, Wrench, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ToolCall } from "@/lib/types";
import { PlatformIcon, ToolMark, RelayMark, TOOL_META, PLATFORM_META, type Platform, type ToolId } from "@/components/icons/brands";

export type ToolCallsProps = { calls: ToolCall[]; onFocus: (nodeId: string) => void };

const PLATFORMS = ["instagram", "tiktok", "facebook"];

function ViaIcon({ via, size = 20 }: { via: ToolCall["via"]; size?: number }) {
  if (via === "core") return <RelayMark size={size} />;
  if (via === "site") return <span className="grid place-items-center rounded-md bg-surface-2" style={{ width: size, height: size }}><Globe className="size-3" /></span>;
  if (PLATFORMS.includes(via)) return <PlatformIcon platform={via as Platform} size={size * 0.58} mode="tile" />;
  return <ToolMark tool={via as ToolId} size={size} />;
}

const viaName = (via: ToolCall["via"]) =>
  via === "core" ? "Relay" : via === "site" ? "Website" : PLATFORMS.includes(via) ? PLATFORM_META[via as Platform].name : TOOL_META[via as ToolId].name;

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

function Progress({ c }: { c: ToolCall }) {
  if (c.progress === undefined || c.status === "done") return null;
  return (
    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-2">
      <motion.div className="agent-gradient h-full rounded-full" animate={{ width: `${c.progress * 100}%` }} transition={{ ease: "linear", duration: 0.2 }} />
    </div>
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

/* B — expandable cards with input / output, like an inspector */
export function ToolCards({ calls }: ToolCallsProps) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="space-y-1.5">
      {calls.map((c) => {
        const isOpen = open === c.id;
        return (
          <motion.div key={c.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="overflow-hidden rounded-xl bg-white ring-1 ring-line">
            <button onClick={() => setOpen(isOpen ? null : c.id)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-surface">
              <ViaIcon via={c.via} size={22} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-medium">{c.title}</div>
                <div className="font-mono text-[10.5px] text-muted">{c.fn} · {viaName(c.via)}</div>
              </div>
              <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-medium", c.status === "running" ? "bg-accent-soft text-accent" : c.status === "error" ? "bg-danger-soft text-danger-ink" : "bg-mint/10 text-mint")}>
                {c.status === "running" ? (c.progress !== undefined ? `${Math.round(c.progress * 100)}%` : "Running") : c.status === "error" ? "Failed" : `Done · ${dur(c)}`}
              </span>
              <ChevronRight className={cn("size-3.5 text-faint transition-transform", isOpen && "rotate-90")} />
            </button>
            {c.progress !== undefined && c.status === "running" && <div className="px-3 pb-2"><Progress c={c} /></div>}
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden">
                  <div className="grid gap-2 border-t border-line bg-surface p-3 font-mono text-[11px]">
                    <div>
                      <div className="mb-1 text-[10px] tracking-wider text-faint uppercase">Input</div>
                      <pre className="rounded-lg bg-white p-2 whitespace-pre-wrap text-ink-2 ring-1 ring-line">{JSON.stringify(c.args, null, 2)}</pre>
                    </div>
                    <div>
                      <div className="mb-1 text-[10px] tracking-wider text-faint uppercase">Output</div>
                      <pre className="rounded-lg bg-white p-2 whitespace-pre-wrap text-ink-2 ring-1 ring-line">{c.result && c.status !== "running" ? c.result : "…"}</pre>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        );
      })}
    </div>
  );
}

/* C — run log: monospace, timestamped, reads like a build output */
export function ToolLog({ calls }: ToolCallsProps) {
  return (
    <div className="rounded-xl bg-surface px-3 py-2.5 font-mono text-[11.5px] leading-relaxed ring-1 ring-line">
      <div className="mb-1 flex items-center gap-1.5 text-[10.5px] text-faint"><Wrench className="size-3" />{calls.length} call{calls.length > 1 ? "s" : ""}</div>
      {calls.map((c) => (
        <div key={c.id}>
          <div className="flex gap-2">
            <span className="text-faint">›</span>
            <span className="text-accent">{c.fn}</span>
            <span className="min-w-0 flex-1 truncate text-muted">({Object.entries(c.args).map(([k, v]) => `${k}=${v}`).join(", ")})</span>
          </div>
          {c.status === "running" ? (
            <div className="flex gap-2 pl-4 text-muted">
              <span className="shimmer-text">{c.progress !== undefined ? `${"█".repeat(Math.round(c.progress * 16)).padEnd(16, "░")} ${Math.round(c.progress * 100)}%` : "running…"}</span>
            </div>
          ) : (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-2 pl-4">
              <span className="text-mint">✓</span>
              <span className="text-ink-2">{c.result}</span>
              <span className="ml-auto text-faint">{dur(c)}</span>
            </motion.div>
          )}
        </div>
      ))}
    </div>
  );
}

/* D — canvas link: chips that point at the node doing the work; click to fly there */
export function ToolCanvasLinks({ calls, onFocus }: ToolCallsProps) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {calls.map((c) => (
        <motion.button
          key={c.id}
          layout
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          onClick={() => c.node && onFocus(c.node)}
          className={cn(
            "group relative flex items-center gap-2 overflow-hidden rounded-full py-1 pr-2.5 pl-1 text-[12.5px] ring-1 transition-colors",
            c.status === "running" ? "bg-white ring-accent/30" : "bg-surface ring-line hover:bg-white",
          )}
        >
          {c.status === "running" && (
            <motion.span
              className="absolute inset-y-0 left-0 bg-accent-soft"
              initial={{ width: "0%" }}
              animate={{ width: c.progress !== undefined ? `${c.progress * 100}%` : ["0%", "100%"] }}
              transition={c.progress !== undefined ? { duration: 0.2 } : { duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
            />
          )}
          <span className="relative"><ViaIcon via={c.via} size={20} /></span>
          <span className="relative">{c.status !== "running" && c.result ? c.result : c.title}</span>
          <span className="relative"><Status c={c} size={13} /></span>
          {c.node && <ArrowUpRight className="relative size-3 text-faint opacity-0 transition-opacity group-hover:opacity-100" />}
        </motion.button>
      ))}
    </div>
  );
}

export const TOOL_VARIANTS = [ToolRows, ToolCards, ToolLog, ToolCanvasLinks];
