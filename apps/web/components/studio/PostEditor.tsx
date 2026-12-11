"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, ArrowUpRight, Bookmark, CalendarClock, Check, Heart, MessageCircle, MoreHorizontal, Music2, Send, Share2, Sparkles, ThumbsUp, Trash2, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { newId, useStore } from "@/lib/store";
import { DAYS, type PlanItem } from "@relay/shared/schemas";
import { PlatformIcon, PLATFORM_META, PLATFORMS, type Platform } from "@/components/icons/brands";
import { captionCheck, clock, groupOf, hourLabel, isCustom, LIMITS, setSharedCaption, sharedCaption, versionFor } from "@/lib/post-group";

/**
 * Edit one calendar post and its versions on other platforms. "All platforms" writes the shared
 * caption; a platform's tab gives that platform its own. The preview on the right looks like the
 * platform. Every change saves as you go (the Studio saves shortly after); the buttons only set status.
 */

type Tab = "all" | Platform;
type IgSettings = NonNullable<PlanItem["instagram"]>;
type TtSettings = NonNullable<PlanItem["tiktok"]>;

const IG_TYPES: { id: NonNullable<IgSettings["type"]>; label: string }[] = [
  { id: "feed", label: "Feed post" },
  { id: "carousel", label: "Carousel" },
  { id: "reel", label: "Reel" },
  { id: "story", label: "Story" },
];
const TT_PRIVACY: { id: NonNullable<TtSettings["privacy"]>; label: string }[] = [
  { id: "everyone", label: "Everyone" },
  { id: "friends", label: "Friends" },
  { id: "only_me", label: "Only me" },
];
const pad = (t: string) => (/^\d:/.test(t) ? `0${t}` : t);

/** `onClose(true)` when the user saved it with a status button, so a new post is kept even if blank. */
export function PostEditor({ postId, onClose }: { postId: string; onClose: (saved?: boolean) => void }) {
  const { project, editCalendar, send, chat, actOnPost, state } = useStore();
  const timezone = state.me?.workspace.timezone ?? "UTC";
  const calendar = useMemo(() => project.calendar ?? [], [project.calendar]);
  const post = calendar.find((p) => p.id === postId);
  const group = useMemo(() => (post ? groupOf(calendar, post) : []), [calendar, post]);
  const [tab, setTab] = useState<Tab>(() => (post && groupOf(calendar, post).length > 1 ? "all" : (post?.platform ?? "all")));
  const [preview, setPreview] = useState<Platform | null>(post?.platform ?? null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The post can go away under the editor (deleted, or a new plan replaced the week).
  useEffect(() => {
    if (!post) onClose();
  }, [post, onClose]);
  if (!post) return null;

  const multi = group.length > 1;
  const activeTab: Tab = tab !== "all" && !group.some((p) => p.platform === tab) ? (multi ? "all" : group[0].platform) : !multi && tab === "all" ? group[0].platform : tab;
  const current = activeTab === "all" ? null : group.find((p) => p.platform === activeTab)!;
  const shared = sharedCaption(group);
  const text = current ? (current.caption ?? "") : shared;
  const custom = current ? isCustom(group, current) : false;
  const previewOn: Platform = current?.platform ?? (preview && group.some((p) => p.platform === preview) ? preview : group[0].platform);
  const shown = group.find((p) => p.platform === previewOn)!;
  const limit = current ? LIMITS[current.platform].chars : Math.min(...group.map((p) => LIMITS[p.platform].chars));
  const problem = current ? captionCheck(current.platform, text) : group.map((p) => captionCheck(p.platform, p.caption ?? "")).find(Boolean) ?? null;

  const set = (ids: string[], fn: (p: PlanItem) => PlanItem) => editCalendar((cal) => cal.map((p) => (ids.includes(p.id) ? fn(p) : p)));
  const all = group.map((p) => p.id);
  const setText = (v: string) => {
    if (current) return set([current.id], (p) => ({ ...p, caption: v, ...(multi ? { ownCaption: true } : {}) }));
    const changes = setSharedCaption(group, v);
    editCalendar((cal) => cal.map((p) => (changes.has(p.id) ? { ...p, caption: changes.get(p.id) } : p)));
  };
  const togglePlatform = (platform: Platform) => {
    const version = group.find((p) => p.platform === platform);
    if (version) {
      if (!multi) return;
      editCalendar((cal) => cal.filter((p) => p.id !== version.id));
      return;
    }
    const gid = post.group ?? newId("group");
    const added = versionFor(post, group, platform, newId("post"), gid);
    editCalendar((cal) => [...cal.map((p) => (all.includes(p.id) ? { ...p, group: gid } : p)), added]);
    setTab(platform);
  };
  const ask = (text: string) => {
    send(text);
    onClose();
  };
  const finish = (status: PlanItem["status"]) => {
    set(all, (p) => ({ ...p, status }));
    onClose(true);
  };
  // Title is the idea, so it's shared; day and time can differ per platform (each has its best hour).
  const slot = current ?? post;
  const slotIds = current ? [current.id] : all;
  // A version with a post waiting or going out is exactly what was approved, so it can't be edited here.
  const isLocked = (p: PlanItem) => p.post?.status === "scheduled" || p.post?.status === "posting";
  const lockedHere = current ? isLocked(current) : group.every(isLocked);
  const withPosts = (current ? [current] : group).filter((p) => p.post && p.post.status !== "cancelled");
  const schedulable = (current ? [current] : group).filter((p) => !p.post || !isLocked(p));
  const { h, m } = clock(shown.time);

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Edit post" className="flex max-h-full w-full max-w-[1080px] flex-col overflow-hidden rounded-[24px] bg-white shadow-float">
        <div className="flex items-center gap-3 border-b border-line px-5 py-3">
          <span className="text-[15px] font-semibold">Edit post</span>
          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", post.status === "draft" ? "bg-amber/15 text-amber-ink" : post.status === "ready" ? "bg-mint/12 text-mint" : "bg-accent-soft text-accent")}>
            {post.status === "draft" ? "Draft" : post.status === "ready" ? "Ready" : post.status === "posted" ? "Posted" : "Scheduled"}
          </span>
          <button onClick={() => onClose()} aria-label="Close" className="ml-auto grid size-8 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink">
            <X className="size-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="thin-scroll min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
            {withPosts.length > 0 && <PostBanners posts={withPosts} timezone={timezone} onAct={actOnPost} />}
            <fieldset disabled={lockedHere} className="min-w-0 space-y-4 disabled:opacity-60">
            <Field label="Post to" group>
              <div className="flex flex-wrap gap-2">
                {PLATFORMS.map((p) => {
                  const on = group.some((x) => x.platform === p);
                  return (
                    <button
                      key={p}
                      onClick={() => togglePlatform(p)}
                      aria-pressed={on}
                      disabled={on && !multi}
                      title={on && !multi ? "A post needs at least one platform" : on ? `Remove the ${PLATFORM_META[p].name} version` : `Add a ${PLATFORM_META[p].name} version`}
                      className={cn("flex h-9 items-center gap-2 rounded-full pr-3 pl-1.5 text-[12.5px] transition-colors", on ? "bg-white font-medium ring-[1.5px] ring-ink" : "text-muted ring-1 ring-line-2 hover:text-ink")}
                    >
                      <PlatformIcon platform={p} size={11} mode="tile" />
                      {PLATFORM_META[p].name}
                      {!project.connected.includes(p) && <span className="text-[10.5px] font-normal text-faint">not linked</span>}
                    </button>
                  );
                })}
              </div>
            </Field>

            <div className="grid grid-cols-[1fr_auto_auto] gap-2">
              <Field label="Working title">
                <input value={post.title} maxLength={140} onChange={(e) => set(all, (p) => ({ ...p, title: e.target.value }))} className={INPUT} />
              </Field>
              <Field label={current && multi ? `Day on ${PLATFORM_META[current.platform].name}` : "Day"}>
                <select value={slot.day} onChange={(e) => set(slotIds, (p) => ({ ...p, day: e.target.value as PlanItem["day"] }))} className={INPUT}>
                  {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </Field>
              <Field label="Time">
                <input type="time" value={pad(slot.time)} onChange={(e) => e.target.value && set(slotIds, (p) => ({ ...p, time: e.target.value.replace(/^0(\d)/, "$1") }))} className={INPUT} />
              </Field>
            </div>

            {multi && (
              <div className="flex gap-1 border-b border-line" role="tablist">
                {(["all", ...group.map((p) => p.platform)] as Tab[]).map((t) => (
                  <button
                    key={t}
                    role="tab"
                    aria-selected={activeTab === t}
                    onClick={() => setTab(t)}
                    className={cn("-mb-px flex h-9 items-center gap-1.5 border-b-2 px-3 text-[12.5px]", activeTab === t ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink")}
                  >
                    {t === "all" ? <span className="size-2 rounded-full ring-[1.5px] ring-muted" /> : <PlatformIcon platform={t} size={11} />}
                    {t === "all" ? "All platforms" : PLATFORM_META[t].name}
                    {t !== "all" && isCustom(group, group.find((p) => p.platform === t)!) && <span className="size-1.5 rounded-full bg-ink" title="Has its own caption" />}
                  </button>
                ))}
              </div>
            )}

            <Field
              label={current && multi ? `Caption for ${PLATFORM_META[current.platform].name}` : "Caption"}
              hint={!multi ? undefined : current ? (custom ? `Only ${PLATFORM_META[current.platform].name} gets this version` : "Same as the shared caption until you change it") : "Goes to every platform that hasn't got its own"}
              right={<span className={cn("text-[11.5px] tabular-nums", text.length > limit ? "text-danger" : "text-faint")}>{text.length.toLocaleString()} / {limit.toLocaleString()}</span>}
            >
              <textarea aria-label={current && multi ? `Caption for ${PLATFORM_META[current.platform].name}` : "Caption"} value={text} onChange={(e) => setText(e.target.value)} rows={6} placeholder="What goes with the post. Or ask Relay to write it." className={cn(INPUT, "h-auto resize-none py-2.5 leading-relaxed")} />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              {current && custom && (
                <button onClick={() => set([current.id], (p) => ({ ...p, caption: shared, ownCaption: false }))} className={GHOST}>Use the shared caption</button>
              )}
              <button
                disabled={chat.busy}
                onClick={() =>
                  ask(
                    current && multi
                      ? `Rewrite the ${PLATFORM_META[current.platform].name} caption for my ${post.day} post “${post.title}” so it fits ${PLATFORM_META[current.platform].name}.`
                      : text
                        ? `Improve the caption for my ${post.day} post “${post.title}”.`
                        : `Write the caption for my ${post.day} post “${post.title}”${multi ? " on every platform it goes to" : ` on ${PLATFORM_META[post.platform].name}`}.`,
                  )
                }
                className={cn(GHOST, "bg-ink text-white ring-0 disabled:opacity-40")}
              >
                <Sparkles className="size-3.5" />
                {current && multi ? `Ask Relay to fit it to ${PLATFORM_META[current.platform].name}` : text ? "Ask Relay to improve it" : "Ask Relay to write it"}
              </button>
              {problem ? <span className="text-[12px] text-danger">{problem}</span> : text && <span className="text-[12px] text-mint">Fits {current ? PLATFORM_META[current.platform].name : "every platform"}.</span>}
            </div>

            {(current ?? (!multi ? group[0] : null))?.platform === "instagram" && <InstagramSettings post={current ?? group[0]} set={set} />}
            {(current ?? (!multi ? group[0] : null))?.platform === "tiktok" && <TikTokSettings post={current ?? group[0]} set={set} />}
            {multi && !current && <p className="text-[12px] text-muted">Each platform&rsquo;s own settings are on its tab.</p>}
            </fieldset>
          </div>

          <div className="flex w-full shrink-0 flex-col bg-surface md:w-[400px] md:border-l md:border-line">
            <div className="flex items-center gap-2 px-5 pt-4 pb-2">
              <span className="text-[13px] font-semibold">Preview</span>
              <span className="text-[11.5px] text-muted">{PLATFORM_META[previewOn].name}</span>
              {multi && !current && (
                <div className="ml-auto flex gap-0.5 rounded-full bg-surface-2 p-0.5">
                  {group.map((p) => (
                    <button key={p.id} onClick={() => setPreview(p.platform)} aria-pressed={previewOn === p.platform} aria-label={`Preview on ${PLATFORM_META[p.platform].name}`} className={cn("grid size-7 place-items-center rounded-full", previewOn === p.platform && "bg-white shadow-soft")}>
                      <PlatformIcon platform={p.platform} size={12} />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="thin-scroll flex min-h-0 flex-1 items-start justify-center overflow-y-auto px-5 pb-5">
              <Preview post={shown} color={project.color} name={project.name} when={`${shown.day} · ${hourLabel(h, m)}`} />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
          <button
            hidden={lockedHere}
            onClick={() => {
              const ids = current && multi ? [current.id] : all;
              editCalendar((cal) => cal.filter((p) => !ids.includes(p.id)));
              if (!(current && multi)) onClose();
            }}
            className="flex h-9 items-center gap-1.5 rounded-full px-3 text-[12.5px] text-danger hover:bg-danger-soft"
          >
            <Trash2 className="size-3.5" />
            {current && multi ? `Delete the ${PLATFORM_META[current.platform].name} version` : "Delete post"}
          </button>
          <span className="ml-auto hidden text-[11.5px] text-faint sm:inline">{lockedHere ? "Scheduled posts go out exactly as approved. Cancel to change them." : "Changes save as you type. Nothing posts without your approval."}</span>
          {!lockedHere && (
            <>
              <button onClick={() => finish("draft")} className="h-9 rounded-full bg-surface-2 px-4 text-[12.5px] font-medium hover:bg-line">Save as draft</button>
              <button
                onClick={() => ask(scheduleRequest(schedulable))}
                disabled={!!problem || chat.busy || !schedulable.length}
                title={chat.busy ? "Relay is busy in this chat" : "Relay asks you to approve the post and its time"}
                className="h-9 rounded-full px-4 text-[12.5px] font-medium ring-1 ring-line-2 hover:bg-surface disabled:opacity-40"
              >
                Schedule…
              </button>
              <button onClick={() => finish("ready")} disabled={!!problem} className="h-9 rounded-full bg-ink px-4 text-[12.5px] font-medium text-white disabled:opacity-40">Mark ready</button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const INPUT = "h-9 w-full rounded-xl bg-white px-3 text-[13px] ring-1 ring-line-2 outline-none focus:ring-ink";
const GHOST = "flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium ring-1 ring-line-2 hover:bg-surface";

/** A labelled control. `group` for a row of buttons, which a <label> would click by mistake. */
function Field({ label, hint, right, group, children }: { label: string; hint?: string; right?: React.ReactNode; group?: boolean; children: React.ReactNode }) {
  const Tag = group ? "div" : "label";
  return (
    <Tag className="block space-y-1.5" {...(group ? { role: "group", "aria-label": label } : {})}>
      <span className="flex items-center gap-2 text-[12px]">
        <span className="font-medium text-ink-2">{label}</span>
        {hint && <span className="text-muted">{hint}</span>}
        {right && <span className="ml-auto">{right}</span>}
      </span>
      {children}
    </Tag>
  );
}

function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cn("h-8 rounded-full px-3 text-[12px] transition-colors", on ? "bg-ink text-white" : "bg-white ring-1 ring-line-2 hover:bg-surface")}>
      {children}
    </button>
  );
}

type SetFn = (ids: string[], fn: (p: PlanItem) => PlanItem) => void;

function InstagramSettings({ post, set }: { post: PlanItem; set: SetFn }) {
  const ig = post.instagram ?? {};
  const put = (patch: Partial<IgSettings>) => set([post.id], (p) => ({ ...p, instagram: { ...p.instagram, ...patch } }));
  return (
    <section className="space-y-3 rounded-2xl bg-surface p-4 ring-1 ring-line">
      <div className="flex items-center gap-2 text-[13px] font-semibold"><PlatformIcon platform="instagram" size={13} />Instagram settings</div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Post type">
        {IG_TYPES.map((t) => <Pill key={t.id} on={(ig.type ?? "feed") === t.id} onClick={() => put({ type: t.id })}>{t.label}</Pill>)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="First comment"><input value={ig.firstComment ?? ""} maxLength={2200} onChange={(e) => put({ firstComment: e.target.value })} placeholder="Hashtags here keep the caption clean" className={INPUT} /></Field>
        <Field label="Location"><input value={ig.location ?? ""} maxLength={100} onChange={(e) => put({ location: e.target.value })} className={INPUT} /></Field>
      </div>
      <Field label="Alt text" hint="For people using screen readers"><input value={ig.alt ?? ""} maxLength={1000} onChange={(e) => put({ alt: e.target.value })} className={INPUT} /></Field>
    </section>
  );
}

function TikTokSettings({ post, set }: { post: PlanItem; set: SetFn }) {
  const tt = post.tiktok ?? {};
  const put = (patch: Partial<TtSettings>) => set([post.id], (p) => ({ ...p, tiktok: { ...p.tiktok, ...patch } }));
  const allow: { k: "comments" | "duet" | "stitch"; label: string; dflt: boolean }[] = [
    { k: "comments", label: "Comments", dflt: true },
    { k: "duet", label: "Duet", dflt: true },
    { k: "stitch", label: "Stitch", dflt: true },
  ];
  return (
    <section className="space-y-3 rounded-2xl bg-surface p-4 ring-1 ring-line">
      <div className="flex items-center gap-2 text-[13px] font-semibold"><PlatformIcon platform="tiktok" size={13} />TikTok settings</div>
      <div className="space-y-1.5">
        <span className="text-[12px] font-medium text-ink-2">Who can watch</span>
        <div className="flex flex-wrap gap-1.5">{TT_PRIVACY.map((t) => <Pill key={t.id} on={(tt.privacy ?? "everyone") === t.id} onClick={() => put({ privacy: t.id })}>{t.label}</Pill>)}</div>
      </div>
      <div className="space-y-1.5">
        <span className="text-[12px] font-medium text-ink-2">Let people</span>
        <div className="flex flex-wrap gap-1.5">
          {allow.map(({ k, label, dflt }) => {
            const on = tt[k] ?? dflt;
            return <Pill key={k} on={on} onClick={() => put({ [k]: !on })}>{on ? `✓ ${label}` : label}</Pill>;
          })}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Previews: close to how each app shows a post, with a stand-in for   */
/* the media until Relay makes it.                                     */
/* ------------------------------------------------------------------ */

function Media({ post, color, className }: { post: PlanItem; color: string; className?: string }) {
  return (
    <div className={cn("flex flex-col justify-end p-4 text-white", className)} style={{ background: `linear-gradient(160deg, ${color}, #141416)` }}>
      <span className="font-serif text-[26px] leading-tight">{post.title}</span>
      <span className="mt-1 text-[10.5px] opacity-70">{post.format} · media comes when Relay makes the post</span>
    </div>
  );
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, "")}…` : s);

function Avatar({ name, color, size = 32, ring }: { name: string; color: string; size?: number; ring?: boolean }) {
  return (
    <span className="grid shrink-0 place-items-center rounded-full font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.42, background: color, boxShadow: ring ? "0 0 0 2px #fff, 0 0 0 3.5px #d6249f" : undefined }}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function Preview({ post, color, name, when }: { post: PlanItem; color: string; name: string; when: string }) {
  const caption = post.caption?.trim() || "Your caption shows here.";
  const handle = PLATFORM_META[post.platform].handle.replace(/^@/, "");
  if (post.platform === "tiktok") {
    const tt = post.tiktok ?? {};
    return (
      <div className="relative aspect-[9/16] w-[270px] overflow-hidden rounded-2xl bg-black text-white">
        <Media post={post} color={color} className="absolute inset-0 justify-center text-center" />
        <div className="absolute inset-x-0 top-3 flex justify-center gap-4 text-[13px] font-semibold"><span className="opacity-60">Following</span><span className="border-b-2 border-white pb-1">For You</span></div>
        <div className="absolute right-2 bottom-24 flex flex-col items-center gap-3.5 text-[10.5px] font-semibold">
          <Avatar name={name} color={color} size={38} />
          <span className="flex flex-col items-center"><Heart className="size-7 fill-white" />0</span>
          {(tt.comments ?? true) && <span className="flex flex-col items-center"><MessageCircle className="size-7 fill-white" />0</span>}
          <span className="flex flex-col items-center"><Bookmark className="size-6 fill-white" />0</span>
          <span className="flex flex-col items-center"><Share2 className="size-6" />Share</span>
        </div>
        <div className="absolute right-14 bottom-3 left-3 space-y-1 text-[12px] leading-snug [text-shadow:0_1px_2px_rgb(0_0_0/0.5)]">
          <div className="font-bold">{handle}</div>
          <div>{cut(caption, 110)}</div>
          <div className="flex items-center gap-1.5 text-[11px]"><Music2 className="size-3" />original sound · {handle}</div>
        </div>
        {tt.privacy && tt.privacy !== "everyone" && <span className="absolute top-10 left-3 rounded-full bg-black/60 px-2 py-0.5 text-[10.5px]">{tt.privacy === "friends" ? "Friends only" : "Only you"}</span>}
      </div>
    );
  }
  if (post.platform === "facebook") {
    return (
      <div className="w-[340px] overflow-hidden rounded-xl bg-white font-sans text-[#050505] shadow-soft ring-1 ring-black/10">
        <div className="flex items-center gap-2.5 px-3 pt-3">
          <Avatar name={name} color={color} size={36} />
          <div className="min-w-0 flex-1"><div className="text-[13.5px] font-semibold">{PLATFORM_META.facebook.handle}</div><div className="text-[11.5px] text-[#65676b]">{when} · 🌐</div></div>
          <MoreHorizontal className="size-5 text-[#65676b]" />
        </div>
        <p className="px-3 py-2.5 text-[13.5px] leading-snug whitespace-pre-line">{cut(caption, 280)}</p>
        <Media post={post} color={color} className="aspect-[1.91/1]" />
        <div className="grid grid-cols-3 border-t border-[#ced0d4] px-2 py-1 text-[12.5px] font-semibold text-[#65676b]">
          <span className="flex items-center justify-center gap-1.5 py-1.5"><ThumbsUp className="size-4" />Like</span>
          <span className="flex items-center justify-center gap-1.5 py-1.5"><MessageCircle className="size-4" />Comment</span>
          <span className="flex items-center justify-center gap-1.5 py-1.5"><Share2 className="size-4" />Share</span>
        </div>
      </div>
    );
  }
  const ig = post.instagram ?? {};
  const type = ig.type ?? "feed";
  if (type === "story" || type === "reel") {
    return (
      <div className="relative aspect-[9/16] w-[270px] overflow-hidden rounded-2xl bg-black text-white">
        <Media post={post} color={color} className="absolute inset-0 justify-center text-center" />
        {type === "story" ? (
          <>
            <div className="absolute inset-x-2 top-2 h-0.5 rounded bg-white/40"><div className="h-full w-1/3 rounded bg-white" /></div>
            <div className="absolute top-5 left-3 flex items-center gap-2 text-[12px] font-semibold"><Avatar name={name} color={color} size={26} />{handle}<span className="font-normal opacity-70">now</span></div>
            <div className="absolute inset-x-3 bottom-3 flex items-center gap-2"><span className="h-9 flex-1 rounded-full px-3 py-2 text-[12px] ring-1 ring-white/60">Send message</span><Heart className="size-6" /><Send className="size-6" /></div>
          </>
        ) : (
          <>
            <div className="absolute top-3 left-3 text-[15px] font-semibold">Reels</div>
            <div className="absolute right-2 bottom-20 flex flex-col items-center gap-4 text-[10.5px]"><Heart className="size-6" /><MessageCircle className="size-6" /><Send className="size-6" /><MoreHorizontal className="size-5" /></div>
            <div className="absolute right-12 bottom-3 left-3 space-y-1.5 text-[12px] leading-snug">
              <div className="flex items-center gap-2 font-semibold"><Avatar name={name} color={color} size={26} />{handle}<span className="rounded-md px-1.5 py-0.5 text-[10.5px] ring-1 ring-white/70">Follow</span></div>
              <div>{cut(caption, 90)}</div>
            </div>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="w-[340px] overflow-hidden rounded-xl bg-white text-[#262626] shadow-soft ring-1 ring-[#dbdbdb]">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <Avatar name={name} color={color} size={30} ring />
        <div className="min-w-0 flex-1 leading-tight"><div className="text-[13px] font-semibold">{handle}</div>{ig.location && <div className="truncate text-[11px]">{ig.location}</div>}</div>
        <MoreHorizontal className="size-5" />
      </div>
      <div className="relative">
        <Media post={post} color={color} className={type === "carousel" ? "aspect-[4/5]" : "aspect-square"} />
        {type === "carousel" && <span className="absolute top-2.5 right-2.5 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">1/5</span>}
      </div>
      <div className="flex items-center gap-3.5 px-3 pt-2.5 pb-1.5">
        <Heart className="size-6" /><MessageCircle className="size-6" /><Send className="size-6" />
        {type === "carousel" && <span className="flex flex-1 justify-center gap-1">{[0, 1, 2, 3, 4].map((i) => <span key={i} className={cn("size-1.5 rounded-full", i ? "bg-[#c7c7c7]" : "bg-[#0095f6]")} />)}</span>}
        <Bookmark className="ml-auto size-6" />
      </div>
      <div className="space-y-1 px-3 pb-3 text-[13px] leading-snug">
        <div className="font-semibold">Be the first to like this</div>
        <div><span className="font-semibold">{handle}</span> {cut(caption, 125)}{caption.length > 125 && <span className="text-[#8e8e8e]"> more</span>}</div>
        {ig.firstComment && <div><span className="font-semibold">{handle}</span> {cut(ig.firstComment, 80)}</div>}
        <div className="text-[10.5px] tracking-wide text-[#8e8e8e] uppercase">{when}</div>
      </div>
    </div>
  );
}

/** Asks Relay, in the chat, to schedule these calendar versions at their times; the approval card follows. */
function scheduleRequest(posts: PlanItem[]) {
  const list = posts.map((p) => `${PLATFORM_META[p.platform].name} on ${p.day} at ${p.time} (calendar id ${p.id})`).join(", ");
  return `Schedule "${posts[0]?.title ?? "this post"}" with its calendar caption: ${list}. Use this week's date for that day, or next week's if it has passed.`;
}

const when = (iso: string, tz: string) => {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString();
  }
};

/** What the server did with each approved version: waiting (cancel, post now), posted, or not. */
function PostBanners({ posts, timezone, onAct }: { posts: PlanItem[]; timezone: string; onAct: (postId: string, action: "cancel" | "send-now") => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (id: string, action: "cancel" | "send-now") => {
    setBusy(id);
    await onAct(id, action);
    setBusy(null);
  };
  return (
    <div className="space-y-2">
      {posts.map((p) => {
        const s = p.post!;
        const name = PLATFORM_META[p.platform].name;
        const waiting = s.status === "scheduled";
        const live = s.status === "published" || s.status === "draft" || s.status === "processing";
        return (
          <div key={p.id} role="status" className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl px-3.5 py-2.5 text-[12.5px]", live ? "bg-mint/10" : waiting || s.status === "posting" ? "bg-accent-soft" : "bg-danger-soft")}>
            <span className="flex min-w-0 flex-1 items-center gap-2">
              {live ? <Check className="size-4 shrink-0 text-mint" /> : waiting || s.status === "posting" ? <CalendarClock className="size-4 shrink-0 text-accent" /> : <AlertCircle className="size-4 shrink-0 text-danger" />}
              <span className="min-w-0">
                {waiting && <>Scheduled on {name} for <b className="font-semibold">{when(s.at, timezone)}</b>. It posts exactly what you approved.</>}
                {s.status === "posting" && <>Posting to {name} now…</>}
                {live && <>{s.status === "draft" ? `Saved privately on ${name}` : s.status === "processing" ? `Sent to ${name}, still processing` : `Posted on ${name}`} · {when(s.at, timezone)}</>}
                {s.status === "failed" && <>Didn&rsquo;t go out on {name}. {s.error}</>}
                {s.status === "unsure" && <>It may or may not have gone out on {name}. Check the account before scheduling it again.</>}
              </span>
            </span>
            {waiting && (
              <span className="flex shrink-0 gap-2">
                <button onClick={() => act(s.id, "cancel")} disabled={busy === s.id} className="h-8 rounded-full bg-white px-3 ring-1 ring-line-2 hover:bg-surface disabled:opacity-50">Cancel</button>
                <button onClick={() => act(s.id, "send-now")} disabled={busy === s.id} className="h-8 rounded-full bg-ink px-3 font-medium text-white disabled:opacity-50">Post now</button>
              </span>
            )}
            {live && s.url && (
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="flex shrink-0 items-center gap-1 font-medium hover:underline">Open<ArrowUpRight className="size-3" /></a>
            )}
          </div>
        );
      })}
    </div>
  );
}
