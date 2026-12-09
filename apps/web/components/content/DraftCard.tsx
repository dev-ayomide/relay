"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check as CheckIcon, ChevronDown, FlaskConical, Mic, Target, TriangleAlert, Wand2 } from "lucide-react";
import type { Brief, Check, CheckedDraft } from "@relay/shared/schemas";
import type { DraftOutput } from "@relay/shared/ui";
import { cn } from "@/lib/cn";
import { CopyButton } from "@/components/ui/CopyButton";
import { PlatformIcon } from "@/components/icons/brands";

const SIGNAL = { watch: "Hold attention", like: "Earn a save", send: "Get sent on" } as const;
const CHECK_LABEL: Record<Check["id"], string> = { length: "Length", safe_zone: "Safe zones", brand: "Brand rules", repeat: "Not a repeat", claims: "Claims backed", voice: "Voice on frame 1" };
const UNIT = { video: "Beat", carousel: "Slide", post: "" } as const;
const MAKE = { video: "video", carousel: "carousel", post: "image" } as const;

/** The brief a post is written from: who, what promise, what proof, and the one number. */
export function BriefCard({ brief }: { brief: Brief }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-[11.5px] text-muted">
        <PlatformIcon platform={brief.platform} size={12} />
        <span className="capitalize">{brief.format}</span> for <span className="capitalize">{brief.platform}</span>
        <span className="ml-auto flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-accent"><Target className="size-3" />{SIGNAL[brief.signal]}</span>
      </div>
      <div className="px-3 py-2.5">
        <p className="font-serif text-[19px] leading-[1.15] tracking-tight">{brief.promise}</p>
        <p className="mt-1.5 text-[12.5px] leading-snug text-muted">For {brief.audience.charAt(0).toLowerCase() + brief.audience.slice(1)}</p>
      </div>
      <dl className="grid grid-cols-[72px_1fr] gap-x-2 gap-y-1.5 border-t border-line px-3 py-2.5 text-[12.5px]">
        <dt className="text-muted">Proof</dt>
        <dd>{brief.proof.length ? brief.proof.map((p) => <div key={p.text} className="leading-snug">{p.text} <span className="text-[11px] text-faint">· {p.source}</span></div>) : <span className="text-muted">None given, so no claims</span>}</dd>
        <dt className="text-muted">Moves</dt>
        <dd className="leading-snug"><span className="font-medium">{brief.metric}</span> · {brief.target}</dd>
        {brief.avoid.length > 0 && (
          <>
            <dt className="text-muted">Avoid</dt>
            <dd className="leading-snug">{brief.avoid.join(" · ")}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

export function Checks({ checks }: { checks: Check[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {checks.map((c) => (
        <span key={c.id} title={c.note} className={cn("flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]", c.ok ? "bg-mint/10 text-mint" : "bg-amber/15 text-amber-ink")}>
          {c.ok ? <CheckIcon className="size-3" /> : <TriangleAlert className="size-3" />}
          {CHECK_LABEL[c.id]}
        </span>
      ))}
    </div>
  );
}

function Body({ d, format }: { d: CheckedDraft; format: Brief["format"] }) {
  const failed = d.checks.filter((c) => !c.ok);
  const full = [d.parts.map((p) => p.text).join("\n\n"), d.caption, d.hashtags.map((h) => `#${h}`).join(" ")].filter(Boolean).join("\n\n");
  return (
    <div className="space-y-2.5 px-3 pb-3">
      <ol className="space-y-1.5">
        {d.parts.map((p, i) => (
          <li key={i} className="flex gap-2.5 text-[12.5px]">
            <span className="w-12 shrink-0 pt-px font-mono text-[10.5px] whitespace-nowrap text-faint">{UNIT[format] ? `${UNIT[format]} ${i + 1}` : `${i + 1}`}</span>
            <div className="min-w-0 leading-snug">
              <div>{p.text}</div>
              {p.say && <div className="mt-0.5 flex items-start gap-1 text-[12px] text-muted"><Mic className="mt-0.5 size-3 shrink-0" />{p.say}</div>}
            </div>
          </li>
        ))}
      </ol>
      <div className="group relative rounded-xl bg-surface px-3 py-2 text-[12.5px] leading-snug">
        <div className="text-[10.5px] text-muted">Caption</div>
        <p className="mt-0.5 whitespace-pre-wrap">{d.caption}</p>
        {d.hashtags.length > 0 && <p className="mt-1 text-accent">{d.hashtags.map((h) => `#${h}`).join(" ")}</p>}
        <CopyButton text={full} className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100" />
      </div>
      <Checks checks={d.checks} />
      {failed.map((c) => <p key={c.id} className="text-[11.5px] leading-snug text-amber-ink">{c.note}</p>)}
      {d.fixes.length > 0 && <p className="text-[11.5px] leading-snug text-muted">Editor’s notes: {d.fixes.join(" · ")}</p>}
    </div>
  );
}

/**
 * Three angles on one brief. The one Relay picked is open, with the reason; the others fold away
 * but stay one tap from being compared.
 */
export function DraftCard({ draft, onAction }: { draft: DraftOutput; onAction?: (text: string) => void }) {
  const [open, setOpen] = useState(draft.chosen);
  const { brief, angles } = draft;
  const order = [draft.chosen, ...angles.map((_, i) => i).filter((i) => i !== draft.chosen)];
  const picked = angles[draft.chosen];
  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="border-b border-line px-3 py-2 text-[11.5px] text-muted">
        Three angles on “{brief.topic}”{draft.rounds ? ` · ${draft.rounds} fix round${draft.rounds > 1 ? "s" : ""}` : ""}
      </div>
      {order.map((i) => {
        const d = angles[i];
        const chosen = i === draft.chosen;
        const failed = d.checks.filter((c) => !c.ok).length;
        return (
          <div key={i} className={cn("border-b border-line last:border-0", chosen && "bg-gradient-to-b from-accent-soft/40 to-transparent")}>
            <button onClick={() => setOpen(open === i ? -1 : i)} className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left" aria-expanded={open === i}>
              <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold tabular-nums", d.score >= 7 ? "bg-mint/12 text-mint" : d.score >= 5 ? "bg-amber/15 text-amber-ink" : "bg-danger-soft text-danger-ink")} title="Editor’s score out of 10">
                {Math.round(d.score)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
                  <span className="font-medium text-ink">{d.angle}</span>
                  {d.experiment && <span className="flex items-center gap-0.5 rounded-full bg-surface-2 px-1.5 text-[10.5px]"><FlaskConical className="size-2.5" />experiment</span>}
                  {chosen && <span className="rounded-full bg-ink px-1.5 text-[10.5px] text-white">picked</span>}
                  {failed > 0 && <span className="flex items-center gap-0.5 text-amber-ink"><TriangleAlert className="size-3" />{failed}</span>}
                </div>
                <div className="mt-0.5 text-[14px] leading-snug font-medium">“{d.hook}”</div>
                {chosen && open !== i && <p className="mt-1 text-[12px] leading-snug text-muted">{draft.why}</p>}
              </div>
              <ChevronDown className={cn("mt-1 size-4 shrink-0 text-faint transition-transform", open === i && "rotate-180")} />
            </button>
            <AnimatePresence initial={false}>
              {open === i && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                  {chosen && <p className="px-3 pb-2 text-[12.5px] leading-snug"><span className="font-medium">Why this one:</span> {draft.why}</p>}
                  <Body d={d} format={brief.format} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
      {onAction && (
        <div className="border-t border-line px-3 py-2">
          <button onClick={() => onAction(`Make the “${picked.angle}” ${MAKE[brief.format]} from this draft`)} className="flex h-8 w-full items-center justify-center gap-1.5 rounded-full bg-ink text-[12.5px] font-medium text-white">
            <Wand2 className="size-3.5" />Make this {MAKE[brief.format]}
          </button>
        </div>
      )}
    </div>
  );
}
