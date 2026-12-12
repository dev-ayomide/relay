"use client";

import { useState, type ReactNode } from "react";
import { MediaThumb } from "@/components/content/MediaCard";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { motion } from "motion/react";
import { Globe, Check, Play, Hourglass, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { PLATFORM_META, PlatformIcon, RelayMark, type Platform } from "@/components/icons/brands";
import { NICHE, PLAN, PLAN_DAYS, CRITIQUE } from "@/lib/mock-data";
import { PRODUCT } from "@/lib/brand";
import { useStore, handleFor } from "@/lib/store";
import { FakeFrame, usePlayback } from "@/components/content/FakeVideo";
import { useLightbox } from "@/components/content/Lightbox";
import type { CanvasNode } from "@/lib/types";
import { ACTION_META } from "@/components/icons/actions";
import { useRender } from "@/lib/client/use-render";
import { ReelMedia } from "@/components/content/ReelMedia";
import type { NichePost } from "@relay/shared/schemas";

export type NodeData = CanvasNode & { working?: boolean; status_line?: string };
export type RelayNodeT = Node<NodeData>;

function Handles() {
  return (
    <>
      <Handle type="target" position={Position.Left} />
      <Handle type="source" position={Position.Right} />
    </>
  );
}

/** Every node springs in the same way. */
function Pop({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.6, filter: "blur(8px)" }}
      animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
      transition={{ type: "spring", bounce: 0.3, duration: 0.7 }}
      className={className}
    >
      {children}
      <Handles />
    </motion.div>
  );
}

const card = "rounded-2xl bg-white shadow-float ring-1 ring-black/[0.06]";

function WorkingRing({ on, radius = "rounded-2xl" }: { on?: boolean; radius?: string }) {
  if (!on) return null;
  return (
    <span className={cn("pointer-events-none absolute -inset-[3px] -z-10 overflow-hidden", radius)}>
      <span className="agent-gradient animate-spin-slow absolute top-1/2 left-1/2 aspect-square w-[180%] -translate-x-1/2 -translate-y-1/2 [animation-duration:2.5s]" />
    </span>
  );
}

/* ---------------- Agent ---------------- */

export function AgentNode({ data }: NodeProps<RelayNodeT>) {
  return (
    <Pop className="flex flex-col items-center gap-2">
      <div className="relative grid size-[100px] place-items-center">
        <span className="absolute inset-0 rounded-full ring-1 ring-line" />
        {data.working && (
          <span className="absolute inset-0 overflow-hidden rounded-full">
            <span className="agent-gradient animate-spin-slow absolute inset-0 [animation-duration:1.6s]" />
          </span>
        )}
        <span className="absolute inset-[3px] rounded-full bg-white" />
        <span className="animate-breathe relative grid size-[68px] place-items-center rounded-full bg-ink shadow-[inset_0_2px_10px_rgba(255,255,255,0.15)]">
          <RelayMark size={32} />
        </span>
      </div>
      <div className="flex flex-col items-center">
        <div className="text-[13px] font-semibold">{PRODUCT}</div>
        <div className={cn("max-w-[180px] truncate text-[11.5px]", data.working ? "shimmer-text" : "text-muted")}>{data.status_line ?? "Ready when you are"}</div>
      </div>
    </Pop>
  );
}

/* ---------------- Site ---------------- */

export function SiteNode() {
  const { project } = useStore();
  return (
    <Pop className={cn(card, "w-[210px] overflow-hidden")}>
      <div className="flex items-center gap-1.5 border-b border-line bg-surface px-3 py-2">
        <span className="size-2 rounded-full bg-line-2" />
        <span className="size-2 rounded-full bg-line-2" />
        <span className="size-2 rounded-full bg-line-2" />
        <span className="ml-2 flex items-center gap-1 truncate font-mono text-[10.5px] text-muted"><Globe className="size-3" />{project.url}</span>
      </div>
      <div className="flex items-center gap-2.5 p-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg text-[15px] font-bold text-white" style={{ background: project.color }}>{project.name[0]}</span>
        <div className="min-w-0">
          <div className="text-[13px] font-semibold">{project.name}</div>
          <div className="line-clamp-2 text-[11px] leading-tight text-muted">{project.tagline}</div>
        </div>
      </div>
    </Pop>
  );
}

/* ---------------- Action (2 variants) ---------------- */

type AProps = { node: NodeData };

function StatusDot({ status }: { status?: string }) {
  if (status === "done") return <span className="grid size-4 place-items-center rounded-full bg-mint text-white"><Check className="size-2.5" strokeWidth={3} /></span>;
  if (status === "waiting") return <span className="grid size-4 place-items-center rounded-full bg-amber/15 text-amber"><Hourglass className="size-2.5" /></span>;
  if (status === "error") return <span className="grid size-4 place-items-center rounded-full bg-danger text-white" title="Failed"><X className="size-2.5" strokeWidth={3} /></span>;
  return <span className="relative grid size-4 place-items-center"><span className="absolute size-2 animate-ping rounded-full bg-accent/40" /><span className="size-1.5 rounded-full bg-accent" /></span>;
}

function ActionHead({ node, compact }: AProps & { compact?: boolean }) {
  const m = ACTION_META[node.action ?? "answer"];
  const I = m.icon;
  const live = node.status !== "done";
  return (
    <div className={cn("flex items-center gap-2.5", compact ? "" : "px-3 pt-3 pb-2.5")}>
      <span className="grid size-8 shrink-0 place-items-center rounded-[10px] text-white" style={{ background: m.tint }}>
        <I className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] leading-tight font-semibold">{node.title}</div>
        <div className={cn("truncate text-[11px] leading-tight", live && node.status === "running" ? "shimmer-text" : node.status === "error" ? "text-danger" : "text-muted")} title={node.detail}>{node.detail}</div>
      </div>
      <StatusDot status={node.status} />
    </div>
  );
}

function Progress({ p }: { p?: number }) {
  if (p === undefined) return null;
  return (
    <div className="mx-3 mb-3 h-1 overflow-hidden rounded-full bg-surface-2">
      <motion.div className="h-full rounded-full bg-ink" animate={{ width: `${Math.round(p * 100)}%` }} transition={{ ease: "linear", duration: 0.2 }} />
    </div>
  );
}

function Preview({ node }: AProps) {
  const { openStudio, project } = useStore();
  if (node.status !== "done" && node.action !== "create") return null;
  switch (node.action) {
    case "scout":
      return <ScoutPreview posts={node.data?.posts ?? NICHE} />;
    case "plan": {
      // The calendar is the live version of the plan (the user may have moved posts since).
      const plan = project.calendar?.length ? project.calendar : node.data?.plan ?? PLAN;
      const color: Record<string, string> = { tiktok: "#0B0B0C", instagram: "#FF0069", facebook: "#0866FF" };
      return (
        <button onClick={() => openStudio("calendar")} title="Edit in the calendar" className="nodrag grid w-full grid-cols-7 gap-1 rounded-lg px-3 pb-3 text-left">
          {PLAN_DAYS.map((d) => (
            <div key={d} className="flex flex-col items-center gap-1">
              <div className="text-[9px] text-faint">{d[0]}</div>
              <div className="flex h-11 w-full flex-col gap-0.5 overflow-hidden rounded-md bg-surface p-0.5">
                {plan.filter((p) => p.day === d).map((p, i) => <span key={i} className="h-2.5 shrink-0 rounded-[3px]" style={{ background: color[p.platform] }} />)}
              </div>
            </div>
          ))}
        </button>
      );
    }
    case "create":
      if (node.status === "running") return null;
      if (node.data?.slides?.length) return <MediaThumb urls={node.data.slides} className="px-3 pb-3" />;
      return node.data?.video ? <RenderThumb jobId={node.data.video.jobId} /> : <VideoThumb />;
    case "read":
      return node.status === "done" && node.data?.slides?.length ? <MediaThumb urls={node.data.slides} className="px-3 pb-3" /> : null;
    case "critique": {
      const r = 15, c = 2 * Math.PI * r;
      const real = node.data?.review;
      return (
        <div className="flex items-center gap-2 px-3 pb-3">
          <svg width="38" height="38" viewBox="0 0 38 38" className="-rotate-90">
            <circle cx="19" cy="19" r={r} fill="none" stroke="#F4F4F2" strokeWidth="4" />
            <circle cx="19" cy="19" r={r} fill="none" stroke="#FFB547" strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - (real?.score ?? CRITIQUE.score) / 100)} />
          </svg>
          <div className="flex flex-wrap gap-1">
            {real
              ? real.rubric.slice(0, 3).map((x) => <span key={x.label} className="rounded-full bg-surface px-1.5 py-0.5 text-[10px] text-ink-2">{x.label.split(" ")[0]} {Math.round(x.score)}</span>)
              : CRITIQUE.rubric.slice(0, 3).map((x) => <span key={x.label} className="rounded-full bg-surface px-1.5 py-0.5 text-[10px] text-ink-2">{x.label.split(" ")[0]} {x.grade}</span>)}
          </div>
        </div>
      );
    }
    case "captions":
      return (
        <button onClick={() => openStudio("copy")} title="Open in Hooks" className="nodrag block w-full space-y-1 px-3 pb-3 text-left">
          {(node.data?.hooks ?? ["I worked 8 hours. Real focus: 47 minutes.", "POV: your timer saw you open Instagram."]).slice(0, 2).map((h) => <div key={h} className="truncate rounded-lg bg-surface px-2 py-1 text-[11px] text-ink-2">“{h}”</div>)}
        </button>
      );
    case "brief": {
      const [promise, moves] = node.data?.hooks ?? [];
      if (!promise) return null;
      return (
        <div className="space-y-1 px-3 pb-3">
          <div className="line-clamp-2 rounded-lg bg-surface px-2 py-1 text-[11px] leading-snug text-ink-2">{promise}</div>
          {moves && <div className="truncate px-0.5 text-[10.5px] text-muted">{moves}</div>}
        </div>
      );
    }
    case "memory": {
      const lines = node.data?.memories;
      if (!lines?.length) return null;
      return (
        <button onClick={() => openStudio("memory")} title="Open Memory" className="nodrag block w-full space-y-1 px-3 pb-3 text-left">
          {lines.slice(0, 3).map((t) => <div key={t} className="truncate rounded-lg bg-surface px-2 py-1 text-[11px] text-ink-2">{t}</div>)}
        </button>
      );
    }
    case "later": {
      // What's set up for later: watched accounts and topics, waiting follow-ups, a suggestion.
      const lines = node.data?.memories;
      if (!lines?.length) return null;
      return (
        <div className="space-y-1 px-3 pb-3">
          {lines.slice(0, 3).map((t) => <div key={t} className="truncate rounded-lg bg-surface px-2 py-1 text-[11px] text-ink-2">{t}</div>)}
        </div>
      );
    }
    case "report": {
      const rows = node.data?.insights;
      if (!rows?.length) return null;
      const n = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(1)}k` : String(Math.round(x)));
      return (
        <div className="space-y-1 px-3 pb-3">
          {rows.map((r) => (
            <div key={`${r.platform}-${r.handle}`} className="flex items-center gap-1.5 rounded-lg bg-surface px-2 py-1.5 text-[11px]">
              <PlatformIcon platform={r.platform} size={9} mode="tile" />
              <span className="min-w-0 flex-1 truncate font-medium">{r.handle}</span>
              <span className="text-muted tabular-nums">{r.views !== undefined ? `${n(r.views)} views` : `${n(r.interactions)} int.`}</span>
              {r.trend !== undefined && <span className={cn("font-medium tabular-nums", r.trend >= 0 ? "text-mint" : "text-danger")}>{r.trend >= 0 ? "+" : ""}{Math.round(r.trend * 100)}%</span>}
            </div>
          ))}
        </div>
      );
    }
    default:
      return null;
  }
}

/** A remote cover image (TikTok CDN). No referrer, so hotlink checks pass; hides itself if it fails. */
function Cover({ src }: { src: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" className="absolute inset-0 size-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />
  );
}

/**
 * The research node's posts: three up front; "See all" opens every post in a scrollable grid inside
 * the node (nowheel/nodrag so scrolling the grid doesn't pan or zoom the canvas).
 */
function ScoutPreview({ posts }: { posts: NichePost[] }) {
  const lb = useLightbox();
  const { openStudio } = useStore();
  const [all, setAll] = useState(false);
  const shown = all ? posts : posts.slice(0, 3);
  return (
    <div className="px-3 pb-3">
      <div className={cn("grid grid-cols-3 gap-1.5", all && "nowheel nodrag thin-scroll max-h-[300px] overflow-y-auto pr-0.5")}>
        {shown.map((n, i) => (
          <button key={n.id} onClick={() => lb.open({ kind: "niche", posts, index: i })} className="nodrag group relative aspect-[9/14] overflow-hidden rounded-lg" style={{ background: n.bg[0] }} aria-label={`Play: ${n.hook}`}>
            {n.cover && <Cover src={n.cover} />}
            <div className={cn("absolute inset-x-1 bottom-1 line-clamp-3 text-left text-[7.5px] leading-[1.15] font-semibold", n.cover ? "text-white drop-shadow" : "text-black/70")}>{n.hook}</div>
            <div className="absolute top-1 left-1 rounded bg-black/40 px-1 text-[7px] font-medium text-white">{n.views}</div>
            <span className="absolute inset-0 grid place-items-center bg-black/0 opacity-0 transition-all group-hover:bg-black/20 group-hover:opacity-100"><Play className="size-4 fill-white text-white" /></span>
          </button>
        ))}
      </div>
      {posts.length > 3 && (
        <div className="mt-2 flex items-center justify-between text-[10.5px]">
          <button onClick={() => setAll((v) => !v)} className="nodrag rounded-full px-2 py-0.5 font-medium text-ink ring-1 ring-line hover:bg-surface">
            {all ? "Show fewer" : `See all ${posts.length}`}
          </button>
          <button onClick={() => openStudio("research")} className="nodrag text-muted hover:text-ink">Open in Research →</button>
        </div>
      )}
    </div>
  );
}

/** A real render on the canvas: plays muted, loops. */
function RenderThumb({ jobId }: { jobId: string }) {
  const r = useRender(jobId);
  return (
    <div className="px-2 pb-2">
      <div className="relative aspect-[9/14] w-full overflow-hidden rounded-xl bg-ink">
        <ReelMedia r={r} note={false} />
      </div>
    </div>
  );
}

function VideoThumb() {
  const pb = usePlayback();
  const lb = useLightbox();
  return (
    <div className="px-2 pb-2">
      <button onClick={() => lb.open({ kind: "generated" })} className="nodrag group relative block w-full overflow-hidden rounded-xl">
        <FakeFrame scene={pb.scene} si={pb.si} small className="aspect-[9/14]" />
        <div className="absolute inset-x-2 bottom-2 h-0.5 overflow-hidden rounded-full bg-white/30"><div className="h-full bg-white" style={{ width: `${(pb.t / pb.duration) * 100}%` }} /></div>
        <span className="absolute top-2 left-2 flex items-center gap-1 rounded-full bg-black/40 px-1.5 py-0.5 text-[9px] text-white backdrop-blur"><Play className="size-2 fill-current" /> 0:20</span>
        <span className="absolute inset-0 grid place-items-center opacity-0 transition-opacity group-hover:opacity-100"><span className="grid size-10 place-items-center rounded-full bg-white/90 shadow-float"><Play className="size-4 translate-x-px fill-ink" /></span></span>
      </button>
    </div>
  );
}

function ActionCard({ node }: AProps) {
  const wide = node.action === "create" && node.status !== "running";
  return (
    <div className="relative">
      <WorkingRing on={node.status === "running"} />
      <div className={cn(card, "overflow-hidden transition-[width] duration-500", wide ? "w-[200px]" : "w-[260px]")}>
        <ActionHead node={node} />
        {node.status === "running" && <Progress p={node.progress} />}
        <Preview node={node} />
      </div>
    </div>
  );
}

export function ActionNode({ data }: NodeProps<RelayNodeT>) {
  return (
    <Pop>
      <ActionCard node={data} />
    </Pop>
  );
}

/* ---------------- Platform (3 variants) ---------------- */

type PProps = { platform: Platform; working?: boolean; detail?: string; handle: string };

function PlatformPill({ platform, working, detail, handle }: PProps) {
  const m = PLATFORM_META[platform];
  return (
    <div className="relative">
      <WorkingRing on={working} radius="rounded-full" />
      <div className="flex items-center gap-2.5 rounded-full bg-white py-1.5 pr-4 pl-1.5 shadow-float ring-1 ring-black/[0.06]">
        <PlatformIcon platform={platform} size={15} mode="tile" />
        <div>
          <div className="text-[12.5px] leading-tight font-semibold">{handle}</div>
          <div className={cn("text-[11px] leading-tight", working ? "shimmer-text" : "text-muted")}>{detail ?? `${m.followers} followers`}</div>
        </div>
        <span className={cn("ml-1 size-1.5 rounded-full", working ? "bg-amber" : "bg-mint shadow-[0_0_0_3px_rgb(25_194_155/0.15)]")} />
      </div>
    </div>
  );
}

export function PlatformNode({ data }: NodeProps<RelayNodeT>) {
  const { state } = useStore();
  return (
    <Pop>
      <PlatformPill platform={data.platform!} working={data.status === "running"} detail={data.detail} handle={handleFor(state.social, data.platform!)} />
    </Pop>
  );
}

export const nodeTypes = {
  agent: AgentNode,
  site: SiteNode,
  action: ActionNode,
  platform: PlatformNode,
};
