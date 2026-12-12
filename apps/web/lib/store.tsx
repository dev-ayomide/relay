"use client";

import { MEMORY_CHANGED } from "@/components/studio/memory-events";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { PLATFORM_META, type Platform } from "@/components/icons/brands";
import type { BrandProfile, PlanItem } from "@relay/shared/schemas";
import type { RelayUIMessage } from "@relay/shared/ui";
import type { AgentInput, Me, ProjectView, StudioState, ThreadSummary, ThreadView, WorkspaceEvent } from "@relay/shared/workspace";
import { AgentError, api, connectInPopup, disconnectSocial, SIGNED_OUT, socialStatus, stopRun, type RunSource, type SocialStatus } from "@/lib/client/agent-transport";
import { skippedOnboarding, takeHandoff } from "@/lib/client/handoff";
import { BASE_NODES, rebuild } from "@/lib/client/rebuild";
import { ACTIONS, routeIntent } from "@/lib/demo/actions";
import { runAgentTurn } from "@/lib/runtime/agent-turn";
import { fileOutput } from "@/lib/runtime/file-output";
import { fromWorkspaceFile, toWorkspaceFile } from "@/lib/runtime/workspace-file";
import { newId, titleFrom } from "@/lib/runtime/ids";
import { Cancelled, createRunner, type ChatAction, type RunnerDeps } from "@/lib/runtime/runner";
import type { Chat, CopyItem, Project, StudioTab } from "./types";

export { newId } from "@/lib/runtime/ids";
export { STARTERS, suggestionsFor, type Suggestion } from "@/lib/suggestions";

/**
 * The workspace in the browser: a view of what the API holds for the signed-in user. Projects, chats
 * and runs live on the server; this mirrors them, draws runs as they stream, and sends every change
 * back. Nothing is kept in localStorage any more, apart from an old save waiting to be imported.
 */

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

function chatFrom(t: ThreadSummary): Chat {
  return { id: t.id, title: t.title, createdAt: Date.parse(t.createdAt), messages: [], nodes: BASE_NODES, focus: null, busy: false, ui: [], loaded: false, runId: t.runId, startedBy: t.startedBy, unread: t.unread, suggestion: t.suggestion };
}

function projectFrom(p: ProjectView, keep?: Project): Project {
  const chats = p.threads.map((t) => {
    const had = keep?.chats.find((c) => c.id === t.id);
    // Something new on the server since this chat was loaded (a message, or a run this page isn't following,
    // such as one carried on after a restart): fetch it again when it's next opened.
    const stale = had?.loaded && !had.busy && (t.unread || !!t.runId);
    return had ? { ...had, title: t.title, unread: t.unread, suggestion: t.suggestion, runId: had.runId ?? t.runId, loaded: stale ? false : had.loaded } : chatFrom(t);
  });
  return {
    id: p.id,
    name: p.name,
    url: p.url,
    tagline: p.tagline,
    color: p.color,
    connected: p.connected,
    profile: p.profile,
    goals: p.goals,
    calendar: p.studio.calendar,
    library: p.studio.library,
    research: p.studio.research,
    chats,
    activeChat: keep && chats.some((c) => c.id === keep.activeChat) ? keep.activeChat : (chats[0]?.id ?? ""),
  };
}

/** Shown only until the workspace loads (the shell renders nothing before then). */
const PLACEHOLDER: Project = { id: "", name: "", url: "", tagline: "", color: "#5B5BF6", connected: [], chats: [{ id: "", title: "", createdAt: 0, messages: [], nodes: BASE_NODES, focus: null, busy: false }], activeChat: "" };

/** `studio` (open side-panel tab), `social` (linked accounts) and `toast` are UI state. */
type State = {
  me: Me | null;
  projects: Project[];
  activeProject: string;
  hydrated: boolean;
  /** No projects yet: send them through onboarding. */
  needsOnboarding?: boolean;
  /** Projects saved in this browser before sign-in existed, waiting to be imported. */
  importOffer: number | null;
  studio: StudioTab | null;
  social: SocialStatus | null;
  toast: { id: number; text: string } | null;
  /** "While you were away": chats the agent started since the user last looked, shown once after sign-in. */
  away?: { count: number; titles: string[] } | null;
};

const initial = (): State => ({ me: null, projects: [], activeProject: "", hydrated: false, importOffer: null, studio: null, social: null, toast: null });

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

/** Where the browser kept the workspace before sign-in; read once, to offer an import. */
const OLD_SAVE_KEY = "relay.workspace.v3";
const IMPORTED_KEY = "relay.workspace.v3.imported";

type OldSave = { projects: Project[] };

/** Projects in the old browser save worth importing: sample projects nobody used are left out. */
function oldProjects(): Project[] {
  try {
    if (localStorage.getItem(IMPORTED_KEY)) return [];
    const raw = localStorage.getItem(OLD_SAVE_KEY);
    if (!raw) return [];
    const saved = JSON.parse(raw) as OldSave;
    return (saved.projects ?? []).filter((p) => !["tempo", "driftwood"].includes(p.id) || p.chats.some((c) => c.messages.length));
  } catch {
    return [];
  }
}

/** The shape POST /api/import takes. */
const forImport = (projects: Project[]) => ({
  projects: projects.map((p) => ({
    name: p.name,
    url: p.url,
    tagline: p.tagline,
    color: p.color,
    profile: p.profile,
    goals: p.goals,
    connected: p.connected,
    calendar: p.calendar,
    library: p.library,
    research: p.research,
    chats: p.chats.filter((c) => c.ui?.length).map((c) => ({ title: c.title, ui: c.ui })),
  })),
});

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

/** A video the user attached: uploaded to Vercel Blob (`videoUrl`) or, as a fallback, Meta's Files API (`fileId`). */
/** A video to review, or a picture added to the project's assets (`assetId`). */
type Attachment = { name: string; size: string; duration: string; fileId?: string; videoUrl?: string; imageUrl?: string; assetId?: string; title?: string; sourceUrl?: string; file?: boolean };

type Ctx = {
  state: State;
  project: Project;
  chat: Chat;
  /** Ask the agent anything, in the open chat. */
  send: (text: string, attachment?: Attachment) => void;
  /** Run the last request again after an error. */
  retry: (errorMsgId: string) => void;
  /** Stop the run in the open chat (on the server, not just in this tab). */
  stop: () => void;
  /** Link an account (popup: Facebook Login, or the dev test account) to this project. */
  connect: (p: Platform) => Promise<void>;
  disconnect: (p: Platform) => void;
  /** Accounts this project posts to that really have a linked account behind them. */
  connected: Platform[];
  dismissToast: () => void;
  /** Show a short notice (the toast). */
  notify: (text: string) => void;
  /** Download the whole workspace as JSON. */
  exportWorkspace: () => void;
  /** Add the projects in an exported file to the workspace. */
  importWorkspace: (file: File) => Promise<void>;
  /** Import (true) or turn down (false) the projects this browser saved before sign-in. */
  answerImport: (accept: boolean) => Promise<void>;
  approve: (approvalId: string, answer: string) => void;
  focus: (nodeId: string) => void;
  newChat: () => void;
  openChat: (cid: string) => void;
  deleteChat: (cid: string) => void;
  newProject: (p: { name: string; url: string; tagline?: string; color?: string; profile?: BrandProfile }) => void;
  openProject: (pid: string) => void;
  signOut: () => Promise<void>;
  /** Open a Studio tab (or close the panel with null). */
  openStudio: (tab: StudioTab | null) => void;
  updatePost: (id: string, patch: Partial<PlanItem>) => void;
  addPost: (day: PlanItem["day"]) => void;
  removePost: (id: string) => void;
  /** Any change to the calendar at once, e.g. a caption across a post's platform versions. */
  editCalendar: (fn: (calendar: PlanItem[]) => PlanItem[]) => void;
  /** Cancel a scheduled post, or send it now. Both keep exactly what was approved. */
  actOnPost: (postId: string, action: "cancel" | "send-now") => Promise<void>;
  updateCopy: (id: string, patch: Partial<CopyItem>) => void;
  removeCopy: (id: string) => void;
  /** Answer a suggestion the agent started a chat about ("Not now" dismisses it). */
  answerSuggestion: (id: string, to: "dismissed" | "done") => Promise<void>;
  dismissAway: () => void;
  /** The demo control: an example signal, clearly marked, for the open project. */
  tryExample: () => Promise<void>;
};

const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, rawDispatch] = useReducer(reducer, undefined, initial);
  const router = useRouter();
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  });
  // Async work reads state right after changing it (load a chat just listed, follow a chat just
  // loaded), so the ref moves on at once instead of waiting for React to render.
  const dispatch = useCallback((a: Action) => {
    stateRef.current = reducer(stateRef.current, a);
    rawDispatch(a);
  }, []);

  const gens = useRef<Record<string, number>>({});
  const approvals = useRef<Record<string, (a: string) => void>>({});
  const aborts = useRef<Record<string, AbortController>>({});
  /** The server run each chat is following, so Stop can reach it. */
  const runs = useRef<Record<string, string>>({});
  /** Set once the server says it has no model: from then on requests use the scripted demo. */
  const offline = useRef(false);

  const api_ = useMemo(() => {
    const getProject = (pid: string) => stateRef.current.projects.find((p) => p.id === pid);
    const getChat = (pid: string, cid: string) => getProject(pid)?.chats.find((c) => c.id === cid);
    /** Built when a request starts (refs are only read outside render). */
    const deps = (): RunnerDeps => ({ dispatch, gens: gens.current, approvals: approvals.current, getProject });

    const active = () => {
      const s = stateRef.current;
      const p = s.projects.find((x) => x.id === s.activeProject) ?? s.projects[0];
      return { pid: p?.id ?? "", cid: p?.activeChat ?? "" };
    };

    const setChat = (pid: string, cid: string, fn: (c: Chat) => Chat) => dispatch({ t: "chat", pid, cid, fn });
    const toast = (text: string) => dispatch({ t: "set", fn: (s) => ({ ...s, toast: { id: Date.now(), text } }) });
    const failed = (e: unknown, fallback: string) => toast(e instanceof AgentError ? e.message : fallback);

    /** After a failure, nothing should keep spinning. */
    const failRunning = (pid: string, cid: string, why: string) =>
      setChat(pid, cid, (c) => ({ ...c, nodes: c.nodes.map((n) => (n.status === "running" ? { ...n, status: "error", detail: why } : n)) }));

    /**
     * Follow one request in a chat: a new message, an answer the last run waited for, or a run
     * already going on the server. The agent is used unless the server has told us it has no model.
     */
    const follow = (pid: string, cid: string, source: RunSource, opts: { text: string; attachment?: Attachment; userMsg?: boolean }) => {
      const chat = getChat(pid, cid);
      if (!chat || chat.busy) return;
      gens.current[cid] = (gens.current[cid] ?? 0) + 1;
      const controller = new AbortController();
      aborts.current[cid] = controller;

      let history = chat.ui ?? [];
      if (opts.userMsg) {
        const said = "input" in source && "message" in source.input ? source.input.message.text : opts.text;
        const userUi: RelayUIMessage = { id: newId("u"), role: "user", parts: [{ type: "text", text: said }] };
        history = [...history, userUi];
        setChat(pid, cid, (c) => ({
          ...c,
          messages: [...c.messages, { kind: "user", id: userUi.id, text: opts.text, attachment: opts.attachment }],
          ui: history,
          title: c.messages.length === 0 && c.title === "New chat" ? titleFrom(opts.text) : c.title,
        }));
      }
      setChat(pid, cid, (c) => ({ ...c, busy: true, runId: undefined }));

      const scripted = async () => {
        const r = createRunner(deps(), pid, cid, { narrate: true });
        const plan = opts.attachment && !opts.attachment.assetId && !opts.attachment.sourceUrl ? (["critique"] as const) : routeIntent(opts.text);
        for (const a of plan) {
          await ACTIONS[a](r, opts.text);
          r.guard();
        }
      };

      const agent = () =>
        runAgentTurn(createRunner(deps(), pid, cid, { narrate: false }), {
          threadId: cid,
          source,
          history,
          signal: controller.signal,
          onRun: (id) => {
            if (id) runs.current[cid] = id;
            else delete runs.current[cid];
          },
          // Mirrors what the server already filed, so the Studio updates without a reload.
          setProfile: (profile) => dispatch({ t: "project", pid, fn: (p) => ({ ...p, profile, tagline: profile.tagline || p.tagline }) }),
          onToolOutput: (o) => {
            if (o.name === "remember" || o.name === "forget") window.dispatchEvent(new Event(MEMORY_CHANGED));
            // A scheduled post was put on the calendar by the server: fetch it.
            if (o.name === "publish" && (o.output as { status?: string } | undefined)?.status === "scheduled") void refresh().catch(() => {});
            dispatch({ t: "project", pid, fn: (p) => fileOutput(p, o) });
          },
          text: opts.text,
        });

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
          // stop() and deleteChat() tidy up themselves; otherwise the request is over.
          if (!controller.signal.aborted) setChat(pid, cid, (c) => ({ ...c, busy: false, status: undefined }));
        });
    };

    /** Fetch a chat's messages, draw them, and pick up its run if one is still going. */
    const load = async (pid: string, cid: string) => {
      const chat = getChat(pid, cid);
      if (!chat || chat.loaded || chat.busy || !cid) return;
      try {
        const v = await api<ThreadView>(`/threads/${cid}`);
        const runId = v.thread.runId;
        const lastId = v.messages.at(-1)?.role === "assistant" ? v.messages.at(-1)!.id : undefined;
        const { messages, nodes } = rebuild(v.messages, runId ? lastId : undefined);
        setChat(pid, cid, (c) => ({ ...c, messages, nodes, ui: v.messages, loaded: true, unread: false, runId, title: v.thread.title }));
        // Still running: follow it. The stream replays the run's message from its start, in place.
        if (runId) follow(pid, cid, { runId }, { text: "" });
      } catch (e) {
        if (!(e instanceof AgentError && e.code === "unauthorized")) failed(e, "Couldn't open that chat.");
      }
    };

    const send: Ctx["send"] = (text, attachment) => {
      const { pid, cid } = active();
      const said = !attachment
        ? text
        : attachment.sourceUrl
          ? `${text}\n\n[Attached file "${attachment.name}" (${attachment.size}, sourceUrl: ${attachment.sourceUrl})]`
          : attachment.assetId
          ? `${text}\n\n[Attached picture "${attachment.name}", saved to assets as “${attachment.title ?? attachment.name}” (asset: ${attachment.assetId}, imageUrl: ${attachment.imageUrl})]`
          : `${text}\n\n[Attached video "${attachment.name}" (${attachment.duration}, ${attachment.size}${attachment.videoUrl ? `, videoUrl: ${attachment.videoUrl}` : attachment.fileId ? `, fileId: ${attachment.fileId}` : ""})]`;
      follow(pid, cid, { input: { threadId: cid, message: { text: said } } }, { text, attachment, userMsg: true });
    };

    /** Retrying re-sends the last request as a new message: the server keeps every message it got. */
    const retry: Ctx["retry"] = (errorMsgId) => {
      const { pid, cid } = active();
      const chat = getChat(pid, cid);
      if (!chat || chat.busy) return;
      const lastUser = [...chat.messages].reverse().find((m) => m.kind === "user");
      setChat(pid, cid, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== errorMsgId) }));
      if (lastUser?.kind === "user") follow(pid, cid, { input: { threadId: cid, message: { text: lastUser.text } } }, { text: lastUser.text });
    };

    const stop = () => {
      const { pid, cid } = active();
      const runId = runs.current[cid];
      if (runId) stopRun(runId).catch(() => toast("Couldn't reach Relay to stop the run."));
      gens.current[cid] = (gens.current[cid] ?? 0) + 1;
      aborts.current[cid]?.abort();
      delete aborts.current[cid];
      setChat(pid, cid, (c) => ({
        ...c,
        busy: false,
        status: undefined,
        runId: undefined,
        nodes: c.nodes.map((n) => (n.status === "running" || n.status === "waiting" ? { ...n, status: "done", detail: "Stopped" } : n)),
        messages: c.messages.map((m) =>
          m.kind === "thinking" && !m.done
            ? { ...m, done: true, endedAt: Date.now() }
            : m.kind === "tools"
              ? { ...m, calls: m.calls.map((x) => (x.status === "running" ? { ...x, status: "done", result: "Stopped", endedAt: Date.now() } : x)) }
              : m,
        ),
      }));
    };

    const dismissToast = () => dispatch({ t: "set", fn: (s) => ({ ...s, toast: null }) });
    const setAccounts = (accounts: SocialStatus["accounts"]) => dispatch({ t: "set", fn: (s) => (s.social ? { ...s, social: { ...s.social, accounts } } : s) });

    const connect = async (p: Platform) => {
      const { pid } = active();
      const social = stateRef.current.social;
      if (!social?.available[p]) {
        toast(social ? `${PLATFORM_META[p].name} isn't set up on this server yet.` : "Still checking which accounts can be linked. Try again in a moment.");
        return;
      }
      const res = await connectInPopup(p, pid);
      if (res.ok) {
        setAccounts(res.accounts);
        dispatch({ t: "project", pid, fn: (x) => (x.connected.includes(p) ? x : { ...x, connected: [...x.connected, p] }) });
      } else if (!res.cancelled) toast(res.error ?? `Couldn't connect ${PLATFORM_META[p].name}.`);
    };
    const disconnect = (p: Platform) => {
      disconnectSocial(p)
        .then((accounts) => {
          setAccounts(accounts);
          // Unlinked from every project in the workspace, so none can keep posting there.
          dispatch({ t: "set", fn: (s) => ({ ...s, projects: s.projects.map((x) => ({ ...x, connected: x.connected.filter((q) => q !== p) })) }) });
        })
        .catch((e) => failed(e, `Couldn't disconnect ${PLATFORM_META[p].name}.`));
    };

    /**
     * A post's yes or no. While this tab is following the run, the waiting turn takes it; for a chat
     * opened later (the run ended while waiting), the answer starts the next run itself.
     */
    const approve = (approvalId: string, answer: string) => {
      const waiting = approvals.current[approvalId];
      if (waiting) {
        waiting(answer);
        delete approvals.current[approvalId];
        return;
      }
      const { pid, cid } = active();
      const input: AgentInput = { threadId: cid, approval: { approvalId, approved: answer === "approve" } };
      follow(pid, cid, { input }, { text: "" });
    };

    const focus = (nid: string) => {
      const { pid, cid } = active();
      setChat(pid, cid, (c) => ({ ...c, focus: { id: nid, n: (c.focus?.n ?? 0) + 1 } }));
    };

    const newChat = () => {
      const { pid } = active();
      const p = getProject(pid);
      if (!p) return;
      const current = p.chats.find((c) => c.id === p.activeChat);
      // reuse an untouched chat instead of piling up empties
      if (current && current.loaded !== false && current.messages.length === 0) return;
      api<ThreadSummary>(`/projects/${pid}/threads`, { method: "POST" })
        .then((t) => dispatch({ t: "project", pid, fn: (x) => ({ ...x, chats: [{ ...chatFrom(t), loaded: true }, ...x.chats], activeChat: t.id }) }))
        .catch((e) => failed(e, "Couldn't start a new chat."));
    };
    const openChat = (cid: string) => {
      const { pid } = active();
      dispatch({ t: "project", pid, fn: (x) => ({ ...x, activeChat: cid }) });
      void load(pid, cid);
    };
    const deleteChat = (cid: string) => {
      const { pid } = active();
      gens.current[cid] = (gens.current[cid] ?? 0) + 1;
      aborts.current[cid]?.abort();
      api(`/threads/${cid}`, { method: "DELETE" }).catch((e) => failed(e, "Couldn't delete that chat."));
      const p = getProject(pid);
      const rest = p?.chats.filter((c) => c.id !== cid) ?? [];
      dispatch({ t: "project", pid, fn: (x) => ({ ...x, chats: rest, activeChat: x.activeChat === cid ? (rest[0]?.id ?? "") : x.activeChat }) });
      if (!rest.length) newChatIn(pid);
      else if (p?.activeChat === cid) void load(pid, rest[0].id);
    };
    const newChatIn = (pid: string) =>
      api<ThreadSummary>(`/projects/${pid}/threads`, { method: "POST" })
        .then((t) => dispatch({ t: "project", pid, fn: (x) => ({ ...x, chats: [{ ...chatFrom(t), loaded: true }, ...x.chats], activeChat: t.id }) }))
        .catch((e) => failed(e, "Couldn't start a new chat."));

    const addProject = (view: ProjectView) => {
      const proj = { ...projectFrom(view), chats: projectFrom(view).chats.map((c) => ({ ...c, loaded: true })) };
      dispatch({ t: "set", fn: (s) => ({ ...s, needsOnboarding: false, projects: [...s.projects.filter((p) => p.id !== proj.id), proj], activeProject: proj.id }) });
    };

    const newProject: Ctx["newProject"] = (p) => {
      api<ProjectView>("/projects", { method: "POST", json: { name: p.name, url: p.url, tagline: p.tagline, color: p.color, profile: p.profile } })
        .then(addProject)
        .catch((e) => failed(e, "Couldn't create the project."));
    };
    const openProject = (pid: string) => {
      dispatch({ t: "set", fn: (s) => ({ ...s, activeProject: pid }) });
      const p = getProject(pid);
      if (p) void load(pid, p.activeChat);
    };

    /** Stop following every run (the runs themselves carry on on the server). */
    const stopAll = () => {
      Object.keys(gens.current).forEach((k) => (gens.current[k] += 1));
      Object.values(aborts.current).forEach((c) => c.abort());
    };

    const signOut = async () => {
      stopAll();
      await api("/auth/logout", { method: "POST" }).catch(() => {});
      // A full load drops everything this user had in memory.
      window.location.replace("/signin");
    };

    /** Load the workspace from the server (on start, and after an import). */
    const refresh = async () => {
      const views = await api<ProjectView[]>("/projects");
      const keep = new Map(stateRef.current.projects.map((p) => [p.id, p]));
      const projects = views.map((v) => projectFrom(v, keep.get(v.id)));
      dispatch({
        t: "set",
        fn: (s) => ({ ...s, projects, activeProject: projects.some((p) => p.id === s.activeProject) ? s.activeProject : (projects[0]?.id ?? ""), hydrated: true }),
      });
      return projects;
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

    const importProjects = async (projects: Project[]) => {
      const r = await api<{ projects: number; chats: number; skipped: number }>("/import", { method: "POST", json: forImport(projects) });
      await refresh();
      toast(`Imported ${r.projects} project${r.projects === 1 ? "" : "s"} and ${r.chats} chat${r.chats === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} couldn't be read)` : ""}.`);
    };

    const importWorkspace = async (f: File) => {
      try {
        const { projects } = fromWorkspaceFile(await f.text());
        await importProjects(projects);
      } catch (e) {
        toast(e instanceof Error ? e.message : "Couldn't import that file.");
      }
    };

    const answerImport = async (accept: boolean) => {
      const projects = oldProjects();
      dispatch({ t: "set", fn: (s) => ({ ...s, importOffer: null }) });
      try {
        if (accept && projects.length) await importProjects(projects);
        localStorage.setItem(IMPORTED_KEY, new Date().toISOString());
      } catch (e) {
        failed(e, "Couldn't import those projects.");
      }
    };

    const openStudio: Ctx["openStudio"] = (tab) => dispatch({ t: "set", fn: (s) => ({ ...s, studio: tab }) });

    /** Studio edits apply at once here and are saved shortly after, one field at a time. */
    const saveTimers: Record<string, ReturnType<typeof setTimeout>> = {};
    const editStudio = (field: keyof StudioState, fn: (p: Project) => Project) => {
      const { pid } = active();
      dispatch({ t: "project", pid, fn });
      const key = `${pid}:${field}`;
      clearTimeout(saveTimers[key]);
      saveTimers[key] = setTimeout(() => {
        const p = getProject(pid);
        if (!p) return;
        const value = field === "calendar" ? p.calendar : field === "library" ? p.library : p.research;
        api(`/projects/${pid}`, { method: "PATCH", json: { studio: { [field]: value ?? [] } } }).catch((e) => failed(e, "Couldn't save that change."));
      }, 600);
    };
    const updatePost: Ctx["updatePost"] = (id, patch) => editStudio("calendar", (p) => ({ ...p, calendar: (p.calendar ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
    const addPost: Ctx["addPost"] = (day) =>
      editStudio("calendar", (p) => ({
        ...p,
        calendar: [...(p.calendar ?? []), { id: newId("post"), day, time: "9:00", platform: p.connected[0] ?? "tiktok", format: "Reel 0:20", title: "New post", status: "draft" }],
      }));
    const removePost: Ctx["removePost"] = (id) => editStudio("calendar", (p) => ({ ...p, calendar: (p.calendar ?? []).filter((x) => x.id !== id) }));
    const editCalendar: Ctx["editCalendar"] = (fn) => editStudio("calendar", (p) => ({ ...p, calendar: fn(p.calendar ?? []) }));

    const actOnPost: Ctx["actOnPost"] = async (postId, action) => {
      try {
        await api(`/posts/${encodeURIComponent(postId)}/${action}`, { method: "POST" });
        toast(action === "cancel" ? "Cancelled. Nothing will be posted." : "Posting it now.");
      } catch (e) {
        toast(e instanceof Error ? e.message : "That didn't work. Try again.");
      }
      await refresh().catch(() => {});
      // Posting now takes a moment; look again once it has had time to go out.
      if (action === "send-now") setTimeout(() => void refresh().catch(() => {}), 15_000);
    };
    const updateCopy: Ctx["updateCopy"] = (id, patch) => editStudio("library", (p) => ({ ...p, library: (p.library ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
    const removeCopy: Ctx["removeCopy"] = (id) => editStudio("library", (p) => ({ ...p, library: (p.library ?? []).filter((x) => x.id !== id) }));

    const answerSuggestion: Ctx["answerSuggestion"] = async (id, to) => {
      try {
        await api(`/suggestions/${encodeURIComponent(id)}/answer`, { method: "POST", json: { to } });
        if (to === "dismissed") toast("Put away. I'll suggest things like this less often.");
        await refresh();
      } catch (e) {
        failed(e, "That didn't work. Try again.");
      }
    };
    const dismissAway = () => dispatch({ t: "set", fn: (s) => ({ ...s, away: null }) });
    const tryExample: Ctx["tryExample"] = async () => {
      const { pid } = active();
      try {
        const r = await api<{ sent: boolean }>(`/projects/${encodeURIComponent(pid)}/example-signal`, { method: "POST" });
        toast(r.sent ? "Example signal sent. Relay will start a chat about it in a moment." : "Today's three suggestions have already gone out, so the example is waiting for tomorrow.");
      } catch (e) {
        failed(e, "Couldn't send the example signal.");
      }
    };

    /**
     * Live news from the server: a chat the agent started or wrote in, or a calendar change from a
     * background job. A dropped connection is retried by the browser; each reconnect reloads the list.
     */
    const feed: { source: EventSource | null; tries: number } = { source: null, tries: 0 };
    const seen = new Set<string>();
    const listen = () => {
      if (feed.source || typeof EventSource === "undefined") return;
      const source = new EventSource("/api/events");
      feed.source = source;
      // A reconnect may follow a server restart: the open chat picks up a run the server carried on.
      const loadOpen = () => {
        const { pid, cid } = active();
        if (pid && cid) void load(pid, cid);
      };
      source.onopen = () => {
        feed.tries = 0;
        void refresh().then(loadOpen).catch(() => {});
      };
      // The browser retries a dropped connection, but gives up for good after an error answer (the API
      // was down, e.g. restarting). Then try again here, waiting longer each time, up to 30 s.
      source.onerror = () => {
        if (source.readyState !== EventSource.CLOSED) return;
        feed.source = null;
        feed.tries++;
        setTimeout(listen, Math.min(1_000 * 2 ** feed.tries, 30_000));
      };
      source.onmessage = (m) => {
        let e: WorkspaceEvent;
        try {
          e = JSON.parse(m.data) as WorkspaceEvent;
        } catch {
          return;
        }
        void refresh()
          .then(() => {
            if (e.type !== "thread") return;
            if (e.startedBy === "agent" && !seen.has(e.threadId)) {
              seen.add(e.threadId);
              toast(`New message from your agent: ${e.title}`);
            }
            // The open chat follows along at once.
            loadOpen();
          })
          .catch(() => {});
      };
    };

    /**
     * Start: who is signed in, their workspace, linked accounts, and any project onboarding handed
     * over. Signed out goes to the sign-in page; an empty workspace goes to onboarding.
     */
    const start = async () => {
      let me: Me;
      try {
        me = await api<Me>("/auth/me");
      } catch {
        router.replace("/signin");
        return;
      }
      dispatch({ t: "set", fn: (s) => ({ ...s, me }) });
      // Times the user gives and reads are in the browser's time zone; the server keeps it for background work.
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && tz !== me.workspace.timezone)
        api<Me>("/auth/timezone", { method: "PUT", json: { timezone: tz } })
          .then((m) => dispatch({ t: "set", fn: (s) => ({ ...s, me: m }) }))
          .catch(() => {});
      socialStatus()
        .then((social) => dispatch({ t: "set", fn: (s) => ({ ...s, social }) }))
        .catch(() => dispatch({ t: "set", fn: (s) => ({ ...s, social: { available: { facebook: false, instagram: false, tiktok: false }, canPublish: { facebook: false, instagram: false, tiktok: false }, testMode: false, accounts: {} } }) }));

      let projects = await refresh();
      const fromAgent = projects.flatMap((p) => p.chats.filter((c) => c.startedBy === "agent" && c.unread));
      if (fromAgent.length) dispatch({ t: "set", fn: (s) => ({ ...s, away: { count: fromAgent.length, titles: fromAgent.map((c) => c.title) } }) });
      listen();
      const handoff = takeHandoff();
      if (handoff) {
        const view = await api<ProjectView>("/projects", { method: "POST", json: { name: handoff.name, url: handoff.url, profile: handoff.profile, goals: handoff.goals, connected: handoff.connected } });
        addProject(view);
        projects = [...projects, projectFrom(view)];
      } else if (!projects.length) {
        if (!skippedOnboarding()) {
          dispatch({ t: "set", fn: (s) => ({ ...s, needsOnboarding: true }) });
          return;
        }
        // Skipped onboarding with nothing yet: a blank project to start from.
        addProject(await api<ProjectView>("/projects", { method: "POST", json: { name: "My product" } }));
      }
      const old = oldProjects();
      if (old.length) dispatch({ t: "set", fn: (s) => ({ ...s, importOffer: old.length }) });
      const { pid, cid } = active();
      if (pid) await load(pid, cid);
    };

    return { start, dismissToast, notify: toast, exportWorkspace, importWorkspace, answerImport, send, retry, stop, connect, disconnect, approve, focus, newChat, openChat, deleteChat, newProject, openProject, signOut, openStudio, updatePost, addPost, removePost, editCalendar, actOnPost, updateCopy, removeCopy, answerSuggestion, dismissAway, tryExample };
  }, [router, dispatch]);

  const started = useRef(false);
  useEffect(() => {
    // Once per page: React runs effects twice in development, and start creates projects.
    if (!started.current) {
      started.current = true;
      void api_.start().catch((e) => {
        if (!(e instanceof AgentError && e.code === "unauthorized")) dispatch({ t: "set", fn: (s) => ({ ...s, hydrated: true, toast: { id: Date.now(), text: e instanceof AgentError ? e.message : "Couldn't load your workspace." } }) });
      });
    }
    // A request that finds the session gone sends the user to sign in again.
    const onSignedOut = () => router.replace("/signin");
    window.addEventListener(SIGNED_OUT, onSignedOut);
    return () => window.removeEventListener(SIGNED_OUT, onSignedOut);
  }, [api_, router, dispatch]);

  const value = useMemo<Ctx>(() => {
    const project = state.projects.find((p) => p.id === state.activeProject) ?? state.projects[0] ?? PLACEHOLDER;
    const chat = project.chats.find((c) => c.id === project.activeChat) ?? project.chats[0] ?? PLACEHOLDER.chats[0];
    const linked = state.social?.accounts;
    const connected = linked ? project.connected.filter((p) => !!linked[p]) : project.connected;
    return { state, project, chat, connected, ...api_ };
  }, [state, api_]);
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
  if (p === "tiktok" && social?.accounts.tiktok) return social.accounts.tiktok.name;
  return PLATFORM_META[p].name;
}
