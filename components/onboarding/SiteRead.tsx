"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Globe, Lock, Check, Type, Users, Palette, MessageSquareQuote, Target, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { CLIENT } from "@/lib/brand";

export type SiteReadProps = { url: string; onDone: () => void };

const FINDINGS = [
  { key: "product", icon: Type, label: "Product", value: "Focus timer + auto‑planner" },
  { key: "promise", icon: Target, label: "Promise", value: CLIENT.tagline },
  { key: "audience", icon: Users, label: "Audience", value: CLIENT.audience.join(" · ") },
  { key: "tone", icon: MessageSquareQuote, label: "Voice", value: CLIENT.tone.join(" · ") },
  { key: "colors", icon: Palette, label: "Brand colours", value: "" },
];

/** Reveals findings one by one; returns how many are visible. */
function useReveal(start = 900, every = 850) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const ts: ReturnType<typeof setTimeout>[] = [];
    FINDINGS.forEach((_, i) => ts.push(setTimeout(() => setN(i + 1), start + i * every)));
    return () => ts.forEach(clearTimeout);
  }, [start, every]);
  return n;
}

function Swatches() {
  return (
    <span className="flex gap-1">
      {CLIENT.colors.map((c) => <span key={c} className="size-4 rounded-full ring-1 ring-black/10" style={{ background: c }} />)}
    </span>
  );
}

function DoneBtn({ show, onDone }: { show: boolean; onDone: () => void }) {
  return (
    <AnimatePresence>
      {show && (
        <motion.button initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} onClick={onDone} className="mt-5 h-10 rounded-full bg-ink px-5 text-[13px] font-medium text-white">
          Looks right — continue
        </motion.button>
      )}
    </AnimatePresence>
  );
}

/** A skeleton of the client's site so the scan has something to read. */
function FakeSite({ highlight }: { highlight: number }) {
  const hl = (i: number) => cn("rounded transition-all duration-500", highlight === i ? "bg-accent/25 ring-2 ring-accent" : "");
  return (
    <div className="space-y-3 p-5" style={{ background: CLIENT.colors[2] }}>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] font-bold" style={{ color: CLIENT.colors[1] }}><span className="size-4 rounded" style={{ background: CLIENT.colors[0] }} />Tempo</span>
        <span className="flex gap-2">{[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-8 rounded-full bg-black/10" />)}</span>
      </div>
      <div className={cn("pt-4", hl(1))}>
        <div className="font-serif text-[22px] leading-tight" style={{ color: CLIENT.colors[1] }}>The focus timer that<br />plans your deep work.</div>
      </div>
      <div className={cn("space-y-1", hl(0))}>
        <div className="h-1.5 w-4/5 rounded-full bg-black/10" />
        <div className="h-1.5 w-3/5 rounded-full bg-black/10" />
      </div>
      <div className={cn("flex gap-2", hl(4))}>
        <span className="h-6 w-20 rounded-full" style={{ background: CLIENT.colors[0] }} />
        <span className="h-6 w-16 rounded-full ring-1 ring-black/15" />
      </div>
      <div className={cn("grid grid-cols-3 gap-2 pt-2", hl(2))}>
        {[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-lg bg-white/70" />)}
      </div>
      <div className={cn("space-y-1 pt-1", hl(3))}>
        <div className="h-1.5 w-full rounded-full bg-black/10" />
        <div className="h-1.5 w-2/3 rounded-full bg-black/10" />
      </div>
    </div>
  );
}

/* A — a browser frame with a scan beam; callouts pop out beside it */
export function SiteReadBrowser({ url, onDone }: SiteReadProps) {
  const n = useReveal();
  return (
    <div className="grid grid-cols-[1fr_260px] gap-5">
      <div className="relative overflow-hidden rounded-2xl bg-white shadow-float ring-1 ring-black/5">
        <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
          <span className="flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="size-2.5 rounded-full bg-line-2" />)}</span>
          <span className="mx-auto flex items-center gap-1.5 rounded-md bg-white px-3 py-0.5 font-mono text-[11px] text-muted ring-1 ring-line"><Lock className="size-2.5" />{url}</span>
        </div>
        <div className="relative">
          <FakeSite highlight={n - 1} />
          {n < FINDINGS.length && (
            <div className="animate-scan pointer-events-none absolute inset-x-0 top-0 h-full">
              <div className="h-16 bg-gradient-to-b from-transparent via-accent/15 to-accent/30" />
              <div className="h-px bg-accent shadow-[0_0_12px_2px_rgba(91,91,246,0.6)]" />
            </div>
          )}
        </div>
      </div>
      <div className="space-y-2">
        {FINDINGS.slice(0, n).map((f) => (
          <motion.div key={f.key} initial={{ opacity: 0, x: -12, filter: "blur(4px)" }} animate={{ opacity: 1, x: 0, filter: "blur(0px)" }} className="rounded-xl bg-white p-2.5 shadow-soft ring-1 ring-line">
            <div className="flex items-center gap-1.5 text-[11px] text-muted"><f.icon className="size-3" />{f.label}</div>
            <div className="mt-0.5 text-[12.5px] font-medium">{f.key === "colors" ? <Swatches /> : f.value}</div>
          </motion.div>
        ))}
        {n < FINDINGS.length && <div className="flex items-center gap-1.5 px-1 text-[12px]"><Loader2 className="size-3.5 animate-spin text-accent" /><span className="shimmer-text">Reading {url}…</span></div>}
        <DoneBtn show={n >= FINDINGS.length} onDone={onDone} />
      </div>
    </div>
  );
}

/* B — an extraction log that types out, chips land below */
export function SiteReadLog({ url, onDone }: SiteReadProps) {
  const n = useReveal(700, 750);
  const lines = [
    `GET https://${url}  200  ·  14 pages`,
    `parse <title>, <meta>, hero, pricing`,
    `classify audience from copy + testimonials`,
    `sample 2,400 words for voice`,
    `extract palette from CSS + logo`,
  ];
  return (
    <div className="mx-auto max-w-[560px]">
      <div className="rounded-2xl bg-ink p-4 font-mono text-[12px] leading-relaxed text-white/80 shadow-float">
        {lines.slice(0, Math.min(lines.length, n + 1)).map((l, i) => (
          <motion.div key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-2">
            <span className={i < n ? "text-[#19C29B]" : "text-[#FFB547]"}>{i < n ? "✓" : "›"}</span>
            <Typed text={l} />
          </motion.div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {FINDINGS.slice(0, n).map((f) => (
          <motion.span key={f.key} initial={{ opacity: 0, scale: 0.8, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: "spring", bounce: 0.4 }} className="flex items-center gap-1.5 rounded-full bg-white py-1 pr-3 pl-1 text-[12.5px] shadow-soft ring-1 ring-line">
            <span className="grid size-6 place-items-center rounded-full bg-surface-2"><f.icon className="size-3" /></span>
            <span className="text-muted">{f.label}</span>
            {f.key === "colors" ? <Swatches /> : <span className="font-medium">{f.value}</span>}
          </motion.span>
        ))}
      </div>
      <DoneBtn show={n >= FINDINGS.length} onDone={onDone} />
    </div>
  );
}

function Typed({ text }: { text: string }) {
  const [k, setK] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setK((x) => (x >= text.length ? x : x + 2)), 16);
    return () => clearInterval(iv);
  }, [text]);
  return <span>{text.slice(0, k)}</span>;
}

/* C — the raw page on the left becomes a brand card on the right */
export function SiteReadCard({ url, onDone }: SiteReadProps) {
  const n = useReveal(800, 800);
  return (
    <div className="grid grid-cols-2 items-center gap-6">
      <div className="relative overflow-hidden rounded-2xl ring-1 ring-black/5">
        <div className={cn("transition-all duration-1000", n >= FINDINGS.length ? "opacity-40 blur-[1px] grayscale" : "")}>
          <FakeSite highlight={n - 1} />
        </div>
        <div className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 font-mono text-[10.5px] text-muted"><Globe className="size-3" />{url}</div>
      </div>
      <div className="relative rounded-3xl bg-white p-5 shadow-float ring-1 ring-black/5">
        <div className="flex items-center gap-3">
          <motion.span initial={{ scale: 0 }} animate={{ scale: n >= 1 ? 1 : 0 }} className="grid size-11 place-items-center rounded-xl text-[18px] font-bold text-white" style={{ background: CLIENT.colors[0] }}>T</motion.span>
          <div>
            <div className="text-[16px] font-semibold">{n >= 1 ? CLIENT.name : <Skel w={80} />}</div>
            <div className="text-[12px] text-muted">{n >= 1 ? "Focus timer + auto‑planner" : <Skel w={140} />}</div>
          </div>
        </div>
        <div className="mt-4 font-serif text-[20px] leading-snug">{n >= 2 ? <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }}>“{CLIENT.tagline}”</motion.span> : <><Skel w={240} /><Skel w={180} /></>}</div>
        <div className="mt-4 space-y-2 text-[12.5px]">
          <Row label="Audience" on={n >= 3}>{CLIENT.audience.map((a) => <Tag key={a}>{a}</Tag>)}</Row>
          <Row label="Voice" on={n >= 4}>{CLIENT.tone.map((a) => <Tag key={a}>{a}</Tag>)}</Row>
          <Row label="Colours" on={n >= 5}><Swatches /></Row>
        </div>
        {n >= FINDINGS.length && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -top-2 -right-2 grid size-7 place-items-center rounded-full bg-mint text-white ring-4 ring-white"><Check className="size-4" strokeWidth={3} /></motion.span>}
        <DoneBtn show={n >= FINDINGS.length} onDone={onDone} />
      </div>
    </div>
  );
}

function Skel({ w }: { w: number }) {
  return <span className="my-1 block h-3 animate-pulse rounded-full bg-surface-2" style={{ width: w }} />;
}
function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11.5px]">{children}</span>;
}
function Row({ label, on, children }: { label: string; on: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-16 text-muted">{label}</span>
      {on ? <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="flex flex-wrap gap-1">{children}</motion.span> : <Skel w={120} />}
    </div>
  );
}

export const SITE_READ_VARIANTS = [SiteReadBrowser, SiteReadLog, SiteReadCard];
