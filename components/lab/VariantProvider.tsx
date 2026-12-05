"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { SLOTS, SLOT_IDS, type SlotId } from "./slots";

type Picks = Record<SlotId, number>;
export type Preset = { name: string; picks: Picks };

const DEFAULT: Picks = Object.fromEntries(SLOT_IDS.map((id) => [id, 0])) as Picks;
const KEY = "relay.lab.picks";
const PRESETS_KEY = "relay.lab.presets";

type Ctx = {
  picks: Picks;
  set: (id: SlotId, i: number) => void;
  step: (id: SlotId, d: 1 | -1) => void;
  shuffle: () => void;
  reset: () => void;
  applyPicks: (p: Picks) => void;
  open: boolean;
  setOpen: (v: boolean | ((v: boolean) => boolean)) => void;
  focused: SlotId;
  setFocused: (id: SlotId) => void;
  mounted: Partial<Record<SlotId, number>>;
  register: (id: SlotId) => () => void;
  presets: Preset[];
  savePreset: (name: string) => void;
  deletePreset: (name: string) => void;
};

const VariantCtx = createContext<Ctx | null>(null);

export function VariantProvider({ children }: { children: ReactNode }) {
  const [picks, setPicks] = useState<Picks>(DEFAULT);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState<SlotId>("layout");
  const [mounted, setMounted] = useState<Partial<Record<SlotId, number>>>({});
  const [presets, setPresets] = useState<Preset[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(KEY) ?? "null");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate from storage once
      if (p) setPicks({ ...DEFAULT, ...p });
      setPresets(JSON.parse(localStorage.getItem(PRESETS_KEY) ?? "[]"));
    } catch {}
    setReady(true);
  }, []);

  useEffect(() => {
    if (ready) localStorage.setItem(KEY, JSON.stringify(picks));
  }, [picks, ready]);

  const set = useCallback((id: SlotId, i: number) => {
    const n = SLOTS[id].variants.length;
    setPicks((p) => ({ ...p, [id]: ((i % n) + n) % n }));
    setFocused(id);
  }, []);
  const step = useCallback((id: SlotId, d: 1 | -1) => {
    const n = SLOTS[id].variants.length;
    setPicks((p) => ({ ...p, [id]: (p[id] + d + n) % n }));
    setFocused(id);
  }, []);
  const shuffle = useCallback(() => {
    setPicks(Object.fromEntries(SLOT_IDS.map((id) => [id, Math.floor(Math.random() * SLOTS[id].variants.length)])) as Picks);
  }, []);
  const reset = useCallback(() => setPicks(DEFAULT), []);
  const applyPicks = useCallback((p: Picks) => setPicks({ ...DEFAULT, ...p }), []);

  const register = useCallback((id: SlotId) => {
    setMounted((m) => ({ ...m, [id]: (m[id] ?? 0) + 1 }));
    return () => setMounted((m) => ({ ...m, [id]: Math.max(0, (m[id] ?? 1) - 1) }));
  }, []);

  const persistPresets = (next: Preset[]) => {
    setPresets(next);
    localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
  };
  const savePreset = (name: string) => persistPresets([...presets.filter((p) => p.name !== name), { name, picks }]);
  const deletePreset = (name: string) => persistPresets(presets.filter((p) => p.name !== name));

  // Keyboard: ⌘. toggles the lab, [ and ] cycle the focused slot.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && e.key === ".") {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (typing) return;
      if (e.key === "]") step(focused, 1);
      if (e.key === "[") step(focused, -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focused, step]);

  const value = useMemo<Ctx>(
    () => ({ picks, set, step, shuffle, reset, applyPicks, open, setOpen, focused, setFocused, mounted, register, presets, savePreset, deletePreset }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [picks, open, focused, mounted, presets],
  );
  return <VariantCtx.Provider value={value}>{children}</VariantCtx.Provider>;
}

export function useLab() {
  const c = useContext(VariantCtx);
  if (!c) throw new Error("useLab outside VariantProvider");
  return c;
}

export function useVariant(id: SlotId) {
  return useLab().picks[id];
}
