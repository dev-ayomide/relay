"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Count } from "./TextSwap";
import styles from "./ApprovalQuestions.module.css";

/**
 * Approval Card: Questions. The agent pauses and asks up to three
 * multiple-choice questions, one at a time. Picking an answer moves on to the
 * next question; the last one sends all answers back.
 */

export interface ApprovalQuestion {
  id: string;
  prompt: string;
  options: string[];
}

export const APPROVAL_QUESTIONS: ApprovalQuestion[] = [
  {
    id: "q1",
    prompt: "Which auth approach should we use?",
    options: ["Session cookies", "JWT bearer", "OAuth only"],
  },
  {
    id: "q2",
    prompt: "Where should secrets live?",
    options: [".env.local", "Vault / secrets manager", "CI only"],
  },
  {
    id: "q3",
    prompt: "Ship behind a feature flag?",
    options: ["Yes, gradual rollout", "No, full release"],
  },
];

const ADVANCE_MS = 320;

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/* Icons: one set, 16 viewBox, about 1.25px strokes at their size. */

function Icon({ children, size, stroke }: { children: ReactNode; size: number; stroke: number }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

/** A speech bubble with a question mark: 14px in the 24px tinted square. */
const QuestionGlyph = () => (
  <Icon size={14} stroke={1.45}>
    <path d="M8 14a6 6 0 1 0-5.3-3.2L2 14l3.2-.7A6 6 0 0 0 8 14Z" />
    <path d="M6.4 6.2a1.7 1.7 0 0 1 3.3.5c0 1.1-1.7 1.4-1.7 2.3" />
    <path d="M8 11.1h.01" />
  </Icon>
);

const ChevronUp = () => (
  <Icon size={14} stroke={1.5}>
    <path d="m4.5 10 3.5-3.5 3.5 3.5" />
  </Icon>
);

const ChevronDown = () => (
  <Icon size={14} stroke={1.5}>
    <path d="m4.5 6 3.5 3.5 3.5-3.5" />
  </Icon>
);

/** The return key after the primary label. */
const ReturnIcon = () => (
  <Icon size={12} stroke={1.5}>
    <path d="M12.5 3.5v3.75a2 2 0 0 1-2 2H3.5M6.25 6.5 3.5 9.25 6.25 12" />
  </Icon>
);

export interface ApprovalQuestionsProps {
  questions?: ApprovalQuestion[];
  title?: string;
  approveLabel?: string;
  rejectLabel?: string;
  /** Question to show first. */
  initialStep?: number;
  onApprove?: (answers: Record<string, string>) => void;
  onReject?: () => void;
  className?: string;
}

export function ApprovalQuestions({
  questions = APPROVAL_QUESTIONS,
  title = "Questions",
  approveLabel = "Continue",
  rejectLabel = "Skip",
  initialStep = 0,
  onApprove,
  onReject,
  className,
}: ApprovalQuestionsProps) {
  const last = Math.max(questions.length - 1, 0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [otherOn, setOtherOn] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [step, setStep] = useState(() => Math.min(Math.max(initialStep, 0), last));
  const advance = useRef<ReturnType<typeof setTimeout> | null>(null);
  const items = useRef<(HTMLDivElement | null)[]>([]);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const measured = useRef(false);
  const [height, setHeight] = useState<number | undefined>(undefined);
  const [trackY, setTrackY] = useState(0);
  const [animate, setAnimate] = useState(false);

  useEffect(() => () => {
    if (advance.current) clearTimeout(advance.current);
  }, []);

  const current = Math.min(step, last);
  const allAnswered = questions.length > 0 && questions.every((q) => Boolean(answers[q.id]?.trim()));

  // The viewport takes the active question's height and the track slides to it.
  useIsoLayoutEffect(() => {
    const item = items.current[current];
    if (!item) return;
    // +2 for the 1px room around the selected option's ring.
    setHeight(item.offsetHeight + 2);
    setTrackY(item.offsetTop);
    setAnimate(measured.current && !reducedMotion());
    measured.current = true;
  }, [current, questions, answers]);

  const isOther = (q: ApprovalQuestion) => {
    if (otherOn[q.id]) return true;
    const a = answers[q.id];
    return Boolean(a) && !q.options.includes(a);
  };

  const goTo = (next: number) => {
    if (advance.current) clearTimeout(advance.current);
    setStep(Math.min(Math.max(next, 0), last));
  };

  const approve = (next: Record<string, string> = answers) => {
    if (!questions.every((q) => Boolean(next[q.id]?.trim()))) return;
    onApprove?.(next);
  };

  const pick = (id: string, option: string) => {
    setOtherOn((p) => ({ ...p, [id]: false }));
    setAnswers((p) => ({ ...p, [id]: option }));
    if (current < last) {
      if (advance.current) clearTimeout(advance.current);
      advance.current = setTimeout(() => setStep((s) => Math.min(s + 1, last)), ADVANCE_MS);
    }
  };

  const pickOther = (id: string) => {
    if (advance.current) clearTimeout(advance.current);
    setOtherOn((p) => ({ ...p, [id]: true }));
    const draft = drafts[id]?.trim() ?? "";
    setAnswers((p) => {
      const next = { ...p };
      if (draft) next[id] = draft;
      else delete next[id];
      return next;
    });
    requestAnimationFrame(() => inputs.current[id]?.focus());
  };

  const type = (id: string, text: string) => {
    setDrafts((p) => ({ ...p, [id]: text }));
    setOtherOn((p) => ({ ...p, [id]: true }));
    setAnswers((p) => {
      const next = { ...p };
      if (text.trim()) next[id] = text.trim();
      else delete next[id];
      return next;
    });
  };

  const commit = (id: string, raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const next = { ...answers, [id]: text };
    setAnswers(next);
    if (current < last) {
      goTo(current + 1);
      return;
    }
    approve(next);
  };

  return (
    <div
      role="group"
      aria-label={title}
      className={`${styles.card}${className ? ` ${className}` : ""}`}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || current !== last || !allAnswered) return;
        const el = e.target as HTMLElement;
        if (el.tagName === "INPUT" || el.tagName === "BUTTON") return;
        e.preventDefault();
        approve();
      }}
    >
      <div className={styles.head}>
        <span className={styles.headIcon}>
          <QuestionGlyph />
        </span>
        <p className={styles.title}>{title}</p>
      </div>

      <div
        className={styles.viewport}
        style={height != null ? { height } : undefined}
        data-animate={animate || undefined}
        aria-live="polite"
      >
        <div
          className={styles.track}
          style={{ transform: `translate3d(0, ${-trackY}px, 0)` }}
          data-animate={animate || undefined}
        >
          {questions.map((q, qi) => {
            const active = qi === current;
            const other = isOther(q);
            const draft = drafts[q.id] ?? (other && answers[q.id] && !q.options.includes(answers[q.id]) ? answers[q.id] : "");
            return (
              <div
                key={q.id}
                ref={(el) => {
                  items.current[qi] = el;
                }}
                className={styles.question}
                data-active={active || undefined}
                aria-hidden={active ? undefined : true}
              >
                <div className={styles.prompt}>{q.prompt}</div>
                <div className={styles.options} role="radiogroup" aria-label={q.prompt}>
                  {q.options.map((opt, oi) => {
                    const selected = answers[q.id] === opt && !other;
                    return (
                      <button
                        key={opt}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        tabIndex={active ? 0 : -1}
                        className={styles.option}
                        data-selected={selected || undefined}
                        onClick={() => active && pick(q.id, opt)}
                      >
                        <span className={styles.key} aria-hidden>
                          {String.fromCharCode(65 + oi)}
                        </span>
                        {opt}
                      </button>
                    );
                  })}
                  <div
                    role="radio"
                    aria-checked={other}
                    tabIndex={active ? 0 : -1}
                    className={styles.option}
                    data-selected={other || undefined}
                    data-other
                    onClick={() => active && pickOther(q.id)}
                    onKeyDown={(e) => {
                      if (!active || e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        pickOther(q.id);
                      }
                    }}
                  >
                    <span className={styles.key} aria-hidden>
                      {String.fromCharCode(65 + q.options.length)}
                    </span>
                    <input
                      ref={(el) => {
                        inputs.current[q.id] = el;
                      }}
                      className={styles.optionInput}
                      type="text"
                      value={draft}
                      placeholder="Something else…"
                      tabIndex={active && other ? 0 : -1}
                      aria-label={`Custom answer for: ${q.prompt}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (active) pickOther(q.id);
                      }}
                      onChange={(e) => active && type(q.id, e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (active && e.key === "Enter") {
                          e.preventDefault();
                          commit(q.id, e.currentTarget.value);
                        }
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className={styles.actions}>
        <div className={styles.stepNav} aria-label={`Question ${current + 1}/${questions.length}`}>
          <button
            type="button"
            className={styles.stepArrow}
            aria-label="Previous question"
            disabled={current <= 0}
            onClick={() => goTo(current - 1)}
          >
            <ChevronUp />
          </button>
          <span className={styles.stepBadge}>
            <Count value={current + 1} />/{questions.length}
          </span>
          <button
            type="button"
            className={styles.stepArrow}
            aria-label="Next question"
            disabled={current >= last}
            onClick={() => goTo(current + 1)}
          >
            <ChevronDown />
          </button>
        </div>
        <div className={styles.actionBtns}>
          <button type="button" className={styles.soft} onClick={() => onReject?.()}>
            {rejectLabel}
          </button>
          <button type="button" className={styles.strong} disabled={!allAnswered} onClick={() => approve()}>
            {approveLabel}
            <ReturnIcon />
          </button>
        </div>
      </div>
    </div>
  );
}
