import { siInstagram, siFacebook, siTiktok, siYoutube, siX, siElevenlabs, siGoogle, siBluesky } from "simple-icons";
import type { Source } from "@relay/shared/schemas";
import { cn } from "@/lib/cn";

export type Platform = "instagram" | "facebook" | "tiktok";
export const PLATFORMS: Platform[] = ["instagram", "tiktok", "facebook"];

export const PLATFORM_META: Record<Platform, { name: string; handle: string; followers: string; tint: string; tint2: string; trend: number[] }> = {
  instagram: { name: "Instagram", handle: "@tempo.focus", followers: "12.4k", tint: "#FF0069", tint2: "#FFB547", trend: [4, 6, 5, 8, 7, 10, 12, 11, 14] },
  tiktok: { name: "TikTok", handle: "@tempoapp", followers: "48.1k", tint: "#FE2C55", tint2: "#25F4EE", trend: [3, 4, 9, 7, 12, 10, 16, 19, 22] },
  facebook: { name: "Facebook", handle: "Tempo", followers: "3.2k", tint: "#0866FF", tint2: "#5B9BFF", trend: [6, 6, 5, 7, 6, 7, 8, 7, 9] },
};

function SimpleIcon({ path, size = 16, color, className }: { path: string; size?: number; color?: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} fill={color ?? "currentColor"} aria-hidden>
      <path d={path} />
    </svg>
  );
}

/** Platform glyph. `mode="tile"` wraps it in its brand-coloured rounded tile. */
export function PlatformIcon({ platform, size = 16, mode = "glyph", className }: { platform: Platform; size?: number; mode?: "glyph" | "tile" | "mono"; className?: string }) {
  const path = platform === "instagram" ? siInstagram.path : platform === "facebook" ? siFacebook.path : siTiktok.path;
  if (mode === "mono") return <SimpleIcon path={path} size={size} className={className} />;
  if (mode === "glyph") {
    const color = platform === "instagram" ? "#FF0069" : platform === "facebook" ? "#0866FF" : "#0B0B0C";
    return <SimpleIcon path={path} size={size} color={color} className={className} />;
  }
  const bg =
    platform === "instagram"
      ? "radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285AEB 90%)"
      : platform === "facebook"
        ? "#0866FF"
        : "#0B0B0C";
  const box = Math.round(size * 1.75);
  return (
    <span
      className={cn("inline-grid shrink-0 place-items-center text-white", className)}
      style={{ width: box, height: box, borderRadius: Math.round(box * 0.28), background: bg }}
    >
      {platform === "tiktok" ? (
        <span className="relative grid place-items-center">
          <SimpleIcon path={path} size={size} color="#25F4EE" className="absolute -translate-x-[1px] -translate-y-[1px]" />
          <SimpleIcon path={path} size={size} color="#FE2C55" className="absolute translate-x-[1px] translate-y-[1px]" />
          <SimpleIcon path={path} size={size} color="#fff" className="relative" />
        </span>
      ) : (
        <SimpleIcon path={path} size={size} />
      )}
    </span>
  );
}

/** Platforms research reads from, including ones Relay doesn't post to. */
export const SOURCE_META: Record<Source, { name: string; color: string }> = {
  tiktok: { name: "TikTok", color: "#0B0B0C" },
  youtube: { name: "YouTube", color: "#FF0000" },
  bluesky: { name: "Bluesky", color: "#1185FE" },
  instagram: { name: "Instagram", color: "#FF0069" },
};

/** A research platform's glyph: the same marks as PlatformIcon where they overlap. */
export function SourceIcon({ source, size = 16, className }: { source: Source; size?: number; className?: string }) {
  if (source === "tiktok" || source === "instagram") return <PlatformIcon platform={source} size={size} className={className} />;
  return <SimpleIcon path={(source === "youtube" ? siYoutube : siBluesky).path} size={size} color={SOURCE_META[source].color} className={className} />;
}

export function OtherBrand({ name, size = 16, className }: { name: "youtube" | "x" | "elevenlabs" | "google"; size?: number; className?: string }) {
  const icon = { youtube: siYoutube, x: siX, elevenlabs: siElevenlabs, google: siGoogle }[name];
  return <SimpleIcon path={icon.path} size={size} className={className} />;
}

/** Tools / models the agent connects to. Marks are lettermarks — swap for real logos when licensed. */
export type ToolId = "veo" | "kling" | "runway" | "voice" | "captions" | "scraper" | "scheduler" | "analytics";

export const TOOL_META: Record<ToolId, { name: string; kind: string; mark: string; bg: string; fg: string }> = {
  veo: { name: "Veo 3", kind: "Video model", mark: "V", bg: "#4285F4", fg: "#fff" },
  kling: { name: "Kling 2.1", kind: "Video model", mark: "K", bg: "#111", fg: "#fff" },
  runway: { name: "Runway Gen‑4", kind: "Video model", mark: "R", bg: "#e8e8e4", fg: "#0b0b0c" },
  voice: { name: "ElevenLabs", kind: "Voice", mark: "11", bg: "#0b0b0c", fg: "#fff" },
  captions: { name: "Captions", kind: "Subtitles", mark: "Cc", bg: "#FFB547", fg: "#fff" },
  scraper: { name: "Niche Scout", kind: "Web + social scraper", mark: "S", bg: "#19C29B", fg: "#fff" },
  scheduler: { name: "Scheduler", kind: "Auto‑posting", mark: "◷", bg: "#5B5BF6", fg: "#fff" },
  analytics: { name: "Analytics", kind: "Performance", mark: "↗", bg: "#F25CA2", fg: "#fff" },
};

export function ToolMark({ tool, size = 28, className }: { tool: ToolId; size?: number; className?: string }) {
  const m = TOOL_META[tool];
  return (
    <span
      className={cn("inline-grid shrink-0 place-items-center font-semibold tracking-tight shadow-[inset_0_0_0_1px_rgb(0_0_0/0.06)]", className)}
      style={{ width: size, height: size, borderRadius: size * 0.3, background: m.bg, color: m.fg, fontSize: size * (m.mark.length > 1 ? 0.36 : 0.46) }}
    >
      {tool === "voice" ? <OtherBrand name="elevenlabs" size={size * 0.5} /> : m.mark}
    </span>
  );
}

/** Relay's own mark: a ring with an outward arc — a signal leaving a source. */
export function RelayMark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} aria-hidden>
      <rect width="32" height="32" rx="9" fill="#0B0B0C" />
      <circle cx="13" cy="19" r="4.2" fill="#fff" />
      <path d="M13 9.5a9.5 9.5 0 0 1 9.5 9.5" stroke="#fff" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      <path d="M13 4.5A14.5 14.5 0 0 1 27.5 19" stroke="#fff" strokeOpacity=".35" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </svg>
  );
}
