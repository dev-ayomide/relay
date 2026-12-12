"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Paperclip, Square, Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { useStore, suggestionsFor, STARTERS } from "@/lib/store";
import { AgentError, uploadAsset, uploadLimits, uploadMedia, uploadSource } from "@/lib/client/agent-transport";
import { IMAGE_MAX_BYTES, IMAGE_TYPES, SOURCE_MAX_BYTES } from "@relay/shared/uploads";
import { ACTION_META } from "@/components/icons/actions";
import { Message } from "./Message";
import { RelayMark } from "@/components/icons/brands";
import { ConnectRow } from "@/components/accounts/Accounts";
import { PRODUCT } from "@/lib/brand";

export function Messages({ className, compact }: { className?: string; compact?: boolean }) {
  const { chat } = useStore();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [chat.messages.length, chat.id]);
  // follow content that grows inside messages (thinking traces, tool progress)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 260) el.scrollTop = el.scrollHeight;
    });
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);

  return (
    // overflow-x-hidden + min-w-0 children: a wide card scrolls inside itself, never the whole thread.
    <div ref={box} className={cn("thin-scroll overflow-x-hidden overflow-y-auto", className)}>
      <div className={cn("mx-auto flex max-w-[760px] min-w-0 flex-col gap-5 [&>*]:min-w-0", compact ? "px-4 py-4" : "px-6 py-6")}>
        {chat.suggestion && <SuggestionBar />}
        {chat.messages.map((m) => <Message key={m.id} m={m} />)}
      </div>
    </div>
  );
}

/** Top of a chat Relay started on its own: why, and a way to put it away. Approve and edit are on the draft itself. */
function SuggestionBar() {
  const { chat, answerSuggestion } = useStore();
  const s = chat.suggestion!;
  const open = s.status === "preparing" || s.status === "sent";
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-white/70 px-3.5 py-2.5 text-[12.5px] text-ink-2">
      <RelayMark size={16} className="shrink-0" />
      <span className="font-medium text-ink">Relay started this chat</span>
      {s.example && <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-800">Example</span>}
      <span className="text-muted">
        {s.status === "preparing" ? "· preparing a draft…" : s.status === "dismissed" ? "· put away" : s.status === "done" ? "· done" : s.status === "failed" ? "· couldn't finish" : ""}
      </span>
      {open && (
        <span className="ml-auto flex gap-1.5">
          <button onClick={() => void answerSuggestion(s.id, "dismissed")} className="h-7 rounded-lg px-2.5 text-[12px] text-ink-2 ring-1 ring-line hover:bg-black/[0.035]">
            Not now
          </button>
          <button onClick={() => void answerSuggestion(s.id, "done")} className="h-7 rounded-lg px-2.5 text-[12px] text-ink-2 ring-1 ring-line hover:bg-black/[0.035]">
            Done
          </button>
        </span>
      )}
    </div>
  );
}

/** First thing a person sees in a new chat: the agent, centred, with accounts to link right above the box. */
export function FirstRun() {
  const { project, send } = useStore();
  return (
    <div className="relative flex h-full flex-col items-center justify-center px-6">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} className="relative w-full max-w-[680px]">
        <div className="mb-5 flex justify-center">
          <RelayMark size={44} />
        </div>
        <h1 className="text-center font-serif text-[34px] leading-[1.02] tracking-tight sm:text-[44px]">
          What should <span className="italic">{project.name}</span>
          <br />
          <span className="text-muted">be known for?</span>
        </h1>
        <p className="mx-auto mt-3 max-w-[460px] text-center text-[14px] text-muted">
          {project.profile ? "I’ve read " : "I’ll start by reading "}
          <span className="text-ink">{project.url}</span>. Ask me anything — research, plans, videos, posting. Link the accounts I can post to:
        </p>
        <ConnectRow className="mt-6 mb-3" />
        <Composer floating big />
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {STARTERS.map(({ action, text }, i) => {
            const I = ACTION_META[action].icon;
            return (
            <motion.button
              key={text}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25 + i * 0.05 }}
              onClick={() => send(text)}
              className="group flex items-center gap-2.5 rounded-2xl bg-white/70 px-3 py-2.5 text-left ring-1 ring-line backdrop-blur transition-all hover:bg-white hover:shadow-soft"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-surface ring-1 ring-line transition-colors group-hover:bg-ink group-hover:text-white"><I className="size-3.5" /></span>
              <span className="text-[13px] text-ink-2">{text}</span>
            </motion.button>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
}


export function Composer({ className, floating, big }: { className?: string; floating?: boolean; big?: boolean }) {
  const { chat, send, stop } = useStore();
  const [text, setText] = useState("");
  const { input: fileInput, uploading, pick } = useAttach();
  const busy = chat.busy;
  const chips = big ? [] : suggestionsFor(chat);

  const submit = () => {
    if (!text.trim() || busy) return;
    send(text.trim());
    setText("");
  };

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <AnimatePresence initial={false}>
        {!busy && chips.length > 0 && chat.messages.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            // Scrolls sideways when the chips don't fit; the right edge fades instead of cutting a word.
            className="scrollbar-none flex gap-1.5 overflow-x-auto pr-6 [mask-image:linear-gradient(to_right,black_calc(100%-28px),transparent)]"
            aria-label="Suggestions"
          >
            {chips.map(({ text, action }) => {
              const I = ACTION_META[action].icon;
              return (
                <button key={text} onClick={() => send(text)} className="group flex h-7 shrink-0 items-center gap-1.5 rounded-full bg-white pr-3 pl-2 text-[12px] text-ink-2 ring-1 ring-line transition-colors hover:bg-surface hover:text-ink">
                  <I className="size-3.5 text-faint transition-colors group-hover:text-ink" strokeWidth={1.75} aria-hidden />
                  {text}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
      <div className={cn("relative rounded-[22px] bg-white ring-1 transition-shadow focus-within:ring-line-2", floating ? "shadow-float ring-black/[0.07]" : "shadow-soft ring-line")}>
        {busy && (
          <div className="pointer-events-none absolute -inset-px -z-10 overflow-hidden rounded-[23px] opacity-50">
            <span className="agent-gradient animate-spin-slow absolute top-1/2 left-1/2 aspect-square w-[150%] -translate-x-1/2 -translate-y-1/2 [animation-duration:4s]" />
          </div>
        )}
        <div className="rounded-[22px] bg-white">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={big ? 2 : 1}
            placeholder={busy ? `${PRODUCT} is working — stop it, or wait to ask the next thing…` : "Ask anything — research, plan, make, post, review…"}
            className={cn("block max-h-40 w-full resize-none bg-transparent px-4 pt-3.5 pb-1 outline-none placeholder:text-faint", big ? "min-h-[64px] text-[15px]" : "min-h-[48px] text-[14px]")}
          />
          <div className="flex items-center gap-1 px-2 pb-2">
            <input ref={fileInput} type="file" accept="video/mp4,video/quicktime,image/jpeg,image/png,image/webp,application/pdf,text/plain,text/markdown,.md,.txt,.pdf" hidden onChange={(e) => pick(e, text.trim())} />
            <button
              onClick={() => !busy && !uploading && fileInput.current?.click()}
              disabled={busy || uploading}
              title="Attach a video to review, a screenshot or photo for your posts, or a PDF or text file to read"
              className="flex h-8 items-center gap-1.5 rounded-full px-2 text-[12px] text-muted transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-60"
              aria-label="Attach a video or picture"
            >
              {uploading ? <><Loader2 className="size-4 animate-spin" />Uploading…</> : <Paperclip className="size-4" />}
            </button>
            <div className="ml-auto flex items-center gap-1">
              {busy ? (
                <button onClick={stop} className="grid size-8 place-items-center rounded-full bg-ink text-white" aria-label="Stop"><Square className="size-3 fill-current" /></button>
              ) : (
                <button onClick={submit} disabled={!text.trim()} className="grid size-8 place-items-center rounded-full bg-ink text-white transition-opacity disabled:opacity-25" aria-label="Send">
                  <ArrowUp className="size-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

/** How long a local video is, read from its metadata (no upload needed). */
function videoLength(file: File): Promise<string> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    const done = (s: number) => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "?");
    };
    v.preload = "metadata";
    v.onloadedmetadata = () => done(v.duration);
    v.onerror = () => done(NaN);
    v.src = url;
  });
}

/**
 * Attach a video (uploaded for review) or a picture (added to the project's assets), then send it
 * with whatever's typed, or a default ask.
 */
function useAttach() {
  const { send, notify, state } = useStore();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const pick = async (e: React.ChangeEvent<HTMLInputElement>, typed: string) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // picking the same file again should still trigger
    if (!file) return;
    const picture = IMAGE_TYPES.includes(file.type);
    // Browsers often give Markdown no type, so the extension decides.
    const doc = /\.(pdf|md|txt)$/i.test(file.name);
    if (!picture && !doc && !/^video\/(mp4|quicktime)$/.test(file.type)) return notify("Attach an MP4 or MOV video, a JPEG, PNG or WebP picture, or a PDF, Markdown or text file.");
    setUploading(true);
    try {
      if (doc) {
        const limits = await uploadLimits();
        if (!limits.direct) return notify("Files can't be read on this server: media storage isn't set up. Paste the text instead.");
        if (file.size > SOURCE_MAX_BYTES) return notify(`That file is ${mb(file.size)}; the limit is ${mb(SOURCE_MAX_BYTES)}.`);
        const up = await uploadSource(file);
        send(typed || "Read this and tell me what's worth posting about.", { name: up.name, size: mb(file.size), duration: "", sourceUrl: up.sourceUrl, file: true });
        return;
      }
      if (picture) {
        const limits = await uploadLimits();
        if (!limits.direct) return notify("Pictures can't be added on this server: media storage isn't set up.");
        if (file.size > IMAGE_MAX_BYTES) return notify(`That picture is ${mb(file.size)}; the limit is ${mb(IMAGE_MAX_BYTES)}.`);
        const asset = await uploadAsset(file, state.activeProject);
        send(typed || "I added this picture. Use it in my next post.", { name: file.name, size: mb(file.size), duration: "", imageUrl: asset.url, assetId: asset.id, title: asset.title });
        return;
      }
      const limits = await uploadLimits();
      if (file.size > limits.maxBytes) return notify(`That video is ${mb(file.size)}; the limit here is ${mb(limits.maxBytes)}. Try a shorter or lighter export.`);
      const [duration, uploaded] = await Promise.all([videoLength(file), uploadMedia(file, limits.direct)]);
      send(typed || "Can you review this video before I post it?", { name: uploaded.name, size: mb(file.size), duration, fileId: uploaded.fileId, videoUrl: uploaded.videoUrl });
    } catch (err) {
      notify(err instanceof AgentError ? err.message : "Couldn't upload that file.");
    } finally {
      setUploading(false);
    }
  };
  return { input, uploading, pick };
}
