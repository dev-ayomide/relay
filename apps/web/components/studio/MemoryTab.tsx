"use client";

import { useCallback, useEffect, useState } from "react";
import { Brain, Check, History, Pencil, Plus, Trash2, X } from "lucide-react";
import type { BlockLabel, CoreBlockView, MemoryPanel, MemorySource, MemoryView } from "@relay/shared/memory";
import { cn } from "@/lib/cn";
import { MEMORY_CHANGED } from "./memory-events";
import { useStore } from "@/lib/store";
import { AgentError, api } from "@/lib/client/agent-transport";


const BLOCK_TITLE: Record<BlockLabel, string> = { brand: "Brand", voice: "Voice", goals: "Goals", rules: "Rules" };
const BLOCK_HINT: Record<BlockLabel, string> = {
  brand: "What the product is and who it's for.",
  voice: "How posts should sound.",
  goals: "What the posting is for.",
  rules: "One per line. Relay follows these in everything it writes.",
};
const SOURCE: Record<MemorySource | "derived", string> = { user: "from you", system: "from Relay's records", agent: "inferred by Relay", site: "from your site", external: "from outside", derived: "from your brand profile" };
const OP: Record<string, string> = { add: "Remembered", update: "Updated", supersede: "Replaced", forget: "Forgot", recall: "Recalled", edit_block: "You edited a block" };

const when = (iso: string) => new Date(iso).toLocaleDateString([], { day: "numeric", month: "short" });

/**
 * Memory: what Relay knows about this brand, where each piece came from, and the controls to change
 * it. Pinned blocks are in every prompt; facts are matched to each request; nothing is deleted,
 * only replaced or forgotten, so the history below stays.
 */
export function MemoryTab() {
  const { project, chat } = useStore();
  const [data, setData] = useState<MemoryPanel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const path = `/projects/${project.id}/memory`;

  // `tick` asks for a reload: when the agent changes memory, and after a reply, since facts are
  // read from it in the background a few seconds later.
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let live = true;
    api<MemoryPanel>(path).then(
      (d) => {
        if (!live) return;
        setData(d);
        setError(null);
      },
      (e) => live && setError(e instanceof AgentError ? e.message : "Memory couldn't be loaded."),
    );
    return () => {
      live = false;
    };
  }, [path, tick]);
  useEffect(() => {
    window.addEventListener(MEMORY_CHANGED, reload);
    return () => window.removeEventListener(MEMORY_CHANGED, reload);
  }, [reload]);
  const [wasBusy, setWasBusy] = useState(chat.busy);
  const [settled, setSettled] = useState(0);
  if (wasBusy !== chat.busy) {
    setWasBusy(chat.busy);
    if (!chat.busy) {
      setSettled((n) => n + 1);
      reload();
    }
  }
  useEffect(() => {
    if (!settled) return;
    const t = setTimeout(reload, 8_000);
    return () => clearTimeout(t);
  }, [settled, reload]);

  const act = async (fn: () => Promise<MemoryPanel>) => {
    try {
      setData(await fn());
      setError(null);
    } catch (e) {
      setError(e instanceof AgentError ? e.message : "That didn't save. Try again.");
    }
  };

  if (!data) return <div className="p-6 text-center text-[12.5px] text-muted">{error ?? "Loading memory…"}</div>;
  const facts = data.current.filter((m) => m.kind !== "lesson");
  const lessons = data.current.filter((m) => m.kind === "lesson");

  return (
    <div className="space-y-4 p-3">
      {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-[12px] text-danger">{error}</p>}

      <Section title="Pinned" sub="In every prompt. Only you can change these.">
        {data.blocks.map((b) => (
          <Block key={b.label} block={b} onSave={(text) => act(() => api(`${path}/blocks/${b.label}`, { method: "PUT", json: { text } }))} />
        ))}
      </Section>

      <Section title="What Relay knows" sub="Matched to each request. Tell Relay in chat, or add one here.">
        <AddFact onAdd={(text) => act(() => api(path, { method: "POST", json: { text, kind: "fact" } }))} />
        {facts.length === 0 && <p className="px-2 py-3 text-center text-[12px] text-muted">Nothing yet. Try telling Relay when you like to post.</p>}
        {facts.map((m) => (
          <Fact key={m.id} m={m} onEdit={(text) => act(() => api(`${path}/${m.id}`, { method: "PATCH", json: { text } }))} onForget={() => act(() => api(`${path}/${m.id}`, { method: "DELETE" }))} />
        ))}
      </Section>

      {lessons.length > 0 && (
        <Section title="Playbook" sub="Lessons from your results, with the posts behind them.">
          {lessons.map((m) => (
            <Fact key={m.id} m={m} onForget={() => act(() => api(`${path}/${m.id}`, { method: "DELETE" }))} />
          ))}
        </Section>
      )}

      {(data.past.length > 0 || data.events.length > 0) && (
        <details className="group rounded-2xl bg-surface p-2">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-1.5 py-1 text-[12px] font-medium text-ink-2">
            <History className="size-3.5" />
            History
            <span className="ml-auto text-[11px] font-normal text-muted">{data.past.length} earlier · {data.events.length} changes</span>
          </summary>
          <div className="mt-1.5 space-y-1">
            {data.past.map((m) => (
              <div key={m.id} className="rounded-xl bg-white px-2.5 py-1.5 text-[12px] ring-1 ring-black/5">
                <div className="text-muted line-through">{m.text}</div>
                <div className="mt-0.5 text-[10.5px] text-faint">
                  {m.supersededBy ? "Replaced" : "Forgotten"} {m.invalidAt ? when(m.invalidAt) : ""} · said {when(m.validFrom)}
                </div>
              </div>
            ))}
            <ul className="space-y-0.5 px-1.5 pt-1">
              {data.events.map((e) => (
                <li key={e.id} className="flex gap-2 text-[11px] text-muted">
                  <span className="shrink-0 tabular-nums text-faint">{when(e.at)}</span>
                  <span className="min-w-0 truncate">
                    <span className="font-medium text-ink-2">{OP[e.op] ?? e.op}</span> {e.text && `“${e.text}”`}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </details>
      )}
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-surface p-2">
      <div className="px-1.5 pb-1.5">
        <div className="text-[12.5px] font-medium text-ink">{title}</div>
        <div className="text-[11px] text-muted">{sub}</div>
      </div>
      <div className="space-y-1">{children}</div>
    </section>
  );
}

function Block({ block, onSave }: { block: CoreBlockView; onSave: (text: string) => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  return (
    <div className="rounded-xl bg-white p-2 shadow-soft ring-1 ring-black/5">
      <div className="flex items-center gap-1.5 text-[11.5px]">
        <span className="font-medium text-ink">{BLOCK_TITLE[block.label]}</span>
        <span className="text-faint">· {block.source === "derived" && !block.text ? "not set yet" : SOURCE[block.source]}{block.version > 1 ? ` · v${block.version}` : ""}</span>
        {!editing && (
          <button onClick={() => setDraft(block.text)} aria-label={`Edit ${BLOCK_TITLE[block.label]}`} className="ml-auto grid size-6 place-items-center rounded-md text-faint hover:bg-surface hover:text-ink">
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
      {editing ? (
        <div className="mt-1">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value.slice(0, block.limit))}
            rows={Math.min(8, Math.max(3, draft.split("\n").length + 1))}
            placeholder={BLOCK_HINT[block.label]}
            aria-label={BLOCK_TITLE[block.label]}
            className="block w-full resize-none rounded-lg bg-surface px-2 py-1.5 text-[12.5px] leading-snug outline-none focus:ring-2 focus:ring-accent/30"
          />
          <div className="mt-1 flex items-center gap-1">
            <span className="text-[10.5px] text-faint tabular-nums">
              {draft.length}/{block.limit}
            </span>
            <button onClick={() => setDraft(null)} className="ml-auto h-7 rounded-full px-3 text-[12px] text-muted hover:bg-surface">Cancel</button>
            <button onClick={() => void onSave(draft.trim()).then(() => setDraft(null))} className="h-7 rounded-full bg-ink px-3 text-[12px] font-medium text-white">Save</button>
          </div>
        </div>
      ) : block.text ? (
        <p className="mt-0.5 text-[12.5px] leading-snug whitespace-pre-line text-ink-2">{block.text}</p>
      ) : (
        <p className="mt-0.5 text-[12px] text-faint">{BLOCK_HINT[block.label]}</p>
      )}
    </div>
  );
}

function Fact({ m, onEdit, onForget }: { m: MemoryView; onEdit?: (text: string) => Promise<void>; onForget: () => Promise<void> }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="group rounded-xl bg-white px-2.5 py-1.5 shadow-soft ring-1 ring-black/5">
      {draft !== null ? (
        <div className="flex items-center gap-1">
          <input value={draft} onChange={(e) => setDraft(e.target.value.slice(0, 500))} aria-label="Memory" autoFocus className="min-w-0 flex-1 rounded-md bg-surface px-1.5 py-1 text-[12.5px] outline-none" />
          <button onClick={() => setDraft(null)} aria-label="Cancel" className="grid size-6 place-items-center rounded-md text-faint hover:bg-surface"><X className="size-3.5" /></button>
          <button onClick={() => void onEdit?.(draft.trim()).then(() => setDraft(null))} aria-label="Save" className="grid size-6 place-items-center rounded-md text-mint hover:bg-surface"><Check className="size-3.5" /></button>
        </div>
      ) : (
        <div className="flex items-start gap-1">
          <p className="min-w-0 flex-1 text-[12.5px] leading-snug">{m.text}</p>
          <div className="flex shrink-0 opacity-60 transition-opacity group-hover:opacity-100">
            {onEdit && (
              <button onClick={() => setDraft(m.text)} aria-label="Edit memory" className="grid size-6 place-items-center rounded-md text-faint hover:bg-surface hover:text-ink"><Pencil className="size-3.5" /></button>
            )}
            <button onClick={() => void onForget()} aria-label="Forget" title="Forget" className="grid size-6 place-items-center rounded-md text-faint hover:bg-surface hover:text-danger"><Trash2 className="size-3.5" /></button>
          </div>
        </div>
      )}
      <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-faint">
        <span className={cn("rounded-full px-1.5 capitalize", m.kind === "constraint" ? "bg-danger/10 text-danger" : "bg-surface-2 text-muted")}>{m.kind}</span>
        <span>{SOURCE[m.source]} · {when(m.validFrom)}</span>
        {m.evidence && (
          <span>
            · {m.evidence.supports} for, {m.evidence.against} against · {Math.round(m.confidence * 100)}%
          </span>
        )}
      </div>
    </div>
  );
}

function AddFact({ onAdd }: { onAdd: (text: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const submit = async () => {
    if (text.trim().length < 3) return;
    await onAdd(text.trim());
    setText("");
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex items-center gap-1 rounded-xl bg-white px-1.5 py-1 ring-1 ring-black/5"
    >
      <Brain className="ml-1 size-3.5 shrink-0 text-faint" />
      <input value={text} onChange={(e) => setText(e.target.value.slice(0, 500))} placeholder="Add something Relay should know" aria-label="New memory" className="min-w-0 flex-1 bg-transparent px-1 py-1 text-[12.5px] outline-none placeholder:text-faint" />
      <button type="submit" disabled={text.trim().length < 3} aria-label="Add" className="grid size-6 place-items-center rounded-md text-ink hover:bg-surface disabled:opacity-30">
        <Plus className="size-3.5" />
      </button>
    </form>
  );
}
