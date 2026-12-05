"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { PLATFORMS, PLATFORM_META, PlatformIcon, type Platform } from "@/components/icons/brands";

export type ConnectProps = { connected: Platform[]; onConnect: (p: Platform) => Promise<void> | void };

/**
 * Shared connect state. `onConnect` runs the real flow (it opens a popup), so it's called straight
 * from the click: any delay first and browsers block the popup.
 */
function useAuth({ connected, onConnect }: ConnectProps) {
  const [pending, setPending] = useState<Platform | null>(null);
  const go = async (p: Platform) => {
    if (pending || connected.includes(p)) return;
    setPending(p);
    try {
      await onConnect(p);
    } finally {
      setPending(null);
    }
  };
  return { pending, go };
}

/* A — big brand cards */
export function ConnectCards(props: ConnectProps) {
  const { pending, go } = useAuth(props);
  return (
    <div className="grid grid-cols-3 gap-2">
      {PLATFORMS.map((p) => {
        const m = PLATFORM_META[p];
        const done = props.connected.includes(p);
        const busy = pending === p;
        return (
          <motion.button
            key={p}
            whileHover={{ y: done ? 0 : -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => go(p)}
            className={cn("group relative flex flex-col items-start gap-3 overflow-hidden rounded-2xl p-3 text-left ring-1 transition-shadow", done ? "bg-surface ring-line" : "bg-white ring-line hover:shadow-float")}
          >
            <PlatformIcon platform={p} size={16} mode="tile" />
            <div>
              <div className="text-[13px] font-semibold">{m.name}</div>
              <div className="text-[11.5px] text-muted">{done ? m.handle : "Reels, posts, stories"}</div>
            </div>
            <div className={cn("flex h-7 w-full items-center justify-center gap-1.5 rounded-full text-[12px] font-medium", done ? "bg-mint/10 text-mint" : "bg-ink text-white")}>
              {done ? <><Check className="size-3.5" />Connected</> : busy ? <><Loader2 className="size-3.5 animate-spin" />Authorizing</> : "Connect"}
            </div>
          </motion.button>
        );
      })}
    </div>
  );
}

