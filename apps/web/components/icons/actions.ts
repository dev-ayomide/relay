import { AlarmClock, BookOpen, Brain, ClipboardList, CalendarRange, Clapperboard, Gauge, MessageCircle, PenLine, Radar, Send, TrendingUp, type LucideIcon } from "lucide-react";
import type { ActionKind } from "@/lib/types";

/**
 * One icon and gradient per kind of action. Used wherever an action is shown (canvas nodes, the
 * chat list, suggestion chips) so the same action always looks the same.
 */
export const ACTION_META: Record<ActionKind, { icon: LucideIcon; label: string; tint: string; tint2: string }> = {
  scout: { icon: Radar, label: "Research", tint: "#19C29B", tint2: "#0EA5E9" },
  plan: { icon: CalendarRange, label: "Plan", tint: "#5B5BF6", tint2: "#A35BF6" },
  create: { icon: Clapperboard, label: "Video", tint: "#F25CA2", tint2: "#FFB547" },
  publish: { icon: Send, label: "Post", tint: "#FF6B3D", tint2: "#F25CA2" },
  critique: { icon: Gauge, label: "Review", tint: "#FFB547", tint2: "#FF6B3D" },
  captions: { icon: PenLine, label: "Write", tint: "#A35BF6", tint2: "#F25CA2" },
  report: { icon: TrendingUp, label: "Insights", tint: "#0EA5E9", tint2: "#19C29B" },
  answer: { icon: MessageCircle, label: "Answer", tint: "#0B0B0C", tint2: "#5B5BF6" },
  read: { icon: BookOpen, label: "Read", tint: "#0EA5E9", tint2: "#5B5BF6" },
  brief: { icon: ClipboardList, label: "Brief", tint: "#5B5BF6", tint2: "#19C29B" },
  memory: { icon: Brain, label: "Memory", tint: "#6E56CF", tint2: "#0EA5E9" },
  later: { icon: AlarmClock, label: "Later", tint: "#0F9D7A", tint2: "#5B5BF6" },
};
