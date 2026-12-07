import { AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { Audio } from "@remotion/media";
import { TransitionSeries, linearTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { captionChunks, FPS, timeline, type Story } from "@relay/shared/story";

/**
 * The Relay reel: still scenes with a slow camera move, crossfaded; the hook as a headline; the
 * voiceover as big word-timed captions; and an end card with the brand and call to action.
 * Plain inline styles only, so the browser renderer draws exactly what the Player shows.
 */

const FONT = "Inter, ui-sans-serif, system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif";
const INK = "#0B0B0C";
const HIGHLIGHT = "#FFE14D";

/** The brand accent if it reads on dark footage, else a bright highlight. */
function readable(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b >= 0.35 ? hex : HIGHLIGHT;
}

export type ReelProps = { story: Story };

export function Reel({ story }: ReelProps) {
  const t = timeline(story);
  return (
    <AbsoluteFill style={{ backgroundColor: INK, fontFamily: FONT }}>
      <TransitionSeries>
        {story.scenes.flatMap((s, i) => [
          <TransitionSeries.Sequence key={`s${i}`} durationInFrames={t.frames[i]}>
            <Scene image={s.image} move={s.move} frames={t.frames[i]} />
          </TransitionSeries.Sequence>,
          <TransitionSeries.Transition key={`t${i}`} presentation={fade()} timing={linearTiming({ durationInFrames: t.fade })} />,
        ])}
        <TransitionSeries.Sequence durationInFrames={t.end}>
          <EndCard story={story} />
        </TransitionSeries.Sequence>
      </TransitionSeries>
      <Overlays story={story} endsAt={t.total - t.end} />
      {story.voice && <Audio src={story.voice.url} />}
    </AbsoluteFill>
  );
}

function Scene({ image, move, frames }: { image: string; move: Story["scenes"][number]["move"]; frames: number }) {
  const f = useCurrentFrame();
  const p = interpolate(f, [0, frames], [0, 1], { extrapolateRight: "clamp", easing: Easing.inOut(Easing.quad) });
  const scale = move === "out" ? 1.22 - 0.12 * p : move === "in" ? 1.08 + 0.14 * p : 1.16;
  const x = move === "left" ? 40 - 80 * p : move === "right" ? -40 + 80 * p : 0;
  return (
    <AbsoluteFill style={{ overflow: "hidden", backgroundColor: INK }}>
      <Img src={image} style={{ width: "100%", height: "100%", objectFit: "cover", transform: `translateX(${x}px) scale(${scale})` }} />
      {/* Darken the lower third so captions stay readable on any image. */}
      <AbsoluteFill style={{ top: "45%", backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0), rgba(0,0,0,0.55))" }} />
    </AbsoluteFill>
  );
}

function Overlays({ story, endsAt }: { story: Story; endsAt: number }) {
  const f = useCurrentFrame();
  if (f >= endsAt) return null;
  const t = timeline(story);
  const sceneStarts = t.frames.reduce<number[]>((acc, n, i) => [...acc, i === 0 ? 0 : acc[i - 1] + t.frames[i - 1] - t.fade], []);
  const scene = sceneStarts.findLastIndex((s) => f >= s);
  return (
    <>
      {/* The hook, over the first scene. */}
      {scene === 0 && <Headline text={story.scenes[0].text} frame={f} until={t.frames[0] - t.fade} />}
      {story.voice ? (
        <Captions words={story.voice.words} frame={f} accent={readable(story.brand.accent)} />
      ) : (
        scene > 0 && <SceneText key={scene} text={story.scenes[scene].text} frame={f - sceneStarts[scene]} accent={readable(story.brand.accent)} />
      )}
    </>
  );
}

function Headline({ text, frame, until }: { text: string; frame: number; until: number }) {
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 14 });
  const leave = interpolate(frame, [until - 8, until], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", top: 150, left: 48, right: 48, display: "flex", justifyContent: "center", opacity: enter * leave, transform: `translateY(${(1 - enter) * 24}px)` }}>
      <div style={{ backgroundColor: "#FFFFFF", color: INK, fontSize: 50, fontWeight: 800, lineHeight: 1.12, padding: "18px 26px", borderRadius: 18, textAlign: "center", letterSpacing: -1 }}>{text}</div>
    </div>
  );
}

function Captions({ words, frame, accent }: { words: { text: string; start: number; end: number }[]; frame: number; accent: string }) {
  const sec = frame / FPS;
  const chunk = captionChunks(words).find((c) => sec >= c.start - 0.05 && sec < c.end + 0.25);
  if (!chunk) return null;
  const pop = interpolate(sec - chunk.start, [0, 0.12], [0.92, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", left: 40, right: 40, bottom: 330, display: "flex", justifyContent: "center", transform: `scale(${pop})` }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: "0 16px", fontSize: 68, fontWeight: 900, lineHeight: 1.08, textTransform: "uppercase", letterSpacing: -1, textAlign: "center" }}>
        {chunk.words.map((w, i) => (
          <span key={i} style={{ color: sec >= w.start && sec < w.end + 0.08 ? accent : "#FFFFFF", textShadow: "0 3px 0 rgba(0,0,0,0.85), 0 0 18px rgba(0,0,0,0.55)" }}>
            {w.text.replace(/[.,;:]+$/, "")}
          </span>
        ))}
      </div>
    </div>
  );
}

function SceneText({ text, frame, accent }: { text: string; frame: number; accent: string }) {
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 200 }, durationInFrames: 12 });
  return (
    <div style={{ position: "absolute", left: 48, right: 48, bottom: 330, opacity: enter, transform: `translateY(${(1 - enter) * 30}px)`, textAlign: "center" }}>
      <span style={{ color: "#FFFFFF", fontSize: 60, fontWeight: 900, lineHeight: 1.1, textShadow: "0 3px 0 rgba(0,0,0,0.85)" }}>{text}</span>
      <div style={{ margin: "18px auto 0", width: 72, height: 6, borderRadius: 3, backgroundColor: accent }} />
    </div>
  );
}

/** End card with the real product: its site in a browser window, pushing in gently, over the CTA. */
function SiteEndCard({ story, site, a, b }: { story: Story; site: string; a: number; b: number }) {
  const f = useCurrentFrame();
  const length = timeline(story).end;
  const push = interpolate(f, [0, length], [1, 1.12], { extrapolateRight: "clamp", easing: Easing.out(Easing.quad) });
  return (
    <AbsoluteFill style={{ backgroundColor: INK, alignItems: "center", padding: "96px 48px 0" }}>
      <div
        style={{
          width: 624,
          height: 700,
          borderRadius: 22,
          overflow: "hidden",
          backgroundColor: "#FFFFFF",
          boxShadow: "0 30px 80px rgba(0,0,0,0.5)",
          opacity: a,
          transform: `translateY(${(1 - a) * 60}px) scale(${0.94 + a * 0.06})`,
        }}
      >
        <div style={{ height: 52, backgroundColor: "#F1F1EF", display: "flex", alignItems: "center", gap: 9, padding: "0 20px", borderBottom: "1px solid #E4E4E0" }}>
          {["#FF5F57", "#FEBC2E", "#28C840"].map((c) => (
            <span key={c} style={{ width: 13, height: 13, borderRadius: 7, backgroundColor: c }} />
          ))}
          <span style={{ marginLeft: 14, flex: 1, height: 30, borderRadius: 15, backgroundColor: "#FFFFFF", color: "#55554F", fontSize: 18, display: "flex", alignItems: "center", padding: "0 16px" }}>
            {story.brand.url ?? story.brand.name}
          </span>
        </div>
        <Img src={site} style={{ width: "100%", height: 648, objectFit: "cover", objectPosition: "top", display: "block", transformOrigin: "50% 0%", transform: `scale(${push})` }} />
      </div>
      <div style={{ color: "#FFFFFF", fontSize: 76, fontWeight: 900, letterSpacing: -2.5, marginTop: 56, textAlign: "center", opacity: b, transform: `translateY(${(1 - b) * 20}px)` }}>{story.brand.name}</div>
      <div style={{ color: readable(story.brand.accent), fontSize: 40, fontWeight: 700, marginTop: 14, textAlign: "center", lineHeight: 1.2, opacity: b }}>{story.cta}</div>
    </AbsoluteFill>
  );
}

function EndCard({ story }: { story: Story }) {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const a = spring({ frame: f, fps, config: { damping: 200 }, durationInFrames: 16 });
  const b = spring({ frame: f - 6, fps, config: { damping: 200 }, durationInFrames: 16 });
  if (story.site) return <SiteEndCard story={story} site={story.site.image} a={a} b={b} />;
  return (
    <AbsoluteFill style={{ backgroundColor: INK, alignItems: "center", justifyContent: "center", padding: 64 }}>
      <div style={{ width: 84, height: 8, borderRadius: 4, backgroundColor: story.brand.accent, marginBottom: 40, transform: `scaleX(${a})` }} />
      <div style={{ color: "#FFFFFF", fontSize: 92, fontWeight: 900, letterSpacing: -3, textAlign: "center", opacity: a, transform: `translateY(${(1 - a) * 20}px)` }}>{story.brand.name}</div>
      <div style={{ color: "rgba(255,255,255,0.86)", fontSize: 44, fontWeight: 600, marginTop: 22, textAlign: "center", lineHeight: 1.2, opacity: b, transform: `translateY(${(1 - b) * 20}px)` }}>{story.cta}</div>
      {story.brand.url && <div style={{ color: readable(story.brand.accent), fontSize: 34, fontWeight: 700, marginTop: 40, opacity: b }}>{story.brand.url}</div>}
    </AbsoluteFill>
  );
}
