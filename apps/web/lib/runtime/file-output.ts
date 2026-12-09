import type { NichePattern, NichePost, PlanItem } from "@relay/shared/schemas";
import type { ToolOutput } from "@/lib/client/view";
import type { CopyItem, Project } from "@/lib/types";

/**
 * File a finished tool's result where the user can keep working with it:
 * a new plan replaces the calendar, copy joins the library, research replaces the last research.
 */
export function fileOutput(p: Project, o: ToolOutput): Project {
  switch (o.name) {
    case "plan_week":
      return { ...p, calendar: (o.output as { items: PlanItem[] }).items };
    case "write_copy": {
      const { title, items } = o.output as { title: string; items: string[] };
      const now = Date.now();
      const added: CopyItem[] = items.map((text, i) => ({ id: `${o.toolCallId}-${i}`, text, batch: title, createdAt: now }));
      return { ...p, library: [...added, ...(p.library ?? [])].slice(0, 200) };
    }
    case "research":
    case "scout_niche": {
      const { posts, patterns, hashtags, query } = o.output as { posts: NichePost[]; patterns: NichePattern[]; hashtags: string[]; query?: string };
      return { ...p, research: { posts, patterns, hashtags, ...(query ? { query } : {}), at: Date.now() } };
    }
    default:
      return p;
  }
}
