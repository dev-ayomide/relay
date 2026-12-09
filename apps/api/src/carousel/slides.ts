import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";

/**
 * Carousel slides and single images, drawn on the server: a layout tree → SVG (satori) → PNG
 * (resvg). Fonts ship as npm packages because the server image has none, and they match the app's
 * (Geist and Instrument Serif). No browser and no model call: the words come from the draft.
 */

export const SLIDE = { width: 1080, height: 1350 } as const;

const PAD = 88;
/** Satori adds padding outside a box's size, so pages are sized to their inside and text boxes set outright. */
const INNER = SLIDE.width - PAD * 2;
const PAPER = "#FAFAF7";
const INK = "#0B0B0C";

const require = createRequire(import.meta.url);
const font = (path: string) => readFileSync(require.resolve(path));
let fonts: { name: string; data: Buffer; weight: 400 | 600; style: "normal" }[] | undefined;
const loadFonts = () =>
  (fonts ??= [
    { name: "Geist", data: font("@fontsource/geist-sans/files/geist-sans-latin-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Geist", data: font("@fontsource/geist-sans/files/geist-sans-latin-600-normal.woff"), weight: 600, style: "normal" },
    { name: "Serif", data: font("@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff"), weight: 400, style: "normal" },
  ]);

type Style = Record<string, string | number>;
type Node = { type: string; props: { style?: Style; src?: string; children?: Child | Child[] } };
type Child = Node | string | false | undefined;
const h = (type: string, style: Style, children?: Child | Child[]): Node => ({ type, props: { style: { display: "flex", ...style }, children } });
const text = (style: Style, t: string) => h("div", style, t);
const page = (style: Style, children: Child[]) => h("div", { width: INNER, height: SLIDE.height - PAD * 2, flexDirection: "column", justifyContent: "space-between", padding: PAD, ...style }, children);
const row = (children: Child[], style: Style = {}) => h("div", { width: INNER, justifyContent: "space-between", alignItems: "center", ...style }, children);
const img = (src: string, style: Style): Node => ({ type: "img", props: { src, style } });

/** Dark text on light accents, white on dark ones. */
export function onAccent(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? INK : "#FFFFFF";
}

/** The largest size whose step the text fits: shorter text, bigger type. */
export function fit(text: string, steps: [chars: number, size: number][]) {
  return (steps.find(([chars]) => text.length <= chars) ?? steps[steps.length - 1])[1];
}

export type SlideInput = {
  text: string;
  index: number;
  total: number;
  brand: string;
  accent: string;
  /** Background photo (data URI) for a single image. */
  photo?: string;
  /** Screenshot of the product's site (data URI), for the last slide. */
  site?: string;
  /** Shown on the last slide, e.g. "tempo.so". */
  url?: string;
};

function cover(s: SlideInput) {
  const fg = onAccent(s.accent);
  const small = { fontFamily: "Geist", fontWeight: 600, fontSize: 34, opacity: 0.85 };
  return page({ background: s.accent, color: fg }, [
    row([text(small, s.brand), text(small, `1/${s.total}`)]),
    text({ width: INNER, fontFamily: "Serif", fontSize: fit(s.text, [[28, 132], [48, 112], [80, 92], [140, 76]]), lineHeight: 1.02, letterSpacing: -2 }, s.text),
    row([h("div", {}), s.total > 1 && text({ fontFamily: "Geist", fontSize: 32, opacity: 0.8 }, "Swipe →")]),
  ]);
}

function photo(s: SlideInput) {
  return h("div", { width: SLIDE.width, height: SLIDE.height, position: "relative", background: INK }, [
    img(s.photo!, { position: "absolute", top: 0, left: 0, width: "100%", height: "100%", objectFit: "cover" }),
    h("div", { position: "absolute", left: 0, right: 0, bottom: 0, height: "62%", backgroundImage: "linear-gradient(to bottom, rgba(11,11,12,0), rgba(11,11,12,0.88))" }),
    h("div", { position: "absolute", left: 80, right: 80, bottom: 96, flexDirection: "column", color: "#FFFFFF" }, [
      text({ width: SLIDE.width - 160, fontFamily: "Serif", fontSize: fit(s.text, [[40, 104], [80, 84], [140, 68]]), lineHeight: 1.04, letterSpacing: -1.5 }, s.text),
      text({ marginTop: 28, fontFamily: "Geist", fontWeight: 600, fontSize: 30, color: s.accent }, s.brand),
    ]),
  ]);
}

function body(s: SlideInput) {
  const dots = Array.from({ length: s.total }, (_, i) => h("div", { width: i === s.index ? 40 : 12, height: 12, borderRadius: 6, marginRight: 10, background: i === s.index ? s.accent : "#DCDCD6" }));
  return page({ background: PAPER, color: INK }, [
    text({ fontFamily: "Serif", fontSize: 128, lineHeight: 1, color: s.accent }, String(s.index + 1).padStart(2, "0")),
    text({ width: INNER, fontFamily: "Geist", fontWeight: 600, fontSize: fit(s.text, [[50, 76], [100, 64], [170, 54], [260, 46]]), lineHeight: 1.18, letterSpacing: -1 }, s.text),
    row([text({ fontFamily: "Geist", fontWeight: 600, fontSize: 30, color: "#6B6B66" }, s.brand), h("div", {}, dots)]),
  ]);
}

function last(s: SlideInput) {
  const label = { fontFamily: "Geist", fontWeight: 600, fontSize: 32 };
  return page({ background: INK, color: "#FFFFFF", justifyContent: "flex-start" }, [
    text({ width: INNER, fontFamily: "Serif", fontSize: fit(s.text, [[40, 104], [90, 84], [160, 68], [260, 56]]), lineHeight: 1.06, letterSpacing: -1.5 }, s.text),
    s.site
      ? h("div", { width: INNER, marginTop: 56, flexGrow: 1, flexDirection: "column", borderRadius: 28, overflow: "hidden", background: "#1C1C1F" }, [
          h("div", { height: 56, alignItems: "center", paddingLeft: 24 }, [0, 1, 2].map(() => h("div", { width: 14, height: 14, borderRadius: 7, marginRight: 10, background: "#3A3A3F" }))),
          img(s.site, { width: INNER, flexGrow: 1, objectFit: "cover", objectPosition: "top" }),
        ])
      : h("div", { flexGrow: 1 }),
    row([text(label, s.brand), s.url && text({ ...label, background: s.accent, color: onAccent(s.accent), borderRadius: 40, padding: "14px 30px" }, s.url)], { marginTop: 48 }),
  ]);
}

export function layout(s: SlideInput): Node {
  if (s.photo) return photo(s);
  if (s.index === 0) return cover(s);
  if (s.index === s.total - 1 && s.total > 2) return last(s);
  return body(s);
}

export async function renderSlide(s: SlideInput): Promise<Buffer> {
  const svg = await satori(layout(s) as unknown as Parameters<typeof satori>[0], { ...SLIDE, fonts: loadFonts() });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: "width", value: SLIDE.width } }).render().asPng());
}
