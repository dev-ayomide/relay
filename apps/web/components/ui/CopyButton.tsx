"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/cn";

/** Copies `text`; the icon turns into a check for a moment. Silently does nothing if the clipboard is blocked. */
export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(false), 1200);
    } catch {
      /* clipboard blocked (permissions, insecure context): nothing useful to do */
    }
  };
  return (
    <button onClick={copy} aria-label={label} title={label} className={cn("grid size-6 place-items-center rounded-md text-faint transition-colors hover:bg-surface hover:text-ink", className)}>
      {done ? <Check className="size-3.5 text-mint" /> : <Copy className="size-3.5" />}
    </button>
  );
}
