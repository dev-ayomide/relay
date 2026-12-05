"use client";

import { useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Loader2, ShieldCheck, Eye, Send, BarChart3, ArrowRight, Lock } from "lucide-react";
import { cn } from "@/lib/cn";
import { PLATFORMS, PLATFORM_META, PlatformIcon, RelayMark, type Platform } from "@/components/icons/brands";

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

const SCOPES = [
  { icon: Eye, label: "Read posts & insights" },
  { icon: Send, label: "Publish & schedule" },
  { icon: BarChart3, label: "Audience analytics" },
];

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
            <span className="pointer-events-none absolute -top-10 -right-10 size-28 rounded-full opacity-[0.12] blur-2xl transition-opacity group-hover:opacity-25" style={{ background: m.tint }} />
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

/* B — orbit drag: drag a platform into the core (or click it) */
export function ConnectOrbit(props: ConnectProps) {
  const { pending, go } = useAuth(props);
  const stage = useRef<HTMLDivElement>(null);
  const core = useRef<HTMLDivElement>(null);
  const [hot, setHot] = useState(false);
  const pos: Record<Platform, { x: number; y: number }> = { instagram: { x: -118, y: -46 }, tiktok: { x: 118, y: -46 }, facebook: { x: 0, y: 82 } };

  const overCore = (pt: { x: number; y: number }) => {
    const r = core.current?.getBoundingClientRect();
    if (!r) return false;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    return Math.hypot(pt.x - cx, pt.y - cy) < 56;
  };

  return (
    <div ref={stage} className="relative h-[230px] overflow-hidden rounded-2xl bg-surface ring-1 ring-line [background-image:radial-gradient(#DADAD6_1px,transparent_1px)] [background-size:16px_16px]">
      <svg className="pointer-events-none absolute top-1/2 left-1/2 overflow-visible" width={0} height={0}>
        {PLATFORMS.map((p) => {
          const done = props.connected.includes(p);
          return (
            <motion.line
              key={p}
              x1={0} y1={0}
              x2={pos[p].x} y2={pos[p].y}
              stroke={done ? PLATFORM_META[p].tint : "#D4D4D0"}
              strokeWidth={done ? 1.6 : 1}
              strokeDasharray={done ? "0" : "3 5"}
              initial={false}
              animate={{ opacity: done || pending === p ? 1 : 0.7 }}
            />
          );
        })}
      </svg>
      <div ref={core} className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        <motion.div animate={{ scale: hot ? 1.15 : 1 }} className="relative grid size-16 place-items-center">
          <span className={cn("agent-gradient animate-spin-slow absolute inset-0 rounded-full blur-md transition-opacity", hot || pending ? "opacity-80" : "opacity-30")} />
          <span className="relative grid size-14 place-items-center rounded-full bg-ink"><RelayMark size={28} /></span>
        </motion.div>
      </div>
      {PLATFORMS.map((p) => {
        const done = props.connected.includes(p);
        return (
          <div key={p} className="absolute" style={{ left: `calc(50% + ${pos[p].x - 22}px)`, top: `calc(50% + ${pos[p].y - 22}px)` }}>
          <motion.div
            drag={!done}
            dragSnapToOrigin
            dragMomentum={false}
            onDrag={(_, i) => setHot(overCore(i.point))}
            onDragEnd={(_, i) => {
              setHot(false);
              if (overCore(i.point)) go(p);
            }}
            onTap={() => go(p)}
            whileDrag={{ scale: 1.08, zIndex: 10 }}
            className="cursor-grab active:cursor-grabbing"
          >
            <div className={cn("relative grid size-11 place-items-center rounded-full bg-white shadow-float ring-1", done ? "ring-mint/40" : "ring-black/5")}>
              {pending === p ? <Loader2 className="size-4 animate-spin text-accent" /> : <PlatformIcon platform={p} size={18} />}
              {done && <span className="absolute -right-0.5 -bottom-0.5 grid size-4 place-items-center rounded-full bg-mint text-white ring-2 ring-white"><Check className="size-2.5" strokeWidth={3} /></span>}
            </div>
          </motion.div>
          </div>
        );
      })}
      <div className="absolute inset-x-0 bottom-2.5 text-center text-[11.5px] text-muted">
        {props.connected.length === 3 ? "All linked. Relay can post everywhere." : "Drag a platform into Relay — or tap it"}
      </div>
    </div>
  );
}

/* C — stepper: one platform at a time, with the permissions spelled out */
export function ConnectStepper(props: ConnectProps) {
  const { pending, go } = useAuth(props);
  const firstOpen = PLATFORMS.findIndex((p) => !props.connected.includes(p));
  const [i, setI] = useState(Math.max(0, firstOpen));
  const p = PLATFORMS[i];
  const m = PLATFORM_META[p];
  const done = props.connected.includes(p);
  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-center gap-1 border-b border-line px-3 py-2">
        {PLATFORMS.map((q, k) => (
          <button key={q} onClick={() => setI(k)} className={cn("flex items-center gap-1.5 rounded-full px-2 py-1 text-[11.5px]", k === i ? "bg-surface-2 text-ink" : "text-muted")}>
            {props.connected.includes(q) ? <span className="grid size-3.5 place-items-center rounded-full bg-mint text-white"><Check className="size-2" strokeWidth={3} /></span> : <span className="grid size-3.5 place-items-center rounded-full ring-1 ring-line-2 text-[9px]">{k + 1}</span>}
            {PLATFORM_META[q].name}
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={p} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.22 }} className="p-4">
          <div className="flex items-center gap-3">
            <div className="flex items-center">
              <span className="grid size-10 place-items-center rounded-xl bg-ink"><RelayMark size={24} /></span>
              <span className="mx-1.5 flex gap-0.5">{[0, 1, 2].map((d) => <span key={d} className={cn("size-1 rounded-full", pending === p ? "animate-pulse bg-accent" : "bg-line-2")} style={{ animationDelay: `${d * 120}ms` }} />)}</span>
              <PlatformIcon platform={p} size={20} mode="tile" />
            </div>
            <div>
              <div className="text-[14px] font-semibold">Relay wants to access {m.name}</div>
              <div className="flex items-center gap-1 text-[11.5px] text-muted"><Lock className="size-3" />You can revoke this any time</div>
            </div>
          </div>
          <ul className="mt-3 space-y-1.5">
            {SCOPES.map((s) => (
              <li key={s.label} className="flex items-center gap-2 text-[12.5px] text-ink-2">
                <s.icon className="size-3.5 text-muted" />{s.label}
                <Check className="ml-auto size-3.5 text-mint" />
              </li>
            ))}
          </ul>
          <div className="mt-4 flex items-center gap-2">
            {done ? (
              <button onClick={() => setI((i + 1) % 3)} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-mint/10 text-[12.5px] font-medium text-mint">
                <ShieldCheck className="size-4" /> {m.handle} connected <ArrowRight className="size-3.5" />
              </button>
            ) : (
              <button
                onClick={async () => {
                  await go(p);
                  setTimeout(() => setI((x) => Math.min(2, x + 1)), 500);
                }}
                className="flex h-9 flex-1 items-center justify-center gap-2 rounded-full text-[12.5px] font-medium text-white"
                style={{ background: p === "instagram" ? "linear-gradient(90deg,#FF7A00,#FF0069,#D300C5)" : p === "facebook" ? "#0866FF" : "#0B0B0C" }}
              >
                {pending === p ? <Loader2 className="size-4 animate-spin" /> : <PlatformIcon platform={p} size={14} mode="mono" />}
                Continue with {m.name}
              </button>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export const CONNECT_VARIANTS = [ConnectCards, ConnectOrbit, ConnectStepper];
