"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import { PLATFORM_META, type Platform } from "@/components/icons/brands";
import type { BrandProfile, ProjectContext } from "@/lib/agent/schemas";
import type { RelayUIMessage } from "@/lib/agent/ui-types";
import { AgentError, connectInPopup, disconnectSocial, socialStatus, type SocialStatus } from "@/lib/client/agent-transport";
import { takeHandoff } from "@/lib/client/handoff";
import { ACTIONS, routeIntent } from "@/lib/demo/actions";
import { SAMPLE_PROFILES } from "@/lib/mock-data";
import { runAgentTurn } from "@/lib/runtime/agent-turn";
import { fileOutput } from "@/lib/runtime/file-output";
import { fromWorkspaceFile, toWorkspaceFile } from "@/lib/runtime/workspace-file";
import { newId, titleFrom } from "@/lib/runtime/ids";
import { Cancelled, createRunner, type ChatAction, type RunnerDeps } from "@/lib/runtime/runner";
import type { CanvasNode, Chat, CopyItem, Project, StudioTab } from "./types";
import type { PlanItem } from "@/lib/agent/schemas";

export { newId } from "@/lib/runtime/ids";
export { STARTERS, suggestionsFor, type Suggestion } from "@/lib/suggestions";

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const BASE_NODES: CanvasNode[] = [
  { id: "agent", kind: "agent" },
  { id: "site", kind: "site" },
];

export function blankChat(title = "New chat"): Chat {
  return { id: newId("chat"), title, createdAt: Date.now(), messages: [], nodes: BASE_NODES, focus: null, busy: false, ui: [] };
}

export function blankProject(p: { name: string; url: string; tagline?: string; color?: string; connected?: Platform[]; profile?: BrandProfile }): Project {
  const chat = blankChat();
  return {
    id: newId("proj"),
    name: p.name,
    url: p.url,
    tagline: p.tagline ?? p.profile?.tagline ?? "Your product, in front of the right people.",
    color: p.color ?? "#5B5BF6",
    connected: p.connected ?? [],
    profile: p.profile,
    chats: [chat],
    activeChat: chat.id,
  };
}

/** `studio` is which side-panel tab is open; UI only, never saved. */
/**
 * `studio` (open side-panel tab), `social` (linked accounts, from the server) and `toast` are UI
 * state: never saved.
 */
type State = { projects: Project[]; activeProject: string; hydrated: boolean; studio: StudioTab | null; social: SocialStatus | null; toast: { id: number; text: string } | null };

/** Seed data is fully deterministic: it's prerendered on the server. */
function seedProject(id: string, p: Omit<Project, "id" | "chats" | "activeChat">): Project {
  const chat: Chat = { id: `${id}-chat-1`, title: "New chat", createdAt: 0, messages: [], nodes: BASE_NODES, focus: null, busy: false, ui: [] };
  return { ...p, id, chats: [chat], activeChat: chat.id };
}

function initial(): State {
  const tempo = seedProject("tempo", { name: "Tempo", url: "tempo.so", tagline: "The focus timer that plans your deep work for you.", color: "#FF6B3D", connected: [], profile: SAMPLE_PROFILES.tempo });
  const drift = seedProject("driftwood", { name: "Driftwood", url: "driftwood.coffee", tagline: "Small‑batch coffee, delivered on your schedule.", color: "#8A5A3B", connected: ["instagram"], profile: SAMPLE_PROFILES.driftwood });
  return { projects: [tempo, drift], activeProject: tempo.id, hydrated: false, studio: null, social: null, toast: null };
}

type Action = { t: "set"; fn: (s: State) => State } | { t: "project"; pid: string; fn: (p: Project) => Project } | ChatAction;

function reducer(s: State, a: Action): State {
  switch (a.t) {
    case "set":
      return a.fn(s);
    case "project":
      return { ...s, projects: s.projects.map((p) => (p.id === a.pid ? a.fn(p) : p)) };
    case "chat":
      return { ...s, projects: s.projects.map((p) => (p.id === a.pid ? { ...p, chats: p.chats.map((c) => (c.id === a.cid ? a.fn(c) : c)) } : p)) };
  }
}

/** A chat restored from storage can't still be running: settle anything that was mid-flight. */
function settle(c: Chat): Chat {
  return {
    ...c,
    busy: false,
    status: undefined,
    ui: c.ui ?? [],
    nodes: c.nodes.map((n) => (n.status === "running" || n.status === "waiting" ? { ...n, status: "done", detail: "Stopped" } : n)),
    messages: c.messages.map((m) =>
      m.kind === "thinking" && !m.done ? { ...m, done: true, endedAt: m.startedAt + 3000 } : m.kind === "approval" && !m.answered ? { ...m, answered: "Not yet" } : m,
    ),
  };
}

const SAVE_KEY = "relay.workspace.v3";

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

/** A video the user attached: uploaded to Vercel Blob (`videoUrl`) or, as a fallback, Meta's Files API (`fileId`). */
type Attachment = { name: string; size: string; duration: string; fileId?: string; videoUrl?: string };

type Ctx = {
  state: State;
  project: Project;
  chat: Chat;
  /** Ask the agent anything, in the open chat. */
  send: (text: string, attachment?: Attachment) => void;
  /** Run the last request again after an error. */
  retry: (errorMsgId: string) => void;
  stop: () => void;
  /** Link an account (popup: Facebook Login, or the dev test account) and use it in this project. */
  connect: (p: Platform) => Promise<void>;
  disconnect: (p: Platform) => void;
  /** Accounts this project posts to that really have a linked account behind them. */
  connected: Platform[];
  dismissToast: () => void;
  /** Show a short notice (the toast). */
  notify: (text: string) => void;
  /** Download the whole workspace as JSON. */
  exportWorkspace: () => void;
  /** Replace the workspace with an exported file (after the caller has confirmed). */
  importWorkspace: (file: File) => Promise<void>;
  approve: (msgId: string, answer: string) => void;
  focus: (nodeId: string) => void;
  newChat: () => void;
  openChat: (cid: string) => void;
  deleteChat: (cid: string) => void;
  newProject: (p: { name: string; url: string; tagline?: string; color?: string; profile?: BrandProfile }) => void;
  openProject: (pid: string) => void;
  autoplay: () => void;
  resetAll: () => void;
  /** Open a Studio tab (or close the panel with null). */
  openStudio: (tab: StudioTab | null) => void;
  updatePost: (id: string, patch: Partial<PlanItem>) => void;
  addPost: (day: PlanItem["day"]) => void;
  removePost: (id: string) => void;
  updateCopy: (id: string, patch: Partial<CopyItem>) => void;
  removeCopy: (id: string) => void;
};

const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, initial);
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  });

  /* ---- persistence: load once (plus any project onboarding handed over), then save ---- */
  useEffect(() => {
    const handoff = takeHandoff();
    if (handoff) {
      const proj = blankProject({ name: handoff.name, url: handoff.url, profile: handoff.profile, connected: handoff.connected });
      dispatch({ t: "set", fn: (s) => ({ ...s, projects: [...s.projects, proj], activeProject: proj.id }) });
    }
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Omit<State, "hydrated">;
        if (!Array.isArray(saved.projects) || !saved.projects.length) throw new Error("empty save");
        const projects = saved.projects.map((p) => ({ ...p, profile: p.profile ?? SAMPLE_PROFILES[p.id], chats: p.chats.map(settle) }));
        dispatch({
          t: "set",
          // A handed-over project was added to the seed state above; keep it on top of the restored save.
          fn: (s) => {
            const fresh = s.projects.filter((p) => !projects.some((q) => q.id === p.id) && !["tempo", "driftwood"].includes(p.id));
            return { ...s, projects: [...projects, ...fresh], activeProject: fresh.at(-1)?.id ?? saved.activeProject, hydrated: true };
          },
        });
        return;
      }
    } catch (e) {
      console.warn("[relay] couldn't restore the saved workspace; starting fresh", e);
    }
    dispatch({ t: "set", fn: (s) => ({ ...s, hydrated: true }) });
  }, []);
  useEffect(() => {
    if (!state.hydrated) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify({ projects: state.projects, activeProject: state.activeProject }));
      } catch (e) {
        console.warn("[relay] couldn't save the workspace (storage full?)", e);
      }
    }, 400);
    return () => clearTimeout(t);
  }, [state]);

  const gens = useRef<Record<string, number>>({});
  const approvals = useRef<Record<string, (a: string) => void>>({});
  const aborts = useRef<Record<string, AbortController>>({});
  /** Set once the server says it has no model: from then on requests use the scripted demo. */
  const offline = useRef(false);
  const autoGen = useRef(0);

  const api = useMemo(() => {
    const getProject = (pid: string) => stateRef.current.projects.find((p) => p.id === pid);
    const getChat = (pid: string, cid: string) => getProject(pid)?.chats.find((c) => c.id === cid);
    /** Built when a request starts (refs are only read outside render). */
    const deps = (): RunnerDeps => ({ dispatch, gens: gens.current, approvals: approvals.current, getProject });

    const active = () => {
      const s = stateRef.current;
      const p = s.projects.find((x) => x.id === s.activeProject) ?? s.projects[0];
      return { pid: p.id, cid: p.activeChat };
    };

    const contextOf = (pid: string): ProjectContext => {
      const p = getProject(pid)!;
      // The calendar as the user left it, so "write hooks for Tuesday's post" means their Tuesday.
      const calendar = (p.calendar ?? []).slice(0, 14).map(({ day, time, platform, format, title }) => ({ day, time, platform, format, title }));
      // Only accounts with a real link behind them count; a stale entry would make the agent try to post.
      const linked = stateRef.current.social?.accounts;
      const connected = p.connected.filter((x) => x !== "tiktok" && !!linked?.[x]);
      return { id: p.id, name: p.name, url: p.url, tagline: p.tagline, connected, profile: p.profile, calendar };
    };

    const setChat = (pid: string, cid: string, fn: (c: Chat) => Chat) => dispatch({ t: "chat", pid, cid, fn });

    /** After a failure, nothing should keep spinning. */
    const failRunning = (pid: string, cid: string, why: string) =>
      setChat(pid, cid, (c) => ({ ...c, nodes: c.nodes.map((n) => (n.status === "running" ? { ...n, status: "error", detail: why } : n)) }));

    /**
     * Run one request in a chat. `fresh` adds the user's message first; a retry re-runs the history
     * as it is. The agent is used unless the server has told us it has no model.
     */
    const run = (pid: string, cid: string, text: string, opts: { fresh: boolean; attachment?: Attachment }) => {
      const chat = getChat(pid, cid);
      if (!chat || chat.busy) return;
      gens.current[cid] = (gens.current[cid] ?? 0) + 1;
      const controller = new AbortController();
      aborts.current[cid] = controller;

      let history = chat.ui ?? [];
      if (opts.fresh) {
        const a = opts.attachment;
        const said = a ? `${text}\n\n[Attached video "${a.name}" (${a.duration}, ${a.size}${a.videoUrl ? `, videoUrl: ${a.videoUrl}` : a.fileId ? `, fileId: ${a.fileId}` : ""})]` : text;
        const userUi: RelayUIMessage = { id: newId("u"), role: "user", parts: [{ type: "text", text: said }] };
        history = [...history, userUi];
        setChat(pid, cid, (c) => ({
          ...c,
          messages: [...c.messages, { kind: "user", id: newId("u"), text, attachment: opts.attachment }],
          ui: history,
          title: c.messages.length === 0 && c.title === "New chat" ? titleFrom(text) : c.title,
        }));
      }
      setChat(pid, cid, (c) => ({ ...c, busy: true }));

      const scripted = async () => {
        const r = createRunner(deps(), pid, cid, { narrate: true, demoLabel: false });
        const plan = opts.attachment ? (["critique"] as const) : routeIntent(text);
        for (const a of plan) {
          await ACTIONS[a](r, text);
          r.guard();
        }
      };

      const agent = async () => {
        const r = createRunner(deps(), pid, cid, { narrate: false, demoLabel: true });
        await runAgentTurn(r, {
          history,
          signal: controller.signal,
          context: () => contextOf(pid),
          setProfile: (profile) => dispatch({ t: "project", pid, fn: (p) => ({ ...p, profile, tagline: profile.tagline || p.tagline }) }),
          onToolOutput: (o) => dispatch({ t: "project", pid, fn: (p) => fileOutput(p, o) }),
          text,
        });
      };

      (async () => {
        if (offline.current) return scripted();
        try {
          await agent();
        } catch (e) {
          if (e instanceof AgentError && e.code === "no_model") {
            offline.current = true;
            setChat(pid, cid, (c) => ({ ...c, messages: [...c.messages, { kind: "text", id: newId("t"), text: "No AI model is configured on this server, so I'll run the **offline demo** instead." }] }));
            return scripted();
          }
          throw e;
        }
      })()
        .catch((e) => {
          if (e instanceof Cancelled || controller.signal.aborted) return;
          const message = e instanceof AgentError ? e.message : "Something went wrong in the app. Try again.";
          const retryable = e instanceof AgentError ? e.retryable : true;
          if (!(e instanceof AgentError)) console.error("[relay] request failed", e);
          failRunning(pid, cid, "Failed");
          setChat(pid, cid, (c) => ({ ...c, messages: [...c.messages, { kind: "error", id: newId("er"), text: message, retryable }] }));
        })
        .finally(() => {
          if (aborts.current[cid] === controller) delete aborts.current[cid];
          // stop() and deleteChat() abort and tidy up themselves; otherwise the request is over.
          if (!controller.signal.aborted) setChat(pid, cid, (c) => ({ ...c, busy: false, status: undefined }));
        });
    };

    const send: Ctx["send"] = (text, attachment) => {
      const { pid, cid } = active();
      run(pid, cid, text, { fresh: true, attachment });
    };

    const retry: Ctx["retry"] = (errorMsgId) => {
      const { pid, cid } = active();
      const chat = getChat(pid, cid);
      if (!chat || chat.busy) return;
      const lastUser = [...chat.messages].reverse().find((m) => m.kind === "user");
      setChat(pid, cid, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== errorMsgId) }));
      run(pid, cid, lastUser?.kind === "user" ? lastUser.text : "", { fresh: false });
    };

    const stop = () => {
      const { pid, cid } = active();
      gens.current[cid] = (gens.current[cid] ?? 0) + 1;
      aborts.current[cid]?.abort();
      delete aborts.current[cid];
      autoGen.current++;
      setChat(pid, cid, (c) => ({
        ...c,
        busy: false,
        status: undefined,
        nodes: c.nodes.map((n) => (n.status === "running" || n.status === "waiting" ? { ...n, status: "done", detail: "Stopped" } : n)),
        messages: c.messages.map((m) => (m.kind === "thinking" && !m.done ? { ...m, done: true, endedAt: Date.now() } : m)),
      }));
    };

    const toast = (text: string) => dispatch({ t: "set", fn: (s) => ({ ...s, toast: { id: Date.now(), text } }) });
    const dismissToast = () => dispatch({ t: "set", fn: (s) => ({ ...s, toast: null }) });
    const setAccounts = (accounts: SocialStatus["accounts"]) => dispatch({ t: "set", fn: (s) => (s.social ? { ...s, social: { ...s.social, accounts } } : s) });

    const connect = async (p: Platform) => {
      const { pid } = active();
      const social = stateRef.current.social;
      if (!social?.available[p]) {
        toast(social ? `${PLATFORM_META[p].name} isn't set up on this server yet.` : "Still checking which accounts can be linked. Try again in a moment.");
        return;
      }
      const res = await connectInPopup(p);
      if (res.ok) {
        setAccounts(res.accounts);
        dispatch({ t: "project", pid, fn: (x) => (x.connected.includes(p) ? x : { ...x, connected: [...x.connected, p] }) });
      } else if (!res.cancelled) toast(res.error ?? `Couldn't connect ${PLATFORM_META[p].name}.`);
    };
    const disconnect = (p: Platform) => {
      disconnectSocial(p)
        .then((accounts) => {
          setAccounts(accounts);
          // The token is gone for every project, so no project can keep posting there.
          dispatch({ t: "set", fn: (s) => ({ ...s, projects: s.projects.map((x) => ({ ...x, connected: x.connected.filter((q) => q !== p) })) }) });
        })
        .catch((e) => toast(e instanceof AgentError ? e.message : `Couldn't disconnect ${PLATFORM_META[p].name}.`));
    };

    const approve = (mid: string, answer: string) => {
      const { pid, cid } = active();
      setChat(pid, cid, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === mid && m.kind === "approval" ? { ...m, answered: answer } : m)) }));
      approvals.current[mid]?.(answer);
      delete approvals.current[mid];
    };

    const focus = (nid: string) => {
      const { pid, cid } = active();
      setChat(pid, cid, (c) => ({ ...c, focus: { id: nid, n: (c.focus?.n ?? 0) + 1 } }));
    };

    const newChat = () => {
      const { pid } = active();
      const p = getProject(pid)!;
      const current = p.chats.find((c) => c.id === p.activeChat);
      // reuse an untouched chat instead of piling up empties
      if (current && current.messages.length === 0) return;
      const c = blankChat();
      dispatch({ t: "project", pid, fn: (x) => ({ ...x, chats: [c, ...x.chats], activeChat: c.id }) });
    };
    const openChat = (cid: string) => {
      const { pid } = active();
      dispatch({ t: "project", pid, fn: (x) => ({ ...x, activeChat: cid }) });
    };
    const deleteChat = (cid: string) => {
      const { pid } = active();
      gens.current[cid] = (gens.current[cid] ?? 0) + 1;
      aborts.current[cid]?.abort();
      dispatch({
        t: "project",
        pid,
        fn: (x) => {
          const chats = x.chats.filter((c) => c.id !== cid);
          const list = chats.length ? chats : [blankChat()];
          return { ...x, chats: list, activeChat: x.activeChat === cid ? list[0].id : x.activeChat };
        },
      });
    };

    const newProject: Ctx["newProject"] = (p) => {
      const proj = blankProject(p);
      dispatch({ t: "set", fn: (s) => ({ ...s, projects: [...s.projects, proj], activeProject: proj.id }) });
    };
    const openProject = (pid: string) => dispatch({ t: "set", fn: (s) => ({ ...s, activeProject: pid }) });

    /** Stop everything running, in every chat. */
    const stopAll = () => {
      Object.keys(gens.current).forEach((k) => (gens.current[k] += 1));
      Object.values(aborts.current).forEach((c) => c.abort());
      autoGen.current++;
    };

    const resetAll = () => {
      stopAll();
      try {
        localStorage.removeItem(SAVE_KEY);
      } catch {}
      // Linked accounts live in a cookie, not the workspace: keep showing them.
      dispatch({ t: "set", fn: (s) => ({ ...initial(), hydrated: true, social: s.social }) });
    };

    const exportWorkspace = () => {
      const s = stateRef.current;
      const blob = new Blob([toWorkspaceFile(s.projects, s.activeProject)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `relay-workspace-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };

    const importWorkspace = async (f: File) => {
      try {
        const { projects, activeProject } = fromWorkspaceFile(await f.text());
        stopAll();
        dispatch({ t: "set", fn: (s) => ({ ...s, projects: projects.map((p) => ({ ...p, chats: p.chats.map(settle) })), activeProject, studio: null }) });
        toast(`Imported ${projects.length} project${projects.length > 1 ? "s" : ""}. Reconnect accounts if needed.`);
      } catch (e) {
        toast(e instanceof Error ? e.message : "Couldn't import that file.");
      }
    };

    /** A guided tour in a fresh chat: link accounts, research, make, and stop at the approval. */
    const autoplay = async () => {
      const ag = ++autoGen.current;
      const ok = () => ag === autoGen.current;
      const pause = (ms: number) => new Promise<void>((res, rej) => setTimeout(() => (ok() ? res() : rej(new Cancelled())), ms));
      const idle = async () => {
        await pause(250);
        while (getChat(active().pid, active().cid)?.busy) await pause(200);
      };
      try {
        newChat();
        await pause(500);
        // Accounts aren't linked by the tour: the connect popup needs the person's own click.
        await pause(900);
        send("What's working for accounts like mine right now?");
        await idle();
        await pause(1200);
        send("Nice — make a video from the top idea and post it");
      } catch {}
    };

    const openStudio: Ctx["openStudio"] = (tab) => dispatch({ t: "set", fn: (s) => ({ ...s, studio: tab }) });
    const onProject = (fn: (p: Project) => Project) => dispatch({ t: "project", pid: active().pid, fn });
    const updatePost: Ctx["updatePost"] = (id, patch) => onProject((p) => ({ ...p, calendar: (p.calendar ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
    const addPost: Ctx["addPost"] = (day) =>
      onProject((p) => ({
        ...p,
        calendar: [...(p.calendar ?? []), { id: newId("post"), day, time: "9:00", platform: p.connected[0] ?? "tiktok", format: "Reel 0:20", title: "New post", status: "draft" }],
      }));
    const removePost: Ctx["removePost"] = (id) => onProject((p) => ({ ...p, calendar: (p.calendar ?? []).filter((x) => x.id !== id) }));
    const updateCopy: Ctx["updateCopy"] = (id, patch) => onProject((p) => ({ ...p, library: (p.library ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
    const removeCopy: Ctx["removeCopy"] = (id) => onProject((p) => ({ ...p, library: (p.library ?? []).filter((x) => x.id !== id) }));

    return { dismissToast, notify: toast, exportWorkspace, importWorkspace, send, retry, stop, connect, disconnect, approve, focus, newChat, openChat, deleteChat, newProject, openProject, autoplay, resetAll, openStudio, updatePost, addPost, removePost, updateCopy, removeCopy };
  }, []);

  // Linked accounts live in an httpOnly cookie, so ask the server which ones this visitor has.
  useEffect(() => {
    socialStatus()
      .then((social) => dispatch({ t: "set", fn: (s) => ({ ...s, social }) }))
      .catch(() => dispatch({ t: "set", fn: (s) => ({ ...s, social: { available: { facebook: false, instagram: false, tiktok: false }, canPublish: { facebook: false, instagram: false, tiktok: false }, testMode: false, accounts: {} } }) }));
  }, []);

  const value = useMemo<Ctx>(() => {
    const project = state.projects.find((p) => p.id === state.activeProject) ?? state.projects[0];
    const chat = project.chats.find((c) => c.id === project.activeChat) ?? project.chats[0];
    const linked = state.social?.accounts;
    const connected = linked ? project.connected.filter((p) => (p === "tiktok" ? false : !!linked[p])) : project.connected;
    return { state, project, chat, connected, ...api };
  }, [state, api]);
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}


export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error("useStore outside StoreProvider");
  return c;
}


/** The name an account shows: the real Page name or @username once linked. */
export function handleFor(social: SocialStatus | null, p: Platform) {
  if (p === "facebook" && social?.accounts.facebook) return social.accounts.facebook.name;
  if (p === "instagram" && social?.accounts.instagram) return `@${social.accounts.instagram.username}`;
  return PLATFORM_META[p].name;
}
