"use client";

import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";
import { cn } from "@/lib/cn";
import { label, relative, type AccountStats, type InsightsOutput, type InsightPlatform, type NicheBenchmark, type RankedPost } from "@relay/shared/insights";
import { PlatformIcon } from "@/components/icons/brands";

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
const pct = (n: number) => `${n >= 0 ? "+" : ""}${Math.round(n * 100)}%`;

/** Each platform's niche benchmark; chats saved before get_performance have one, for TikTok. */
const benchmarksOf = (i: InsightsOutput): [InsightPlatform, NicheBenchmark][] =>
  i.benchmarks ? (Object.entries(i.benchmarks) as [InsightPlatform, NicheBenchmark][]) : i.benchmark ? [["tiktok", i.benchmark]] : [];

/** How posts are really doing: per-account numbers against their own normal and the niche, and what to do next. */
export function InsightsCard({ insights }: { insights: InsightsOutput }) {
  const vs = new Map(insights.benchmark?.versus.map((v) => [v.handle, v]));
  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <p className="px-3 pt-3 text-[13.5px] leading-snug font-medium">{insights.headline}</p>

      <div className="mt-3 space-y-2 px-3">
        {insights.accounts.map((a) => (
          <Account key={`${a.platform}-${a.handle}`} a={a} versus={a.niche ?? vs.get(a.handle)} />
        ))}
      </div>

      {benchmarksOf(insights).map(([p, b]) => (
        <div key={p} className="mx-3 mt-2 text-[11.5px] text-muted">
          {label(p)} niche median from your research ({b.posts} top posts): {compact(b.medianViews)} views, {b.engagementRate} interactions per 100 views.
        </div>
      ))}

      <div className="mt-3 grid gap-3 border-t border-line p-3 sm:grid-cols-2">
        <List title="What the numbers say" items={insights.takeaways} />
        <List title="Next" items={insights.next} />
      </div>

      {insights.skipped.length > 0 && (
        <div className="flex gap-1.5 border-t border-line px-3 py-2 text-[11.5px] text-muted">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          <span>{insights.skipped.map((s) => `${s.what}: ${s.why}`).join(" · ")}</span>
        </div>
      )}
    </div>
  );
}

function Account({ a, versus }: { a: AccountStats; versus?: { views?: number; engagement?: number } }) {
  const stats: [string, string, string?][] = [
    ...(a.followers !== undefined ? [["Followers", compact(a.followers)] as [string, string]] : []),
    ...(a.medianViews !== undefined ? [["Views / post", compact(a.medianViews), versus?.views !== undefined ? `${relative(versus.views)} niche` : undefined] as [string, string, string?]] : []),
    [a.engagementRate !== undefined ? "Engagement" : "Interactions / post", a.engagementRate !== undefined ? `${a.engagementRate}%` : compact(a.medianInteractions), versus?.engagement !== undefined ? `${relative(versus.engagement)} niche` : undefined],
    ["Posts / week", String(a.perWeek)],
  ];
  return (
    <div className="rounded-xl bg-surface p-2.5">
      <div className="flex items-center gap-2 text-[12.5px]">
        <PlatformIcon platform={a.platform} size={11} mode="tile" />
        <span className="shrink-0 font-medium">{a.handle}</span>
        <span className="min-w-0 truncate text-muted">{a.source === "linked" ? "linked" : "public profile"} · {a.posts} posts read</span>
        {a.trend !== undefined && (
          <span className={cn("ml-auto flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap", a.trend >= 0 ? "bg-mint/12 text-mint" : "bg-danger-soft text-danger-ink")} title="Interactions per post, last 7 days vs before">
            {a.trend >= 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}
            {pct(a.trend)} this week
          </span>
        )}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {stats.map(([k, v, sub]) => (
          <div key={k} className="rounded-lg bg-white px-2 py-1.5 ring-1 ring-line">
            <div className="text-[10.5px] text-muted">{k}</div>
            <div className="text-[14px] font-semibold tabular-nums">{v}</div>
            {sub && <div className="text-[10.5px] text-muted">{sub}</div>}
          </div>
        ))}
      </div>
      {a.latest?.vsNormal !== undefined && <Latest p={a.latest} />}
      {a.standouts && a.standouts.filter((p) => p.id !== a.latest?.id).length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          <span className="text-[10.5px] text-muted">Far from your normal:</span>
          {a.standouts
            .filter((p) => p.id !== a.latest?.id)
            .map((p) => (
              <a key={p.id} href={p.url} target="_blank" rel="noreferrer" title={p.caption} className={cn("max-w-[48%] truncate rounded-full px-1.5 py-0.5 text-[10.5px]", (p.vsNormal ?? 1) >= 1 ? "bg-mint/12 text-mint" : "bg-danger-soft text-danger-ink")}>
                {relative(p.vsNormal!)} · {p.caption || "(no caption)"}
              </a>
            ))}
        </div>
      )}
      {(a.best || a.worst) && (
        <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
          {a.best && <Post label="Best" p={a.best} />}
          {a.worst && <Post label="Weakest" p={a.worst} />}
        </div>
      )}
      {a.posts === 0 && <div className="mt-2 text-[11.5px] text-muted">No posts yet.</div>}
      {a.note && <div className="mt-2 text-[11px] text-muted">{a.note}</div>}
    </div>
  );
}

/** The newest post in words: how it did against this account's usual. */
function Latest({ p }: { p: RankedPost }) {
  const r = p.vsNormal!;
  const tone = r >= 1.2 ? "text-mint" : r <= 0.8 ? "text-danger-ink" : "text-ink";
  return (
    <div className="mt-2 flex items-baseline gap-1.5 rounded-lg bg-white px-2 py-1.5 text-[12px] ring-1 ring-line">
      <span className="shrink-0 text-[10.5px] text-muted">Latest</span>
      <span className="min-w-0 flex-1 truncate">{p.caption || "(no caption)"}</span>
      <span className={cn("shrink-0 font-semibold tabular-nums", tone)}>{relative(r)} your normal</span>
    </div>
  );
}

function Post({ label, p }: { label: string; p: RankedPost }) {
  const body = (
    <>
      <span className="text-[10.5px] text-muted">{label}</span>
      <span className="line-clamp-2 text-[12px] leading-snug">{p.caption || "(no caption)"}</span>
      <span className="text-[10.5px] text-muted tabular-nums">
        {p.views !== undefined ? `${compact(p.views)} views · ` : ""}
        {compact(p.interactions)} interactions
      </span>
    </>
  );
  return p.url ? (
    <a href={p.url} target="_blank" rel="noreferrer" className="group flex flex-col gap-0.5 rounded-lg bg-white px-2 py-1.5 ring-1 ring-line hover:ring-line-2">
      {body}
    </a>
  ) : (
    <div className="flex flex-col gap-0.5 rounded-lg bg-white px-2 py-1.5 ring-1 ring-line">{body}</div>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <div className="text-[11px] font-medium text-muted">{title}</div>
      <ul className="mt-1 space-y-1">
        {items.map((t) => (
          <li key={t} className="flex gap-1.5 text-[12.5px] leading-snug">
            <span className="mt-[7px] size-1 shrink-0 rounded-full bg-ink" />
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}
