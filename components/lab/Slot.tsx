"use client";

import { useEffect, type ComponentType } from "react";
import { cn } from "@/lib/cn";
import { useLab } from "./VariantProvider";
import { SLOTS, type SlotId } from "./slots";

/**
 * One variant point. Renders the picked variant; while the Design Lab is open
 * it outlines itself and its tag jumps the lab to this slot.
 */
export function Slot<P extends object>({
  id,
  variants,
  props,
  className,
  bare,
}: {
  id: SlotId;
  variants: ComponentType<P>[];
  props: P;
  className?: string;
  /** Don't wrap (for slots inside React Flow nodes / SVG). Registers only. */
  bare?: boolean;
}) {
  const { picks, open, focused, setFocused, setOpen, register } = useLab();
  useEffect(() => register(id), [id, register]);
  const V = variants[picks[id] % variants.length];
  if (bare) return <V key={picks[id]} {...props} />;
  return (
    <div
      className={cn(
        "relative rounded-[inherit] transition-[outline-color,outline-offset] duration-200",
        open && "outline-1 outline-dashed outline-offset-4",
        open && (focused === id ? "outline-accent" : "outline-accent/30"),
        className,
      )}
    >
      {open && (
        <button
          onClick={() => {
            setFocused(id);
            setOpen(true);
          }}
          className={cn(
            "absolute -top-3 left-3 z-20 flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] tracking-tight shadow-soft",
            focused === id ? "bg-accent text-white" : "bg-white text-accent ring-1 ring-accent/30",
          )}
        >
          {SLOTS[id].label}
          <span className="opacity-60">· {SLOTS[id].variants[picks[id]]}</span>
        </button>
      )}
      <V key={picks[id]} {...props} />
    </div>
  );
}
