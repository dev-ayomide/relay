"use client";

import type { Asset } from "@relay/shared/schemas";
import { cn } from "@/lib/cn";

const SOURCE = { upload: "Yours", site: "Your site", made: "Made before" } as const;
const TONE = { upload: "bg-mint/12 text-mint", site: "bg-accent-soft text-accent", made: "bg-surface-2 text-muted" } as const;

/** Real pictures found for a post: the user's uploads, site screenshots, slides made before. */
export function AssetsCard({ assets, note }: { assets: Asset[]; note?: string }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-line">
      {assets.length > 0 && (
        <div className="grid grid-cols-3 gap-2 p-3">
          {assets.map((a) => (
            <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer" title={a.description || a.title} className="group min-w-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.url} alt={a.title} loading="lazy" className={cn("w-full rounded-lg bg-surface-2 object-cover ring-1 ring-line", a.kind === "screenshot" ? "aspect-[4/3] object-top" : "aspect-[4/5]")} />
              <div className="mt-1 truncate text-[11.5px] leading-snug group-hover:underline">{a.title}</div>
              <span className={cn("mt-0.5 inline-block rounded-full px-1.5 text-[10.5px]", TONE[a.source])}>{SOURCE[a.source]}</span>
            </a>
          ))}
        </div>
      )}
      {(note || !assets.length) && <p className={cn("px-3 py-2 text-[12px] text-muted", assets.length > 0 && "border-t border-line")}>{note ?? "No pictures yet."}</p>}
    </div>
  );
}
