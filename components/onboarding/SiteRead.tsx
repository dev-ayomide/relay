"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Globe, Lock, Check, Type, Users, Hash, MessageSquareQuote, Target, Loader2, AlertCircle, RotateCcw } from "lucide-react";
import { cn } from "@/lib/cn";
import type { BrandProfile } from "@/lib/agent/schemas";

/** The site read as the page sees it: in flight, finished with a profile, or failed with a reason. */
export type SiteReadState = { status: "reading" } | { status: "done"; profile: BrandProfile } | { status: "failed"; error: string };

export type SiteReadProps = { url: string; read: SiteReadState; onDone: () => void; onRetry: () => void };

type Finding = { key: string; icon: typeof Type; label: string; value: string };

/** What we show, built only from the real profile. */
function findingsOf(p: BrandProfile): Finding[] {
  return [
    { key: "product", icon: Type, label: "Product", value: p.name },
    { key: "promise", icon: Target, label: "Promise", value: p.tagline },
    { key: "audience", icon: Users, label: "Audience", value: p.audience.join(" · ") },
    { key: "tone", icon: MessageSquareQuote, label: "Voice", value: p.tone.join(" · ") },
    { key: "niche", icon: Hash, label: "Niche", value: p.hashtags.map((h) => `#${h}`).join(" ") },
  ];
}
const COUNT = 5;

/** Reveals findings one by one once the read is done; returns how many are visible. */
function useReveal(ready: boolean, every = 380) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!ready) return;
    const ts = Array.from({ length: COUNT }, (_, i) => setTimeout(() => setN(i + 1), 150 + i * every));
    return () => ts.forEach(clearTimeout);
  }, [ready, every]);
  return ready ? n : 0;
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

function Failed({ read, onRetry, onDone }: { read: SiteReadState; onRetry: () => void; onDone: () => void }) {
  if (read.status !== "failed") return null;
  return (
    <div role="alert" className="rounded-2xl bg-danger-soft p-4 text-[13px] text-danger-ink ring-1 ring-danger-line">
      <div className="flex items-start gap-2"><AlertCircle className="mt-0.5 size-4 shrink-0" />{read.error}</div>
      <div className="mt-3 flex gap-2">
        <button onClick={onRetry} className="flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[12.5px] font-medium text-ink ring-1 ring-danger-line"><RotateCcw className="size-3" />Try again</button>
        <button onClick={onDone} className="h-8 rounded-full px-3 text-[12.5px] text-ink underline underline-offset-2">Skip; I’ll read it later</button>
      </div>
    </div>
  );
}

function Reading({ url }: { url: string }) {
  return <div className="flex items-center gap-1.5 px-1 text-[12px]"><Loader2 className="size-3.5 animate-spin text-accent" /><span className="shimmer-text">Reading {url}… about 10 seconds</span></div>;
}

/** A neutral page skeleton for the scan to pass over; fills in with the real name and tagline. */
function SiteSketch({ highlight, profile }: { highlight: number; profile?: BrandProfile }) {
  const hl = (i: number) => cn("rounded transition-all duration-500", highlight === i ? "bg-accent/20 ring-2 ring-accent" : "");
  return (
    <div className="space-y-3 bg-[#F7F6F2] p-5">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] font-bold text-ink"><span className="size-4 rounded bg-ink" />{profile?.name ?? <span className="h-2 w-12 rounded-full bg-black/10" />}</span>
        <span className="flex gap-2">{[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-8 rounded-full bg-black/10" />)}</span>
      </div>
      <div className={cn("pt-4", hl(1))}>
        {profile ? <div className="font-serif text-[20px] leading-tight text-ink">{profile.tagline}</div> : <div className="space-y-2"><div className="h-4 w-4/5 rounded-full bg-black/10" /><div className="h-4 w-3/5 rounded-full bg-black/10" /></div>}
      </div>
      <div className={cn("space-y-1", hl(0))}>
        <div className="h-1.5 w-4/5 rounded-full bg-black/10" />
        <div className="h-1.5 w-3/5 rounded-full bg-black/10" />
      </div>
      <div className={cn("grid grid-cols-3 gap-2 pt-2", hl(2))}>{[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-lg bg-white/80" />)}</div>
      <div className={cn("space-y-1 pt-1", hl(3))}>
        <div className="h-1.5 w-full rounded-full bg-black/10" />
        <div className="h-1.5 w-2/3 rounded-full bg-black/10" />
      </div>
      <div className={cn("flex gap-2", hl(4))}>{[0, 1].map((i) => <span key={i} className="h-5 w-16 rounded-full bg-black/10" />)}</div>
    </div>
  );
}

/* A — a browser frame with a scan beam; findings pop out beside it */
export function SiteReadBrowser({ url, read, onDone, onRetry }: SiteReadProps) {
  const profile = read.status === "done" ? read.profile : undefined;
  const n = useReveal(!!profile);
  const findings = profile ? findingsOf(profile) : [];
  return (
    // items-start: the page frame keeps its own height instead of stretching to the findings column.
    <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[1fr_260px]">
      <div className="relative overflow-hidden rounded-2xl bg-white shadow-float ring-1 ring-black/5">
        <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-2">
          <span className="flex gap-1">{[0, 1, 2].map((i) => <span key={i} className="size-2.5 rounded-full bg-line-2" />)}</span>
          <span className="mx-auto flex items-center gap-1.5 rounded-md bg-white px-3 py-0.5 font-mono text-[11px] text-muted ring-1 ring-line"><Lock className="size-2.5" />{url}</span>
        </div>
        <div className="relative">
          <SiteSketch highlight={n - 1} profile={profile} />
          {read.status === "reading" && (
            <div className="animate-scan pointer-events-none absolute inset-x-0 top-0 h-full">
              <div className="h-16 bg-gradient-to-b from-transparent via-accent/15 to-accent/30" />
              <div className="h-px bg-accent shadow-[0_0_12px_2px_rgba(91,91,246,0.6)]" />
            </div>
          )}
        </div>
      </div>
      <div className="space-y-2">
        {findings.slice(0, n).map((f) => (
          <motion.div key={f.key} initial={{ opacity: 0, x: -12, filter: "blur(4px)" }} animate={{ opacity: 1, x: 0, filter: "blur(0px)" }} className="rounded-xl bg-white p-2.5 shadow-soft ring-1 ring-line">
            <div className="flex items-center gap-1.5 text-[11px] text-muted"><f.icon className="size-3" />{f.label}</div>
            <div className="mt-0.5 text-[12.5px] font-medium">{f.value}</div>
          </motion.div>
        ))}
        {read.status === "reading" && <Reading url={url} />}
        <Failed read={read} onRetry={onRetry} onDone={onDone} />
        <DoneBtn show={n >= COUNT} onDone={onDone} />
      </div>
    </div>
  );
}

/* B — a log of the real steps, chips land below */
export function SiteReadLog({ url, read, onDone, onRetry }: SiteReadProps) {
  const profile = read.status === "done" ? read.profile : undefined;
  const n = useReveal(!!profile, 300);
  const lines: { text: string; ok: boolean }[] = [
    { text: `GET https://${url} via Jina Reader`, ok: read.status !== "reading" },
    { text: "extract name, promise, audience, voice, niche (Muse Ember)", ok: !!profile },
  ];
  return (
    <div className="mx-auto max-w-[560px]">
      <div className="rounded-2xl bg-ink p-4 font-mono text-[12px] leading-relaxed text-white/80 shadow-float">
        {lines.map((l, i) => (
          <motion.div key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-2">
            <span className={l.ok ? "text-[#19C29B]" : read.status === "failed" ? "text-danger" : "text-[#FFB547]"}>{l.ok ? "✓" : read.status === "failed" ? "✕" : "›"}</span>
            <span>{l.text}</span>
          </motion.div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {(profile ? findingsOf(profile) : []).slice(0, n).map((f) => (
          <motion.span key={f.key} initial={{ opacity: 0, scale: 0.8, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: "spring", bounce: 0.4 }} className="flex items-center gap-1.5 rounded-full bg-white py-1 pr-3 pl-1 text-[12.5px] shadow-soft ring-1 ring-line">
            <span className="grid size-6 place-items-center rounded-full bg-surface-2"><f.icon className="size-3" /></span>
            <span className="text-muted">{f.label}</span>
            <span className="font-medium">{f.value}</span>
          </motion.span>
        ))}
      </div>
      <div className="mt-3">
        {read.status === "reading" && <Reading url={url} />}
        <Failed read={read} onRetry={onRetry} onDone={onDone} />
      </div>
      <DoneBtn show={n >= COUNT} onDone={onDone} />
    </div>
  );
}

/* C — the page on the left becomes a brand card on the right */
export function SiteReadCard({ url, read, onDone, onRetry }: SiteReadProps) {
  const profile = read.status === "done" ? read.profile : undefined;
  const n = useReveal(!!profile, 320);
  return (
    <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-2">
      <div className="relative overflow-hidden rounded-2xl ring-1 ring-black/5">
        <div className={cn("transition-all duration-1000", n >= COUNT ? "opacity-40 blur-[1px] grayscale" : "")}>
          <SiteSketch highlight={n - 1} profile={profile} />
        </div>
        <div className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 font-mono text-[10.5px] text-muted"><Globe className="size-3" />{url}</div>
      </div>
      <div className="relative rounded-3xl bg-white p-5 shadow-float ring-1 ring-black/5">
        <div className="flex items-center gap-3">
          <motion.span initial={{ scale: 0 }} animate={{ scale: n >= 1 ? 1 : 0 }} className="grid size-11 place-items-center rounded-xl bg-ink text-[18px] font-bold text-white">{profile?.name.charAt(0) ?? ""}</motion.span>
          <div>
            <div className="text-[16px] font-semibold">{n >= 1 && profile ? profile.name : <Skel w={80} />}</div>
            <div className="text-[12px] text-muted">{n >= 1 && profile ? profile.pillars[0] : <Skel w={140} />}</div>
          </div>
        </div>
        <div className="mt-4 font-serif text-[20px] leading-snug">{n >= 2 && profile ? <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }}>“{profile.tagline}”</motion.span> : <><Skel w={240} /><Skel w={180} /></>}</div>
        <div className="mt-4 space-y-2 text-[12.5px]">
          <Row label="Audience" on={n >= 3}>{profile?.audience.map((a) => <Tag key={a}>{a}</Tag>)}</Row>
          <Row label="Voice" on={n >= 4}>{profile?.tone.map((a) => <Tag key={a}>{a}</Tag>)}</Row>
          <Row label="Niche" on={n >= 5}>{profile?.hashtags.map((a) => <Tag key={a}>#{a}</Tag>)}</Row>
        </div>
        {n >= COUNT && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -top-2 -right-2 grid size-7 place-items-center rounded-full bg-mint text-white ring-4 ring-white"><Check className="size-4" strokeWidth={3} /></motion.span>}
        <div className="mt-3">
          {read.status === "reading" && <Reading url={url} />}
          <Failed read={read} onRetry={onRetry} onDone={onDone} />
        </div>
        <DoneBtn show={n >= COUNT} onDone={onDone} />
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
