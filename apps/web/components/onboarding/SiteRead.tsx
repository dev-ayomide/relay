"use client";

import { motion } from "motion/react";
import { AlertCircle, Check, Globe, Loader2, RotateCcw } from "lucide-react";
import type { BrandProfile } from "@relay/shared/schemas";

/** The site read as the page sees it: in flight, finished with a profile, or failed with a reason. */
export type SiteReadState = { status: "reading" } | { status: "done"; profile: BrandProfile } | { status: "failed"; error: string };

export type SiteReadProps = { url: string; read: SiteReadState; onDone: () => void; onRetry: () => void };

/**
 * Reading the user's site: one brand card that shows the real steps while it reads, then fills in
 * with what Relay understood. Everything on it comes from the actual profile.
 */
export function SiteRead({ url, read, onDone, onRetry }: SiteReadProps) {
  const p = read.status === "done" ? read.profile : undefined;
  return (
    <div className="mx-auto w-full max-w-[560px]">
      <div className="overflow-hidden rounded-2xl bg-white shadow-float ring-1 ring-line">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[12px] text-muted">
          <Globe className="size-3.5 shrink-0" />
          <span className="truncate font-mono">{url}</span>
          {p && <span className="ml-auto flex items-center gap-1 text-[11.5px] font-medium text-ink"><Check className="size-3.5 text-mint" strokeWidth={3} />Read</span>}
        </div>

        {read.status === "reading" && <Steps />}

        {read.status === "failed" && (
          <div role="alert" className="p-5">
            <div className="flex items-start gap-2 text-[13px] text-danger-ink"><AlertCircle className="mt-0.5 size-4 shrink-0" />{read.error}</div>
            <div className="mt-4 flex gap-2">
              <button onClick={onRetry} className="flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-medium text-white"><RotateCcw className="size-3.5" />Try again</button>
              <button onClick={onDone} className="h-9 rounded-full px-3 text-[12.5px] text-ink-2 ring-1 ring-line hover:bg-surface">Skip for now</button>
            </div>
          </div>
        )}

        {p && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }} className="p-5">
            <div className="flex items-center gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink text-[18px] font-semibold text-white">{p.name.charAt(0)}</span>
              <div className="min-w-0">
                <div className="truncate text-[17px] font-semibold tracking-tight">{p.name}</div>
                <div className="text-[13px] leading-snug text-ink-2">{p.tagline}</div>
              </div>
            </div>
            <p className="mt-4 text-[13px] leading-relaxed text-ink-2">{p.summary}</p>
            <dl className="mt-4 space-y-2.5 border-t border-line pt-4 text-[12.5px]">
              <Row label="Audience" items={p.audience} delay={0.05} />
              <Row label="Voice" items={p.tone} delay={0.1} />
              <Row label="Pillars" items={p.pillars} delay={0.15} />
              <Row label="Niche" items={p.hashtags.map((h) => `#${h}`)} delay={0.2} />
            </dl>
          </motion.div>
        )}
      </div>

      {p && (
        <div className="mt-5 flex items-center justify-center gap-2">
          <button onClick={onRetry} className="flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] text-ink-2 ring-1 ring-line hover:bg-white"><RotateCcw className="size-3.5" />Read again</button>
          <button onClick={onDone} className="h-10 rounded-full bg-ink px-5 text-[13px] font-medium text-white transition-opacity hover:opacity-90">Looks right, continue</button>
        </div>
      )}
    </div>
  );
}

/** The two real steps of a read, with an honest time estimate. */
function Steps() {
  return (
    <div className="space-y-3 p-5 text-[13px]">
      <Step label="Fetching the page" detail="Jina Reader" />
      <Step label="Understanding the product, audience and voice" detail="Muse Ember" delay={1.2} />
      <div className="space-y-2 pt-2">
        {[80, 95, 60].map((w, i) => (
          <div key={i} className="h-2.5 animate-pulse rounded-full bg-surface-2" style={{ width: `${w}%` }} />
        ))}
      </div>
      <p className="text-[11.5px] text-faint">Usually about 10 seconds.</p>
    </div>
  );
}

function Step({ label, detail, delay = 0 }: { label: string; detail: string; delay?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }} className="flex items-center gap-2">
      <Loader2 className="size-3.5 shrink-0 animate-spin text-muted" />
      <span>{label}</span>
      <span className="text-faint">· {detail}</span>
    </motion.div>
  );
}

function Row({ label, items, delay }: { label: string; items: string[]; delay: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }} className="flex gap-3">
      <dt className="w-16 shrink-0 pt-0.5 text-muted">{label}</dt>
      <dd className="flex min-w-0 flex-wrap gap-1">
        {items.map((a) => (
          <span key={a} className="rounded-full bg-surface-2 px-2 py-0.5 text-[11.5px] text-ink-2">{a}</span>
        ))}
      </dd>
    </motion.div>
  );
}
