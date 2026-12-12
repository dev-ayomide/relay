"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import {
  ChevronsUpDown,
  Check,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  Maximize2,
  Minimize2,
  X,
  Globe,
  Loader2,
  LogOut,
  Download,
  Upload,
  Rocket,
  SquarePen,
  Search, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { StoreProvider, useStore } from "@/lib/store";
import { hasHandoff } from "@/lib/client/handoff";
import { FlowCanvas } from "@/components/canvas/FlowCanvas";
import { Messages, Composer, FirstRun } from "@/components/chat/Chat";
import { RelayMark } from "@/components/icons/brands";
import { AccountStack } from "@/components/accounts/Accounts";
import { LightboxProvider } from "@/components/content/Lightbox";
import { StudioButtons, StudioPanel, STUDIO_WIDTH } from "@/components/studio/Studio";
import { ACTION_META } from "@/components/icons/actions";
import type { Chat, Project } from "@/lib/types";
import type { BrandProfile } from "@relay/shared/schemas";
import { AgentError, readSite } from "@/lib/client/agent-transport";
import { PRODUCT } from "@/lib/brand";

/* ------------------------------------------------------------------ */
/* Sidebar: projects → chats                                           */
/* ------------------------------------------------------------------ */

function ProjectAvatar({
  p,
  size = 22,
}: {
  p: Pick<Project, "name" | "color">;
  size?: number;
}) {
  return (
    <span
      className="grid shrink-0 place-items-center rounded-[7px] font-bold text-white"
      style={{
        width: size,
        height: size,
        background: p.color,
        fontSize: size * 0.48,
      }}
    >
      {p.name[0]}
    </span>
  );
}

function ago(t: number) {
  if (!t) return "";
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** After sign-in: what Relay did while the user was away. Shown until closed. */
function AwayLine() {
  const { state, dismissAway } = useStore();
  const a = state.away;
  if (!a) return null;
  return (
    <div className="mx-3 mt-3 flex items-start gap-2 rounded-xl bg-accent/[0.07] px-3 py-2 text-[12px] text-ink-2" role="status">
      <span className="mt-1 size-1.5 shrink-0 rounded-full bg-accent" />
      <span className="min-w-0 flex-1">
        <span className="font-medium text-ink">While you were away,</span> Relay started {a.count === 1 ? "a chat" : `${a.count} chats`}: {a.titles.slice(0, 3).join(", ")}
        {a.titles.length > 3 ? "…" : "."}
      </span>
      <button onClick={dismissAway} className="text-faint hover:text-ink" aria-label="Close">
        ×
      </button>
    </div>
  );
}

function ChatRow({
  c,
  active,
  onOpen,
  onDelete,
}: {
  c: Chat;
  active: boolean;
  onOpen: () => void;
  onDelete: () => void;
}) {
  const acts = c.nodes.filter((n) => n.kind === "action");
  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -6 }}
      animate={{ opacity: 1, x: 0 }}
      className="group relative"
    >
      <button
        onClick={onOpen}
        className={cn(
          "flex w-full flex-col gap-1 rounded-xl px-2.5 py-2 text-left transition-colors",
          active
            ? "bg-white shadow-soft ring-1 ring-black/[0.06]"
            : "hover:bg-black/[0.035]",
        )}
      >
        <div className="flex items-center gap-1.5">
          {(c.busy || c.runId) && (
            <span className="relative grid size-2 shrink-0 place-items-center" title="Relay is working here">
              <span className="absolute size-2 animate-ping rounded-full bg-accent/40" />
              <span className="size-1.5 rounded-full bg-accent" />
            </span>
          )}
          <span
            className={cn(
              "truncate text-[13px]",
              active ? "font-medium text-ink" : "text-ink-2",
            )}
          >
            {c.title}
          </span>
          {c.unread && !active && <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-label="New" />}
          <span className="ml-auto shrink-0 text-[10.5px] text-faint group-hover:opacity-0">
            {ago(c.createdAt)}
          </span>
        </div>
        {c.startedBy === "agent" && c.unread && !active && (
          <span className="flex items-center gap-1 text-[11px] text-accent">
            New message from your agent
            {c.suggestion?.example && <span className="rounded bg-amber-100 px-1 text-[10px] text-amber-800">Example</span>}
          </span>
        )}
        {acts.length > 0 && (
          <div className="flex items-center gap-1">
            {acts.slice(0, 6).map((a) => {
              const m = ACTION_META[a.action ?? "answer"];
              const I = m.icon;
              return (
                <span
                  key={a.id}
                  className="grid size-4 place-items-center rounded-[5px] text-white"
                  style={{
                    background: m.tint,
                  }}
                >
                  <I className="size-2.5" />
                </span>
              );
            })}
            <span className="ml-0.5 text-[10.5px] text-faint">
              {acts.length} step{acts.length > 1 ? "s" : ""}
            </span>
          </div>
        )}
      </button>
      <button
        onClick={onDelete}
        className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-md text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:bg-black/5 hover:text-ink"
        aria-label="Delete chat"
      >
        <X className="size-3.5" />
      </button>
    </motion.div>
  );
}

function ProjectSwitcher({ onNew }: { onNew: () => void }) {
  const { state, project, openProject } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) =>
      !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 rounded-xl bg-white p-2 text-left shadow-soft ring-1 ring-black/[0.06] transition-colors hover:bg-surface"
      >
        <ProjectAvatar p={project} size={30} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] leading-tight font-semibold">
            {project.name}
          </div>
          <div className="truncate text-[11px] leading-tight text-muted">
            {project.url}
          </div>
        </div>
        <ChevronsUpDown className="size-3.5 text-faint" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
            className="absolute inset-x-0 top-[calc(100%+6px)] z-30 rounded-2xl bg-white p-1.5 shadow-float ring-1 ring-black/[0.07]"
          >
            <div className="px-2 pt-1 pb-1.5 text-[11px] text-faint">
              Projects
            </div>
            {state.projects.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  openProject(p.id);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-surface"
              >
                <ProjectAvatar p={p} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-medium">
                    {p.name}
                  </div>
                  <div className="truncate text-[10.5px] text-muted">
                    {p.chats.length} chat{p.chats.length > 1 ? "s" : ""} ·{" "}
                    {p.connected.length} account
                    {p.connected.length === 1 ? "" : "s"}
                  </div>
                </div>
                {p.id === project.id && <Check className="size-3.5 text-ink" />}
              </button>
            ))}
            <button
              onClick={() => {
                setOpen(false);
                onNew();
              }}
              className="mt-1 flex w-full items-center gap-2 rounded-lg border-t border-line px-2 pt-2 pb-1.5 text-left text-[12.5px] text-ink-2 hover:text-ink"
            >
              <span className="grid size-[22px] place-items-center rounded-[7px] border border-dashed border-line-2">
                <Plus className="size-3" />
              </span>
              New project
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Sidebar({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  const { state, project, newChat, openChat, deleteChat, signOut, exportWorkspace, importWorkspace, tryExample } = useStore();
  const importInput = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState("");
  const chats = project.chats.filter((c) =>
    c.title.toLowerCase().includes(q.toLowerCase()),
  );

  return (
    <>
      <motion.aside
        animate={{ width: collapsed ? 60 : 264 }}
        transition={{ type: "spring", bounce: 0, duration: 0.4 }}
        className="relative z-20 flex h-dvh shrink-0 flex-col overflow-hidden border-r border-line bg-surface"
      >
        <div className="flex h-14 items-center gap-2 px-3.5">
          <RelayMark size={28} />
          {!collapsed && (
            <span className="text-[14px] font-semibold tracking-tight">
              {PRODUCT}
            </span>
          )}
          {!collapsed && (
            <button
              onClick={onToggle}
              className="ml-auto grid size-7 place-items-center rounded-lg text-muted hover:bg-black/5 hover:text-ink"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="size-4" />
            </button>
          )}
        </div>

        {collapsed ? (
          <div className="flex flex-col items-center gap-2 pt-1">
            <button
              onClick={onToggle}
              className="grid size-9 place-items-center rounded-xl text-muted hover:bg-black/5 hover:text-ink"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="size-4" />
            </button>
            <button
              onClick={newChat}
              className="grid size-9 place-items-center rounded-xl bg-ink text-white"
              aria-label="New chat"
            >
              <SquarePen className="size-4" />
            </button>
            <button
              onClick={onToggle}
              className="mt-1"
              aria-label={project.name}
            >
              <ProjectAvatar p={project} size={30} />
            </button>
          </div>
        ) : (
          <>
            <div className="space-y-2 px-3">
              <ProjectSwitcher onNew={() => setCreating(true)} />
              <button
                onClick={newChat}
                className="flex h-9 w-full items-center gap-2 rounded-xl bg-ink px-3 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
              >
                <SquarePen className="size-4" />
                New chat
              </button>
            </div>
            <AwayLine />
            <div className="mt-4 flex items-center gap-2 px-4">
              <span className="text-[11.5px] font-medium text-muted">
                Chats
              </span>
              <div className="ml-auto flex h-6 items-center gap-1 rounded-md px-1.5 text-faint focus-within:bg-white focus-within:ring-1 focus-within:ring-line">
                <Search className="size-3" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search"
                  className="w-16 bg-transparent text-[11.5px] text-ink outline-none placeholder:text-faint focus:w-24"
                />
              </div>
            </div>
            <div className="thin-scroll mt-1.5 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
              <AnimatePresence initial={false}>
                {chats.map((c) => (
                  <ChatRow
                    key={c.id}
                    c={c}
                    active={c.id === project.activeChat}
                    onOpen={() => openChat(c.id)}
                    onDelete={() => deleteChat(c.id)}
                  />
                ))}
              </AnimatePresence>
            </div>
            <div className="space-y-0.5 border-t border-line p-2">
              <Link
                href="/onboarding"
                className="flex h-8 items-center gap-2 rounded-lg px-2 text-[12.5px] text-ink-2 hover:bg-black/[0.035]"
              >
                <Rocket className="size-3.5" />
                Add a product from its site
              </Link>
              <button
                onClick={() => void tryExample()}
                title="Sends a demo signal with made-up numbers, so you can watch Relay start a chat on its own."
                className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-[12.5px] text-ink-2 hover:bg-black/[0.035]"
              >
                <Sparkles className="size-3.5" />
                Try an example signal
                <span className="ml-auto rounded bg-amber-100 px-1 text-[10px] text-amber-800">Demo</span>
              </button>
              <button onClick={exportWorkspace} className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-[12.5px] text-ink-2 hover:bg-black/[0.035]">
                <Download className="size-3.5" />
                Export workspace
              </button>
              <input
                ref={importInput}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) importWorkspace(f);
                }}
              />
              <button onClick={() => importInput.current?.click()} className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-[12.5px] text-ink-2 hover:bg-black/[0.035]">
                <Upload className="size-3.5" />
                Import workspace
              </button>
              <button
                onClick={signOut}
                className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-[12.5px] text-ink-2 hover:bg-black/[0.035]"
              >
                <LogOut className="size-3.5" />
                <span className="min-w-0 flex-1 truncate text-left">Sign out</span>
                {state.me && <span className="truncate text-[11.5px] text-faint">{state.me.user.username}</span>}
              </button>
            </div>
          </>
        )}
      </motion.aside>
      <NewProjectModal open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

/* ---------------- New project: starts from the site ---------------- */

const SWATCH = [
  "#5B5BF6",
  "#F25CA2",
  "#19C29B",
  "#FF6B3D",
  "#0EA5E9",
  "#8A5A3B",
];

function NewProjectModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <AnimatePresence>
      {open && <NewProjectBody key="np" onClose={onClose} />}
    </AnimatePresence>
  );
}

function NewProjectBody({ onClose }: { onClose: () => void }) {
  const { newProject } = useStore();
  const [url, setUrl] = useState("");
  const [phase, setPhase] = useState<"idle" | "reading" | "failed">("idle");
  const [error, setError] = useState("");
  const reading = useRef<AbortController | null>(null);

  // Closing the modal cancels a read in flight.
  useEffect(() => () => reading.current?.abort(), []);

  const host = (raw: string) => raw.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");

  const create = (name: string, site: string, profile?: BrandProfile) => {
    newProject({ name, url: site, color: SWATCH[site.length % SWATCH.length], profile, tagline: profile?.tagline });
    onClose();
  };

  /** Read the real site into a brand profile, then create the project from it. */
  const go = async () => {
    const site = host(url);
    if (!site) return;
    reading.current?.abort();
    const ctrl = new AbortController();
    reading.current = ctrl;
    setPhase("reading");
    setError("");
    try {
      const { profile } = await readSite(url, ctrl.signal);
      create(profile.name, site, profile);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setError(e instanceof AgentError ? e.message : "Couldn't read that site.");
      setPhase("failed");
    }
  };

  /** Fallback when the site can't be read: the agent will read it on the first request. */
  const createAnyway = () => {
    const site = host(url);
    const base = site.split(".")[0];
    create(base.charAt(0).toUpperCase() + base.slice(1), site);
  };

  return (
    <motion.div
      className="fixed inset-0 z-50 grid place-items-center p-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div
        className="absolute inset-0 bg-ink/20 backdrop-blur-sm"
        onClick={onClose}
      />
      <motion.div
        initial={{ y: 16, scale: 0.97 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 10, scale: 0.98 }}
        transition={{ type: "spring", bounce: 0.15, duration: 0.45 }}
        className="relative w-full max-w-[460px] rounded-[26px] bg-white p-6 shadow-float ring-1 ring-black/[0.06]"
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 grid size-8 place-items-center rounded-full text-muted hover:bg-surface"
          aria-label="Close"
        >
          <X className="size-4" />
        </button>
        <h2 className="font-serif text-[30px] leading-tight tracking-tight">
          New project
        </h2>
        <p className="mt-1 text-[13.5px] text-muted">
          Every project starts from a site. I’ll read it, then you link the
          accounts this project posts to.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            go();
          }}
          className="mt-5 flex items-center gap-2 rounded-full bg-surface p-1.5 pl-4 ring-1 ring-line focus-within:bg-white focus-within:ring-line-2"
        >
          <Globe className="size-4 text-muted" />
          <input
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={phase === "reading"}
            className="h-9 flex-1 bg-transparent text-[14px] outline-none"
            placeholder="yourproduct.com"
            aria-label="Website"
          />
          <button
            disabled={!url.trim() || phase === "reading"}
            className="flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-medium text-white disabled:opacity-40"
          >
            {phase === "reading" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : null}
            {phase === "failed" ? "Try again" : "Read site"}
          </button>
        </form>
        <AnimatePresence mode="wait">
          {phase === "reading" && (
            <motion.div
              key="reading"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-4 flex items-center gap-2 overflow-hidden text-[12.5px]"
            >
              <Loader2 className="size-4 animate-spin text-faint" />
              <span className="shimmer-text">
                Reading {host(url)} and working out who it’s for… (about 10 seconds)
              </span>
            </motion.div>
          )}
          {phase === "failed" && (
            <motion.div
              key="failed"
              role="alert"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-4 overflow-hidden rounded-2xl bg-danger-soft px-3.5 py-3 text-[12.5px] text-danger-ink"
            >
              {error}
              <button
                onClick={createAnyway}
                className="mt-2 block font-medium text-ink underline underline-offset-2"
              >
                Create the project anyway
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/* Top bar + chat chrome                                               */
/* ------------------------------------------------------------------ */

/** How much of the canvas the Studio panel covers on the right (0 when closed). */
const StudioOffset = createContext(0);

function TopRight() {
  const { chat } = useStore();
  return (
    <div className="pointer-events-auto flex items-center gap-2">
      {chat.messages.length > 0 && <StudioButtons />}
      <AccountStack />
    </div>
  );
}

function TopBar({ floating, left }: { floating?: boolean; left?: ReactNode }) {
  return (
    <div
      className={cn(
        "flex h-14 items-center gap-3 px-4",
        floating ? "pointer-events-none" : "border-b border-line bg-white",
      )}
    >
      <div className="pointer-events-auto min-w-0">{left}</div>
      <div className="ml-auto">
        <TopRight />
      </div>
    </div>
  );
}

function ChatHeader({
  expanded,
  onExpand,
  onHide,
}: {
  expanded: boolean;
  onExpand: () => void;
  onHide?: () => void;
}) {
  const { chat, project } = useStore();
  return (
    <div className="flex items-center gap-2 px-4 pt-3 pb-1">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium">{chat.title}</div>
        <div className="truncate text-[11px] text-muted">
          {project.name} ·{" "}
          {chat.nodes.filter((n) => n.kind === "action").length} steps on the
          canvas
        </div>
      </div>
      <button
        onClick={onExpand}
        className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
        aria-label={expanded ? "Shrink chat" : "Expand chat"}
        title={expanded ? "Shrink chat" : "Expand chat"}
      >
        {expanded ? (
          <Minimize2 className="size-3.5" />
        ) : (
          <Maximize2 className="size-3.5" />
        )}
      </button>
      {onHide && (
        <button
          onClick={onHide}
          className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
          aria-label="Hide chat"
        >
          <PanelLeftClose className="size-4" />
        </button>
      )}
    </div>
  );
}

/** Measure the main area so the expanded chat never swallows the whole canvas. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(1200);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/* A — canvas full-bleed, chat floats on the left */
function LayoutFloating() {
  const [open, setOpen] = useState(true);
  const [wide, setWide] = useState(false);
  const [ref, w] = useWidth();
  const right = useContext(StudioOffset);
  // Small screens: the dock takes the full width under the top bar (hide it to see the canvas).
  // Otherwise never let the dock and the Studio panel overlap: the dock gives way.
  const small = w < 720;
  const dockW = small ? w - 24 : Math.max(340, Math.min(wide ? 760 : 420, w - right - 300));
  return (
    <div ref={ref} className="relative h-full overflow-hidden">
      <FlowCanvas offsetX={open ? dockW + 24 : 0} offsetRight={right} />
      <div className="absolute inset-x-0 top-0 z-10 pt-2">
        <TopBar floating />
      </div>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.aside
            key="dock"
            initial={{ x: -440, opacity: 0 }}
            animate={{ x: 0, opacity: 1, width: dockW }}
            exit={{ x: -440, opacity: 0 }}
            transition={{ type: "spring", bounce: 0.1, duration: 0.5 }}
            style={{ top: small ? 60 : 12 }}
            className="absolute bottom-3 left-3 z-10 flex flex-col overflow-hidden rounded-[26px] bg-white/94 shadow-float ring-1 ring-black/[0.06] backdrop-blur-xl"
          >
            <ChatHeader
              expanded={wide}
              onExpand={() => setWide((v) => !v)}
              onHide={() => setOpen(false)}
            />
            <Messages className="min-h-0 flex-1" compact />
            <Composer className="p-3 pt-0" />
          </motion.aside>
        ) : (
          <motion.button
            key="open"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            onClick={() => setOpen(true)}
            className="absolute top-3 left-3 z-10 flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-[12.5px] shadow-float ring-1 ring-black/5"
          >
            <PanelLeftOpen className="size-4" />
            Chat
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Main() {
  const { chat, project, send, state } = useStore();
  const empty = chat.messages.length === 0;
  const [studioWide, setStudioWide] = useState(false);
  const offset = state.studio && !empty ? (studioWide ? STUDIO_WIDTH.wide : STUDIO_WIDTH.normal) + 24 : 0;
  return (
    <LightboxProvider onAction={send}>
      <StudioOffset.Provider value={offset}>
      <main className="relative min-w-0 flex-1 overflow-hidden">
        <AnimatePresence mode="wait" initial={false}>
          {empty ? (
            <motion.div
              key={`first-${project.id}-${chat.id}`}
              className="absolute inset-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, scale: 0.985, filter: "blur(6px)" }}
              transition={{ duration: 0.35 }}
            >
              <FirstRun />
              <div className="absolute inset-x-0 top-0 pt-2">
                <TopBar floating />
              </div>
            </motion.div>
          ) : (
            <motion.div
              key={`ws-${project.id}`}
              className="absolute inset-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.45 }}
            >
              <LayoutFloating />
            </motion.div>
          )}
        </AnimatePresence>
        {!empty && <StudioPanel wide={studioWide} onWide={() => setStudioWide((v) => !v)} />}
      </main>
      </StudioOffset.Provider>
    </LightboxProvider>
  );
}

function Shell() {
  const { state } = useStore();
  const router = useRouter();
  useEffect(() => {
    // Not while a project from onboarding is waiting: Next can bring this page back with its old state.
    if (state.needsOnboarding && !hasHandoff()) router.replace("/onboarding");
  }, [state.needsOnboarding, router]);
  // Nothing until the saved workspace is loaded: no flash of sample projects on a first visit.
  if (!state.hydrated) return <div className="h-dvh bg-white" />;
  return <Ready />;
}

function Ready() {
  const { state, chat } = useStore();
  // The sidebar steps aside while you work in a chat; opening it yourself sticks for that chat.
  const [override, setOverride] = useState<{ chat: string; collapsed: boolean } | null>(null);
  const working = chat.messages.length > 0;
  const collapsed = override?.chat === chat.id ? override.collapsed : working;
  const setCollapsed = (fn: (v: boolean) => boolean) => setOverride({ chat: chat.id, collapsed: fn(collapsed) });
  return (
    <div
      className={cn(
        "flex h-dvh overflow-hidden bg-white transition-opacity duration-300",
        state.hydrated ? "opacity-100" : "opacity-0",
      )}
    >
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((v) => !v)} />
      <Main />
      <ImportOffer />
      <Toast />
    </div>
  );
}

/** Projects this browser saved before sign-in existed: offered once, to bring into the account. */
function ImportOffer() {
  const { state, answerImport } = useStore();
  const n = state.importOffer;
  const [busy, setBusy] = useState(false);
  return (
    <AnimatePresence>
      {n && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          className="fixed right-6 bottom-6 z-[70] w-[min(360px,90vw)] rounded-2xl bg-white p-4 text-[13px] shadow-float ring-1 ring-black/[0.06]"
        >
          <div className="font-medium">Bring over your earlier work?</div>
          <p className="mt-1 text-muted">This browser has {n} project{n === 1 ? "" : "s"} from before sign-in. Import {n === 1 ? "it" : "them"} into your account, with {n === 1 ? "its" : "their"} chats.</p>
          <div className="mt-3 flex justify-end gap-2">
            <button disabled={busy} onClick={() => answerImport(false)} className="h-8 rounded-full px-3 text-muted hover:text-ink">No thanks</button>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await answerImport(true);
                setBusy(false);
              }}
              className="h-8 rounded-full bg-ink px-4 font-medium text-white disabled:opacity-50"
            >
              {busy ? "Importing…" : "Import"}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** One short notice at a time (connection problems and the like); dismisses itself. */
function Toast() {
  const { state, dismissToast } = useStore();
  const t = state.toast;
  useEffect(() => {
    if (!t) return;
    const timer = setTimeout(dismissToast, 6000);
    return () => clearTimeout(timer);
  }, [t, dismissToast]);
  return (
    <AnimatePresence>
      {t && (
        <motion.div
          key={t.id}
          role="status"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          className="fixed bottom-6 left-1/2 z-[80] flex max-w-[min(520px,90vw)] -translate-x-1/2 items-center gap-3 rounded-full bg-ink px-4 py-2.5 text-[13px] text-white shadow-float"
        >
          {t.text}
          <button onClick={dismissToast} aria-label="Dismiss" className="grid size-6 shrink-0 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white">
            <X className="size-3.5" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Workspace() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
