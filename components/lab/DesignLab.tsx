"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, ChevronRight, Shuffle, RotateCcw, Bookmark, X, Trash2, FlaskConical, Command } from "lucide-react";
import { cn } from "@/lib/cn";
import { useLab } from "./VariantProvider";
import { SLOTS, SLOT_IDS, type SlotId } from "./slots";

export function DesignLab() {
  const { picks, step, set, shuffle, reset, open, setOpen, focused, setFocused, mounted, presets, savePreset, deletePreset, applyPicks } = useLab();
  const [tab, setTab] = useState<"slots" | "presets">("slots");
  const [name, setName] = useState("");
  const rows = useRef<Partial<Record<SlotId, HTMLDivElement | null>>>({});

  useEffect(() => {
    if (open) rows.current[focused]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focused, open]);

  const onScreen = SLOT_IDS.filter((id) => (mounted[id] ?? 0) > 0).length;

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[100] flex flex-col items-end gap-2">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: 8, scale: 0.98, filter: "blur(4px)" }}
            transition={{ type: "spring", duration: 0.45, bounce: 0.15 }}
            className="pointer-events-auto w-[340px] origin-bottom-right overflow-hidden rounded-3xl bg-white/95 shadow-float ring-1 ring-black/5 backdrop-blur-xl"
          >
            <div className="flex items-center justify-between px-4 pt-3.5 pb-2">
              <div>
                <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                  <FlaskConical className="size-3.5 text-accent" /> Design lab
                </div>
                <div className="text-[11.5px] text-muted">
                  {onScreen} of {SLOT_IDS.length} slots on this screen · <kbd className="font-mono">[</kbd> <kbd className="font-mono">]</kbd> to cycle
                </div>
              </div>
              <div className="flex items-center gap-1">
                <IconBtn label="Shuffle every slot" onClick={shuffle}><Shuffle className="size-3.5" /></IconBtn>
                <IconBtn label="Reset to first variants" onClick={reset}><RotateCcw className="size-3.5" /></IconBtn>
                <IconBtn label="Close" onClick={() => setOpen(false)}><X className="size-3.5" /></IconBtn>
              </div>
            </div>

            <div className="mx-4 mb-2 flex rounded-full bg-surface-2 p-0.5 text-[12px]">
              {(["slots", "presets"] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)} className={cn("relative flex-1 rounded-full py-1 capitalize", tab === t ? "text-ink" : "text-muted")}>
                  {tab === t && <motion.span layoutId="lab-tab" className="absolute inset-0 rounded-full bg-white shadow-soft" transition={{ type: "spring", bounce: 0.2, duration: 0.4 }} />}
                  <span className="relative">{t}{t === "presets" && presets.length ? ` · ${presets.length}` : ""}</span>
                </button>
              ))}
            </div>

            {tab === "slots" ? (
              <div className="thin-scroll max-h-[min(56vh,480px)] overflow-y-auto px-2 pb-2">
                {SLOT_IDS.map((id) => {
                  const s = SLOTS[id];
                  const n = s.variants.length;
                  const live = (mounted[id] ?? 0) > 0;
                  const isFocus = focused === id;
                  return (
                    <div
                      key={id}
                      ref={(el) => { rows.current[id] = el; }}
                      onClick={() => setFocused(id)}
                      className={cn("group rounded-2xl px-2.5 py-2 transition-colors", isFocus ? "bg-accent-soft/70" : "hover:bg-surface")}
                    >
                      <div className="flex items-center gap-2">
                        <span className={cn("size-1.5 rounded-full", live ? "bg-mint" : "bg-line-2")} title={live ? "On screen" : `Not on screen — lives in ${s.where}`} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12.5px] font-medium">{s.label}</div>
                          <div className="relative h-4 overflow-hidden text-[11.5px] text-muted">
                            <AnimatePresence mode="popLayout" initial={false}>
                              <motion.div
                                key={picks[id]}
                                initial={{ y: 10, opacity: 0, filter: "blur(3px)" }}
                                animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
                                exit={{ y: -10, opacity: 0, filter: "blur(3px)" }}
                                transition={{ duration: 0.22 }}
                              >
                                {String.fromCharCode(65 + picks[id])} · {s.variants[picks[id]]}
                              </motion.div>
                            </AnimatePresence>
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <IconBtn label="Previous" onClick={(e) => { e.stopPropagation(); step(id, -1); }}><ChevronLeft className="size-3.5" /></IconBtn>
                          <IconBtn label="Next" onClick={(e) => { e.stopPropagation(); step(id, 1); }}><ChevronRight className="size-3.5" /></IconBtn>
                        </div>
                      </div>
                      <div className="mt-1.5 flex gap-1 pl-3.5">
                        {Array.from({ length: n }).map((_, i) => (
                          <button
                            key={i}
                            aria-label={s.variants[i]}
                            title={s.variants[i]}
                            onClick={(e) => { e.stopPropagation(); set(id, i); }}
                            className={cn("h-1 flex-1 rounded-full transition-colors", i === picks[id] ? "bg-accent" : "bg-line-2 hover:bg-faint")}
                          />
                        ))}
                      </div>
                      {!live && isFocus && <div className="mt-1.5 pl-3.5 text-[11px] text-faint">Not on screen yet — shows in {s.where}.</div>}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-4 pb-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!name.trim()) return;
                    savePreset(name.trim());
                    setName("");
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Name this combination"
                    className="h-8 flex-1 rounded-full bg-surface-2 px-3 text-[12.5px] outline-none placeholder:text-faint focus:ring-2 focus:ring-accent/30"
                  />
                  <button className="flex h-8 items-center gap-1 rounded-full bg-ink px-3 text-[12px] font-medium text-white"><Bookmark className="size-3" /> Save</button>
                </form>
                <div className="mt-3 space-y-1">
                  {presets.length === 0 && <div className="py-6 text-center text-[12px] text-faint">Saved combinations show up here.</div>}
                  {presets.map((p) => (
                    <div key={p.name} className="group flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-surface">
                      <button onClick={() => applyPicks(p.picks)} className="flex-1 text-left">
                        <div className="text-[12.5px] font-medium">{p.name}</div>
                        <div className="font-mono text-[10.5px] text-muted">{SLOT_IDS.map((id) => String.fromCharCode(65 + p.picks[id])).join("")}</div>
                      </button>
                      <IconBtn label="Delete" onClick={() => deletePreset(p.name)}><Trash2 className="size-3.5" /></IconBtn>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        layout
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "pointer-events-auto flex h-9 items-center gap-2 rounded-full pr-2 pl-3 text-[12.5px] font-medium shadow-float ring-1 transition-colors",
          open ? "bg-ink text-white ring-ink" : "bg-white text-ink ring-black/5 hover:bg-surface",
        )}
      >
        <FlaskConical className={cn("size-3.5", open ? "text-amber" : "text-accent")} />
        Design lab
        <span className="font-mono text-[10.5px] opacity-60">{SLOT_IDS.map((id) => String.fromCharCode(65 + picks[id])).join("")}</span>
        <span className={cn("flex items-center gap-0.5 rounded-full px-1.5 py-0.5 font-mono text-[10px]", open ? "bg-white/15" : "bg-surface-2 text-muted")}>
          <Command className="size-2.5" />.
        </span>
      </motion.button>
    </div>
  );
}

function IconBtn({ children, label, onClick }: { children: React.ReactNode; label: string; onClick: (e: React.MouseEvent) => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-7 place-items-center rounded-full text-muted transition-colors hover:bg-black/5 hover:text-ink">
      {children}
    </button>
  );
}
