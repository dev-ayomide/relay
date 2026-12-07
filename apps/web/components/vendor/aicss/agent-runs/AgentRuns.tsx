"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import s from "./AgentRuns.module.css";
import { Count, TextSwap } from "./TextSwap";

/*
 * Agent Runs: sub-agents working in parallel. One card, one row per agent
 * with its status, its current step and a live timer. Same frame, header,
 * glyphs and motion as the To-do List, so the two sit together in a thread.
 */

export type AgentRunStatus = "queued" | "running" | "done" | "failed" | "stopped";

export type AgentRun = {
  id: string;
  name: string;
  status: AgentRunStatus;
  /** The current step while running; the outcome once done. */
  step?: string;
  /** One line under a failed run. */
  error?: string;
  /** Date.now() when the run started. The timer counts from here. */
  startedAt?: number;
  /** Date.now() when the run ended. Freezes the timer. */
  endedAt?: number;
};

export const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function cx(...names: (string | false | null | undefined)[]) {
  return names.filter(Boolean).join(" ");
}

export function prefersReducedMotion() {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Re-renders every `every` ms while `on`, and returns Date.now(). */
export function useNow(on: boolean, every = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [on, every]);
  return now;
}

/** 12s, 1m 04s. */
export function formatElapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total}s`;
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, "0")}s`;
}

export function isActive(status: AgentRunStatus) {
  return status === "running" || status === "queued";
}

export function elapsedOf(run: AgentRun, now: number) {
  if (run.startedAt === undefined) return 0;
  return (run.endedAt ?? now) - run.startedAt;
}

/** Wall time from the first start to the last end. */
export function totalOf(runs: AgentRun[], now: number) {
  const starts = runs.map((r) => r.startedAt).filter((t): t is number => t !== undefined);
  if (!starts.length) return 0;
  const ends = runs.map((r) => r.endedAt ?? now);
  return Math.max(...ends) - Math.min(...starts);
}

/* ------------------------------------------------------------------ */
/* Glyphs                                                              */
/* ------------------------------------------------------------------ */

/**
 * One 16px glyph per status. Running (and queued), a tiny AI Bot in its
 * round body whose eyes glance around the work. Once it ends, the bot
 * blurs away into a plain mark: the To-do List's circled check, a red alert or a grey stop.
 */
export function AgentRunGlyph({ status }: { status: AgentRunStatus }) {
  const grad = `ar-bot-${useId().replace(/:/g, "")}`;
  return (
    <span className={s.indicator} data-status={status} aria-hidden>
      <svg className={s.bot} viewBox="-14.5 -14.5 29 29" width="16" height="16">
        <defs>
          <radialGradient id={grad} gradientUnits="userSpaceOnUse" cx="-4.8" cy="-6.4" r="24">
            <stop offset="0" className={s.botStop1} />
            <stop offset="1" className={s.botStop2} />
          </radialGradient>
        </defs>
        <circle className={s.botBrand} r="13" fill={`url(#${grad})`} />
        <g className={s.botEyes}>
          <g className={s.botLook}>
            <rect x="-4.6" y="-5.6" width="2.8" height="6" rx="1.4" />
            <rect x="1.8" y="-5.6" width="2.8" height="6" rx="1.4" />
          </g>
        </g>
        {/* Same circled check as the To-do List done state, scaled to this 29-unit box. */}
        <path className={s.botMark} data-mark="done" strokeWidth="1.93" d="M-3.625 0.906-0.906 3.625 3.625-2.719M10.875 0a10.875 10.875 0 1 1-21.75 0 10.875 10.875 0 0 1 21.75 0Z" />
        <g className={s.botMark} data-mark="failed">
          <circle r="11" />
          <path d="M0 -5.6V0.8M0 5.2V5.3" />
        </g>
        <rect className={s.botMark} data-mark="stopped" x="-4.6" y="-4.6" width="9.2" height="9.2" rx="2" />
      </svg>
    </span>
  );
}

/** Parallel lines out of one point: runs that fan out. */
function FanGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="14" height="14" aria-hidden>
      <path
        d="M3 12h5m0 0c2.5 0 3-6.5 6-6.5h7M8 12h13M8 12c2.5 0 3 6.5 6 6.5h7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** The done mark: the To-do List's circled check. */
function PlainCheck({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" aria-hidden>
      <path d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Swap for one-line text that ellipsizes                              */
/* ------------------------------------------------------------------ */

const SWAP_MS = 340;

/**
 * Same motion as the shared TextSwap (4px blur, out 200ms, in 280ms after
 * 60ms), in one grid cell. Kept local only because the step must ellipsize
 * inside its column, and TextSwap holds its natural width.
 */
export function LineSwap({ swapKey, children, className }: { swapKey: string; children: ReactNode; className?: string }) {
  const [out, setOut] = useState<{ key: string; node: ReactNode; n: number } | null>(null);
  const [n, setN] = useState(0);
  const last = useRef({ key: swapKey, node: children });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useIsoLayoutEffect(() => {
    if (last.current.key !== swapKey) {
      const next = n + 1;
      setOut({ ...last.current, n: next });
      setN(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setOut(null), SWAP_MS);
    }
    last.current = { key: swapKey, node: children };
  });
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <span className={cx(s.swap, className)}>
      {out && (
        <span key={"out-" + out.n} className={s.swapOut} aria-hidden>
          {out.node}
        </span>
      )}
      <span key={"in-" + n} className={s.swapIn} data-enter={n > 0 || undefined}>
        {children}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Card, header and rows                                               */
/* ------------------------------------------------------------------ */

/** "halted": nothing runs any more, but a run failed or was stopped. */
export type AgentRunsPhase = "running" | "done" | "halted";

export function phaseOf(runs: AgentRun[]): AgentRunsPhase {
  if (runs.some((r) => isActive(r.status))) return "running";
  return runs.every((r) => r.status === "done") ? "done" : "halted";
}

export function AgentRunsCard({
  className,
  label = "Agent runs",
  cardRef,
  focusable,
  collapsed,
  children,
  ...rest
}: {
  className?: string;
  label?: string;
  cardRef?: Ref<HTMLElement>;
  /** Lets the card take focus, for controls that collapse away. */
  focusable?: boolean;
  /** Folded to its header: the bottom padding eases to match the top. */
  collapsed?: boolean;
  children: ReactNode;
  "data-phase"?: string;
}) {
  return (
    <section
      ref={cardRef}
      className={cx(s.card, focusable && s.focusless, className)}
      data-collapsed={collapsed || undefined}
      tabIndex={focusable ? -1 : undefined}
      aria-label={label}
      {...rest}
    >
      {children}
    </section>
  );
}

/** The header copy: "3 agents running" while working, "Ran 4 agents for 1m 06s" once done. */
export function AgentRunsTitle({
  runs,
  now,
  override,
}: {
  runs: AgentRun[];
  now: number;
  /** Replaces the copy, swapping in place (the Merge summary title). */
  override?: { value: string; node: ReactNode };
}) {
  const active = runs.filter((r) => isActive(r.status)).length;
  const failed = runs.filter((r) => r.status === "failed").length;
  const stopped = runs.filter((r) => r.status === "stopped").length;
  const halted = failed + stopped;
  const done = active === 0;
  const haltedText = failed && stopped ? "need attention" : failed ? "failed" : "stopped";
  const key =
    override?.value ??
    (done ? (halted ? `halted-${haltedText}-${halted === 1 ? "one" : "many"}` : "done") : active === 1 ? "one" : "many");
  return (
    <TextSwap value={key} className={s.title}>
      {override ? (
        override.node
      ) : done && halted ? (
        <>
          <Count value={halted} /> {halted === 1 ? "agent" : "agents"} {halted === 1 && haltedText === "need attention" ? "needs attention" : haltedText}
        </>
      ) : done ? (
        <>
          Ran {runs.length} {runs.length === 1 ? "agent" : "agents"}
          <span className={s.titleMuted}> for {formatElapsed(totalOf(runs, now))}</span>
        </>
      ) : (
        // While anything runs, the label shimmers like the Thinking State. The
        // valley is a mask, not clipped text, so the rolling digits fade out cleanly.
        <span className={s.titleLive}>
          <Count value={active} /> {active === 1 ? "agent" : "agents"} running
        </span>
      )}
    </TextSwap>
  );
}

export function AgentRunsHeader({
  phase,
  title,
  meta,
  collapsed,
  onToggle,
}: {
  phase: AgentRunsPhase;
  title: ReactNode;
  /** Right side of the header. */
  meta?: ReactNode;
  /** With `onToggle`, the header folds the card like the To-do List. */
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const icon = (
    <span className={s.headIcon}>
      <FanGlyph className={cx(s.headGlyph, s.headFan)} />
      <PlainCheck className={cx(s.headGlyph, s.headCheck)} />
      {onToggle && <ChevronGlyph className={s.headChevron} />}
    </span>
  );
  if (onToggle) {
    return (
      <button
        type="button"
        className={cx(s.head, s.headToggle)}
        data-phase={phase}
        aria-expanded={!collapsed}
        aria-label={collapsed ? "Show agent runs" : "Hide agent runs"}
        onClick={onToggle}
      >
        {icon}
        {title}
        {meta !== undefined && <span className={s.meta}>{meta}</span>}
      </button>
    );
  }
  return (
    <div className={s.head} data-phase={phase}>
      {icon}
      {title}
      {meta !== undefined && <span className={s.meta}>{meta}</span>}
    </div>
  );
}

/** The To-do List's chevron: shown on header hover, turned when folded. */
function ChevronGlyph({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="13" height="13" aria-hidden>
      <path d="m19.5 8.25-7.5 7.5-7.5-7.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Folding state for the card. Uncontrolled by default; pass `collapsed` and
 * `onCollapsedChange` to control it. `collapseWhenDone` folds the card once
 * every run has finished and opens it again when a new run starts.
 */
export function useRunsCollapse({
  phase,
  collapsed: controlled,
  defaultCollapsed = false,
  onCollapsedChange,
  collapseWhenDone = false,
}: {
  phase: AgentRunsPhase;
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  collapseWhenDone?: boolean;
}) {
  const [own, setOwn] = useState(defaultCollapsed);
  const collapsed = controlled ?? own;
  const set = useRef<(v: boolean) => void>(() => {});
  set.current = (v: boolean) => {
    if (controlled === undefined) setOwn(v);
    onCollapsedChange?.(v);
  };
  const last = useRef(phase);
  useEffect(() => {
    const prev = last.current;
    last.current = phase;
    if (!collapseWhenDone || prev === phase) return;
    if (phase === "done") set.current(true);
    else if (prev === "done" && phase === "running") set.current(false);
  }, [phase, collapseWhenDone]);
  return { collapsed, toggle: () => set.current(!collapsed) };
}

/** The step, right after the name: shimmers while running, swaps to the outcome once done. */
export function AgentRunStep({ run }: { run: AgentRun }) {
  const text = run.status === "failed" ? run.error ?? run.step ?? "Failed" : run.status === "stopped" ? "Stopped" : run.step ?? "";
  return (
    <LineSwap swapKey={run.status + ":" + text} className={s.step}>
      <span className={cx(s.ellipsis, run.status === "running" && s.shimmer)} data-status={run.status}>
        {text}
      </span>
    </LineSwap>
  );
}

export function AgentRunTime({ run, now }: { run: AgentRun; now: number }) {
  const on = run.startedAt !== undefined;
  return (
    <span className={s.time} data-on={on || undefined} aria-hidden={!on || undefined}>
      {formatElapsed(elapsedOf(run, now))}
    </span>
  );
}

/**
 * One row: glyph, name, step and time on a shared grid, so every name column
 * lines up. `as="button"` makes the whole row a toggle (no press, only hover).
 */
export function AgentRunRow({
  run,
  now,
  as = "div",
  index = 0,
  trailing,
  below,
  className,
  buttonProps,
}: {
  run: AgentRun;
  now: number;
  as?: "div" | "button";
  index?: number;
  /** Right of the time, such as a chevron or a stop button. */
  trailing?: ReactNode;
  /** Under the row, full width: an error, actions, tool calls. */
  below?: ReactNode;
  className?: string;
  buttonProps?: ButtonHTMLAttributes<HTMLButtonElement>;
}) {
  const inner = (
    <>
      <AgentRunGlyph status={run.status} />
      <span className={s.main}>
        <span className={s.name} data-status={run.status}>
          {run.name}
        </span>
        <AgentRunStep run={run} />
      </span>
      <AgentRunTime run={run} now={now} />
    </>
  );
  return (
    <li className={cx(s.item, className)} style={{ "--ar-i": index } as CSSProperties} data-status={run.status}>
      {as === "button" ? (
        <button type="button" className={cx(s.row, s.rowButton)} {...buttonProps}>
          {inner}
          {trailing}
        </button>
      ) : (
        <div className={s.row}>
          {inner}
          {trailing}
        </div>
      )}
      {below}
    </li>
  );
}

export function AgentRunsList({ children, className, trailing }: { children: ReactNode; className?: string; trailing?: boolean }) {
  return (
    <ol className={cx(s.list, className)} data-trailing={trailing || undefined}>
      {children}
    </ol>
  );
}

/** Collapses to zero height with a grid-rows transition. Sets `inert` while closed. */
export function AgentRunsCollapse({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useIsoLayoutEffect(() => {
    if (ref.current) (ref.current as HTMLElement & { inert: boolean }).inert = !open;
  }, [open]);
  return (
    <div ref={ref} className={cx(s.collapse, className)} data-open={open ? "true" : "false"} aria-hidden={!open || undefined}>
      <div className={s.collapseInner}>{children}</div>
    </div>
  );
}

export function Live({ children }: { children: ReactNode }) {
  return (
    <span className={s.srOnly} role="status" aria-live="polite">
      {children}
    </span>
  );
}

export function announce(runs: AgentRun[], now: number) {
  const active = runs.filter((r) => isActive(r.status)).length;
  const halted = runs
    .filter((r) => r.status === "failed" || r.status === "stopped")
    .map((r) => `${r.name} ${r.status}`);
  if (!active && !halted.length) return `Ran ${runs.length} agents for ${formatElapsed(totalOf(runs, now))}`;
  return [active ? `${active} of ${runs.length} agents running` : "No agents running", ...halted].join(". ");
}

/* ------------------------------------------------------------------ */
/* The component                                                       */
/* ------------------------------------------------------------------ */

export function AgentRuns({
  runs,
  label,
  collapsed,
  defaultCollapsed,
  onCollapsedChange,
  collapseWhenDone,
}: {
  runs: AgentRun[];
  label?: string;
  /** Controlled folding. Leave out to let the header toggle it. */
  collapsed?: boolean;
  defaultCollapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Fold the card once every run is done. */
  collapseWhenDone?: boolean;
}) {
  const live = runs.some((r) => r.status === "running");
  const now = useNow(live);
  const phase = phaseOf(runs);
  const fold = useRunsCollapse({ phase, collapsed, defaultCollapsed, onCollapsedChange, collapseWhenDone });
  return (
    <AgentRunsCard label={label} data-phase={phase} collapsed={fold.collapsed}>
      <AgentRunsHeader
        phase={phase}
        title={<AgentRunsTitle runs={runs} now={now} />}
        collapsed={fold.collapsed}
        onToggle={fold.toggle}
      />
      <AgentRunsCollapse open={!fold.collapsed}>
        <AgentRunsList>
          {runs.map((run, i) => (
            <AgentRunRow key={run.id} run={run} now={now} index={i} />
          ))}
        </AgentRunsList>
      </AgentRunsCollapse>
      <Live>{announce(runs, now)}</Live>
    </AgentRunsCard>
  );
}

/* ------------------------------------------------------------------ */
/* Demo: a scripted run you can replace with your agents' events       */
/* ------------------------------------------------------------------ */

export type AgentRunToolKind = "search" | "read" | "run" | "edit";

export type AgentRunScript = {
  id: string;
  name: string;
  /** ms the run has already been going when the demo starts. */
  offset: number;
  /** Steps on the run's own clock (ms from the demo start). */
  steps: { at: number; label: string; kind: AgentRunToolKind; detail?: string }[];
  /** ms from the demo start when it finishes. */
  finish: number;
  /** The outcome shown once done. */
  result: string;
  /** Fails here on the first attempt (Controls demo). */
  fail?: { at: number; error: string };
};

export const AGENT_RUNS_DEMO: AgentRunScript[] = [
  {
    id: "research",
    name: "Research",
    offset: 58000,
    steps: [
      { at: -58000, label: "Searching the web", kind: "search", detail: "jwt alg none attack" },
      { at: 0, label: "Reading 7 sources", kind: "read", detail: "auth0.com, owasp.org" },
      { at: 2400, label: "Comparing mitigations", kind: "read", detail: "3 libraries" },
      { at: 4800, label: "Writing up findings", kind: "edit", detail: "research.md" },
    ],
    finish: 6600,
    result: "3 relevant sources",
  },
  {
    id: "scan",
    name: "Codebase scan",
    offset: 23000,
    steps: [
      { at: -23000, label: "Indexing src/auth", kind: "search", detail: "14 files" },
      { at: 0, label: "Reading auth.ts", kind: "read", detail: "142 lines" },
      { at: 1900, label: "Tracing jwt.verify calls", kind: "search", detail: "jwt.verify(" },
    ],
    finish: 4200,
    result: "4 call sites found",
  },
  {
    id: "tests",
    name: "Tests",
    offset: 9000,
    steps: [
      { at: -9000, label: "Installing dependencies", kind: "run", detail: "npm ci" },
      { at: 0, label: "Running npm test", kind: "run", detail: "48 tests" },
      { at: 3000, label: "Running auth.test.ts", kind: "run", detail: "12 tests" },
      { at: 5600, label: "Checking coverage", kind: "run", detail: "src/auth" },
    ],
    finish: 8200,
    result: "48 passed",
    fail: { at: 4600, error: "2 tests failed in auth.test.ts" },
  },
  {
    id: "docs",
    name: "Docs",
    offset: 3000,
    steps: [
      { at: -3000, label: "Reading README.md", kind: "read", detail: "Auth section" },
      { at: 1500, label: "Drafting migration notes", kind: "edit", detail: "MIGRATION.md" },
    ],
    finish: 3600,
    result: "Notes drafted",
  },
];

type Clock = {
  /** Date.now() of the run's script time 0. */
  t0: number;
  /** Retries start the script again from its first step. */
  attempt: number;
  stoppedAt?: number;
  /** Fails are only scripted on the first attempt. */
  fail: boolean;
};

export type AgentRunsSimulation = {
  runs: AgentRun[];
  /** Which step each run is on (index into its script steps). */
  stepIndex: number[];
  scripts: AgentRunScript[];
  /** Script time 0 per run (Date.now()), for tool call timings. */
  origins: number[];
  /** The steps each run plays (retries replay them on a new clock). */
  plays: { steps: AgentRunScript["steps"]; finish: number }[];
  now: number;
  stop: (id: string) => void;
  retry: (id: string) => void;
  restart: () => void;
  allDone: boolean;
};

/**
 * Plays a script of parallel runs on the wall clock. Pure from `now`, so the
 * timers and steps never drift. With `loop`, it fades and replays after `pause`.
 */
export function useAgentRunsSimulation(
  scripts: AgentRunScript[] = AGENT_RUNS_DEMO,
  { failures = false, loop = true, pause = 4200 }: { failures?: boolean; loop?: boolean; pause?: number } = {},
): AgentRunsSimulation & { fading: boolean } {
  const fresh = (): Clock[] => {
    const t = Date.now();
    return scripts.map((sc) => ({ t0: t, attempt: 0, fail: failures && !!sc.fail }));
  };
  const [clocks, setClocks] = useState<Clock[]>(fresh);
  const [fading, setFading] = useState(false);
  const reduced = useRef(false);
  useEffect(() => {
    reduced.current = prefersReducedMotion();
    setClocks(fresh());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A retry replays the script from its first step, 1.2s apart, on a fresh clock. */
  const RETRY_GAP = 1200;
  const stateOf = (sc: AgentRunScript, c: Clock, now: number) => {
    const t = now - c.t0;
    const retried = c.attempt > 0;
    const steps = retried ? sc.steps.map((st, i) => ({ ...st, at: i * RETRY_GAP })) : sc.steps;
    const finish = retried ? steps.length * RETRY_GAP + 600 : sc.finish;
    const startedAt = retried ? c.t0 : c.t0 - sc.offset;
    let idx = 0;
    steps.forEach((st, i) => {
      if (st.at <= t) idx = i;
    });
    const base = { id: sc.id, name: sc.name, startedAt };
    if (c.stoppedAt !== undefined) {
      return { run: { ...base, status: "stopped" as const, step: steps[idx].label, endedAt: c.stoppedAt }, idx, steps, finish };
    }
    if (c.fail && sc.fail && t >= sc.fail.at) {
      return { run: { ...base, status: "failed" as const, error: sc.fail.error, endedAt: c.t0 + sc.fail.at }, idx, steps, finish };
    }
    if (t >= finish || reduced.current) {
      return { run: { ...base, status: "done" as const, step: sc.result, endedAt: c.t0 + finish }, idx: steps.length - 1, steps, finish };
    }
    return { run: { ...base, status: "running" as const, step: steps[idx].label }, idx, steps, finish };
  };

  const [tick, setTick] = useState(() => Date.now());
  const states = scripts.map((sc, i) => stateOf(sc, clocks[i], tick));
  const runs = states.map((st) => st.run);
  const anyRunning = runs.some((r) => r.status === "running");
  const now = useNow(anyRunning, 100);
  useEffect(() => setTick(now), [now]);
  const allDone = runs.every((r) => !isActive(r.status));
  const settled = runs.every((r) => r.status === "done");

  // Replay: only when every run finished cleanly, so a failed or stopped
  // run stays until someone acts on it.
  useEffect(() => {
    if (!loop || !settled || reduced.current) return;
    const a = setTimeout(() => setFading(true), pause);
    const b = setTimeout(() => {
      setClocks(fresh());
      setTick(Date.now());
      setFading(false);
    }, pause + 260);
    return () => {
      clearTimeout(a);
      clearTimeout(b);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loop, settled, pause]);

  const stop = (id: string) => {
    const t = Date.now();
    setClocks((cs) => cs.map((c, i) => (scripts[i].id === id ? { ...c, stoppedAt: t } : c)));
    setTick(t);
  };
  const retry = (id: string) => {
    const t = Date.now();
    // A retry plays the script from its first live step, on a fresh clock.
    setClocks((cs) => cs.map((c, i) => (scripts[i].id === id ? { t0: t, attempt: c.attempt + 1, fail: false } : c)));
    setTick(t);
  };
  const restart = () => {
    setClocks(fresh());
    setTick(Date.now());
  };

  return {
    runs,
    stepIndex: states.map((st) => st.idx),
    scripts,
    origins: clocks.map((c) => c.t0),
    plays: states.map((st) => ({ steps: st.steps, finish: st.finish })),
    now: tick,
    stop,
    retry,
    restart,
    allDone,
    fading,
  };
}

/** The live preview: four agents with a scripted run that replays. */
export function AgentRunsDemo() {
  const sim = useAgentRunsSimulation();
  return (
    <div className={s.fade} data-fading={sim.fading || undefined}>
      <AgentRuns runs={sim.runs} />
    </div>
  );
}
