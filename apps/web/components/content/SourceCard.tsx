"use client";

import { FileText, Lightbulb, Quote } from "lucide-react";
import type { SourceDoc } from "@relay/shared/schemas";

const KIND = { article: "Article", changelog: "Changelog", docs: "Docs", announcement: "Announcement", other: "Source" } as const;

/** What a link, file or pasted text says that's worth posting about: facts with their exact words, updates and ideas. */
export function SourceCard({ source }: { source: SourceDoc }) {
  const link = source.url?.startsWith("https://") ? source.url : undefined;
  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      <div className="flex items-center gap-1.5 border-b border-line px-3 py-2 text-[11.5px] text-muted">
        <FileText className="size-3.5" />
        <span className="shrink-0">{KIND[source.kind]}</span>
        {link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate hover:text-ink hover:underline">· {source.title}</a>
        ) : (
          <span className="min-w-0 truncate">· {source.title}</span>
        )}
      </div>
      <p className="px-3 pt-2.5 text-[13px] leading-snug">{source.summary}</p>

      {source.facts.length > 0 && (
        <ul className="mt-2 space-y-1.5 px-3">
          {source.facts.map((f) => (
            <li key={f.quote} className="text-[12.5px] leading-snug">
              {f.text}
              <span className="mt-0.5 flex items-start gap-1 text-[11.5px] text-muted"><Quote className="mt-0.5 size-3 shrink-0" />“{f.quote}”</span>
            </li>
          ))}
        </ul>
      )}

      {source.updates.length > 0 && (
        <div className="mx-3 mt-2.5 rounded-xl bg-surface p-2">
          <div className="text-[10.5px] font-medium text-muted">What shipped</div>
          <ul className="mt-1 space-y-0.5">
            {source.updates.map((u) => (
              <li key={u.what} className="flex gap-2 text-[12px]">
                <span className="w-20 shrink-0 font-mono text-[10.5px] text-faint">{u.date}</span>
                <span className="leading-snug">{u.what}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {source.ideas.length > 0 && (
        <div className="mt-2.5 space-y-1 border-t border-line px-3 py-2.5">
          {source.ideas.map((idea) => (
            <div key={idea} className="flex items-start gap-1.5 text-[12.5px] leading-snug"><Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-ink" />{idea}</div>
          ))}
        </div>
      )}
      {!source.facts.length && !source.ideas.length && <div className="h-2.5" />}
    </div>
  );
}
