"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Paperclip, Square, Sparkles, ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { useStore, suggestionsFor, STARTERS } from "@/lib/store";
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
        {chat.messages.map((m) => <Message key={m.id} m={m} />)}
      </div>
    </div>
  );
}

/** First thing a person sees in a new chat: the agent, centred, with accounts to link right above the box. */
export function FirstRun() {
  const { project, send } = useStore();
  return (
    <div className="relative flex h-full flex-col items-center justify-center px-6">
      <div className="pointer-events-none absolute top-[12%] left-1/2 h-[340px] w-[720px] -translate-x-1/2 rounded-full opacity-[0.16] blur-3xl" style={{ background: "conic-gradient(from 180deg, #5B5BF6, #F25CA2, #FFB547, #5B5BF6)" }} />
      <div className="pointer-events-none absolute inset-0 [background-image:radial-gradient(#E6E6E2_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} className="relative w-full max-w-[680px]">
        <div className="mb-5 flex justify-center">
          <div className="relative grid size-14 place-items-center">
            <span className="agent-gradient animate-spin-slow absolute inset-0 rounded-full opacity-40 blur-lg" />
            <RelayMark size={44} className="relative" />
          </div>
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

const MODELS = ["Auto", "Veo 3", "Kling 2.1", "Runway Gen‑4"];

export function Composer({ className, floating, big }: { className?: string; floating?: boolean; big?: boolean }) {
  const { chat, send, stop } = useStore();
  const [text, setText] = useState("");
  const [model, setModel] = useState(0);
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
          <div className="pointer-events-none absolute -inset-px -z-10 overflow-hidden rounded-[23px] opacity-60 blur-[2px]">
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
            <button
              onClick={() => !busy && send("Can you review this video before I post it?", { name: "launch-teaser-v3.mp4", size: "18.2 MB", duration: "0:34" })}
              title="Attach a video for review"
              className="grid size-8 place-items-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-ink"
              aria-label="Attach a video"
            >
              <Paperclip className="size-4" />
            </button>
            <button onClick={() => setModel((m) => (m + 1) % MODELS.length)} className="flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] text-muted transition-colors hover:bg-surface-2 hover:text-ink" title="Video model">
              <Sparkles className="size-3.5" />{MODELS[model]}<ChevronDown className="size-3" />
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
