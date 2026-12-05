"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Plus, Check, Loader2, Unplug, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { useStore, handleFor } from "@/lib/store";
import { PLATFORMS, PLATFORM_META, PlatformIcon, type Platform } from "@/components/icons/brands";

/**
 * Linking accounts: a popup runs Facebook Login (or, in development, links the test account from
 * .env), and the account then counts for the open project. TikTok shows as not set up until its
 * app keys exist.
 */
export function useConnectFlow() {
  const { state, connected, connect, disconnect } = useStore();
  const [pending, setPending] = useState<Platform | null>(null);
  const social = state.social;
  const go = async (p: Platform) => {
    if (pending || connected.includes(p)) return;
    setPending(p);
    try {
      await connect(p);
    } finally {
      setPending(null);
    }
  };
  const available = (p: Platform) => !!social?.available[p];
  const canPublish = (p: Platform) => !!social?.canPublish[p];
  return { connected, pending, go, disconnect, available, canPublish, testMode: !!social?.testMode, handle: (p: Platform) => handleFor(social, p) };
}

/* ---------------- Top‑right stack ---------------- */

export function AccountStack() {
  const { connected, pending, go, disconnect, handle, available, canPublish, testMode } = useConnectFlow();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);
  const missing = PLATFORMS.filter((p) => !connected.includes(p));

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((v) => !v)} className="flex h-9 items-center gap-2 rounded-full bg-white/90 py-1 pr-1.5 pl-1.5 shadow-float ring-1 ring-black/5 backdrop-blur transition-colors hover:bg-white" aria-label="Connected accounts">
        <div className="flex items-center -space-x-1.5">
          <AnimatePresence initial={false}>
            {connected.map((p) => (
              <motion.span
                key={p}
                layout
                initial={{ scale: 0, y: 14, opacity: 0 }}
                animate={{ scale: 1, y: 0, opacity: 1 }}
                exit={{ scale: 0, opacity: 0 }}
                transition={{ type: "spring", bounce: 0.5, duration: 0.6 }}
                className="grid size-7 place-items-center rounded-full bg-white ring-2 ring-white"
              >
                <PlatformIcon platform={p} size={11} mode="tile" />
              </motion.span>
            ))}
          </AnimatePresence>
          {missing.length > 0 && (
            <motion.span layout className="grid size-7 place-items-center rounded-full border border-dashed border-line-2 bg-white text-muted ring-2 ring-white">
              <Plus className="size-3.5" />
            </motion.span>
          )}
        </div>
        <span className="hidden pr-1.5 text-[12px] text-ink-2 sm:inline">{connected.length ? `${connected.length} linked` : "Link accounts"}</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className="absolute top-11 right-0 z-30 w-[300px] origin-top-right rounded-2xl bg-white p-2 shadow-float ring-1 ring-black/[0.07]"
          >
            <div className="px-2 pt-1.5 pb-2 text-[12px] text-muted">Accounts for this project</div>
            {PLATFORMS.map((p) => {
              const m = PLATFORM_META[p];
              const on = connected.includes(p);
              return (
                <div key={p} className="group flex items-center gap-2.5 rounded-xl px-2 py-2 hover:bg-surface">
                  <PlatformIcon platform={p} size={13} mode="tile" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] leading-tight font-medium">{m.name}</div>
                    <div className="truncate text-[11.5px] leading-tight text-muted">
                      {on ? `${handle(p)}${canPublish(p) ? "" : " · posting off"}` : available(p) ? "Not linked" : "Not set up yet"}
                    </div>
                  </div>
                  {on ? (
                    <button onClick={() => disconnect(p)} className="flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] text-muted ring-1 ring-line transition-colors hover:bg-white hover:text-danger hover:ring-danger/30">
                      <Unplug className="size-3" />Disconnect
                    </button>
                  ) : (
                    <button onClick={() => go(p)} disabled={!available(p) || pending !== null} className="flex h-7 items-center gap-1 rounded-full bg-ink px-2.5 text-[11.5px] font-medium text-white disabled:bg-surface-2 disabled:text-faint">
                      {pending === p ? <Loader2 className="size-3 animate-spin" /> : <Plus className="size-3" />}Connect
                    </button>
                  )}
                </div>
              );
            })}
            <div className="mt-1 flex items-center gap-1.5 border-t border-line px-2 pt-2 pb-1 text-[11px] text-faint"><ShieldCheck className="size-3" />{testMode ? "Dev mode: links the test accounts from .env." : "Publish only, and only after you approve. Never DMs."}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------------- Row above the composer (first run) ---------------- */

export function ConnectRow({ className }: { className?: string }) {
  const { connected, pending, go, handle, available } = useConnectFlow();
  return (
    <div className={cn("flex flex-wrap items-center justify-center gap-2", className)}>
      {PLATFORMS.map((p, i) => {
        const on = connected.includes(p);
        const m = PLATFORM_META[p];
        return (
          <motion.button
            key={p}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 + i * 0.06, layout: { type: "spring", bounce: 0.2 } }}
            onClick={() => go(p)}
            disabled={!on && !available(p)}
            title={!on && !available(p) ? `${m.name} isn't set up on this server yet` : undefined}
            className={cn(
              "flex h-9 items-center gap-2 rounded-full pr-3.5 pl-1.5 text-[12.5px] transition-all disabled:opacity-45",
              on ? "bg-white text-ink shadow-soft ring-1 ring-mint/40" : "bg-white text-ink-2 ring-1 ring-line hover:shadow-soft hover:ring-line-2",
            )}
          >
            <PlatformIcon platform={p} size={11} mode="tile" />
            {on ? (
              <>
                <span className="font-medium">{handle(p)}</span>
                <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="grid size-4 place-items-center rounded-full bg-mint text-white"><Check className="size-2.5" strokeWidth={3} /></motion.span>
              </>
            ) : pending === p ? (
              <><span>Connecting…</span><Loader2 className="size-3 animate-spin text-muted" /></>
            ) : (
              <span>Connect {m.name}</span>
            )}
          </motion.button>
        );
      })}
    </div>
  );
}
