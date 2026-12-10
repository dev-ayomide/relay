import { randomBytes } from "node:crypto";
import { list, put } from "@vercel/blob";
import sharp from "sharp";
import { mediaSetSchema, type MediaSet, type ProjectContext } from "@relay/shared/schemas";
import { env } from "@/config/env";
import { AppError } from "@/http/errors";
import { optional } from "@/utils/attempt";
import { generateImage } from "@/integrations/media/meta-media";
import { screenshotPage } from "@/integrations/research/jina";
import { loadImage } from "@/modules/assets/service";
import { renderSlide, SLIDE } from "./slides";

/**
 * Carousels and single images, finished on the server (no browser): slides drawn from a draft's
 * words, stored as JPEGs (Instagram takes nothing else) in Vercel Blob under media/<id>/, with a
 * manifest beside them.
 */

const path = {
  json: (id: string) => `media/${id}/set.json`,
  slide: (id: string, i: number) => `media/${id}/slide-${i + 1}.jpg`,
};

/** Accents that hold up with both white and dark text; one per project, so its posts look related. */
const ACCENTS = ["#5B5BF6", "#FF6B3D", "#19C29B", "#F25CA2", "#0EA5E9", "#FFB547"];
export const accentFor = (projectId: string) => ACCENTS[[...projectId].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % ACCENTS.length];

const newId = () => `ms_${randomBytes(16).toString("base64url").replace(/[-_]/g, "").slice(0, 22)}`;
const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const dataUri = (jpg: Buffer) => `data:image/jpeg;base64,${jpg.toString("base64")}`;

function requireBlob() {
  if (!env.blobToken) throw new AppError("not_configured", "Media storage isn't set up on this server (no Vercel Blob token).");
}

const shotUri = async (img: Uint8Array) => dataUri(await sharp(img).resize({ width: 1000, height: 760, fit: "cover", position: "top" }).jpeg({ quality: 82 }).toBuffer());
const photoUri = async (img: Uint8Array) => dataUri(await sharp(img).resize(SLIDE.width, SLIDE.height, { fit: "cover" }).jpeg({ quality: 86 }).toBuffer());

/** The top of the product's site, for the last slide: a real picture of the product before any AI one. */
async function siteShot(url: string, signal?: AbortSignal) {
  const target = URL.parse(/^https?:\/\//.test(url) ? url : `https://${url}`);
  const png = target ? await screenshotPage(target, signal) : null;
  return png ? shotUri(png) : undefined;
}

export async function makeMediaSet(o: {
  kind: MediaSet["kind"];
  /** One text per slide; an image uses the first. */
  texts: string[];
  title: string;
  caption: string;
  project: ProjectContext;
  /** What the photo behind a single image shows. */
  photo?: string;
  /**
   * A real picture to use instead of an AI one: a screenshot goes on the last slide, a photo or
   * graphic behind the image or the carousel's cover.
   */
  asset?: { url: string; kind: "screenshot" | "photo" | "graphic" };
  /** A screenshot of the site already in the asset library, used before taking a new one. */
  siteShot?: string;
  onStep: (detail: string, progress: number) => void;
  signal?: AbortSignal;
}): Promise<MediaSet> {
  requireBlob();
  const texts = (o.kind === "image" ? o.texts.slice(0, 1) : o.texts.slice(0, 10)).map((t) => t.trim()).filter(Boolean);
  if (!texts.length) throw new AppError("bad_request", "There's nothing to put on the slides.", { retryable: false });
  const id = newId();
  const accent = accentFor(o.project.id);
  const brand = o.project.profile?.name ?? o.project.name;
  const url = o.project.url ? host(o.project.url) : undefined;

  const real = o.asset ? await loadImage(o.asset.url, o.signal) : undefined;
  const realShot = real && o.asset?.kind === "screenshot";
  o.onStep(real ? "Placing your picture" : o.kind === "image" ? "Shooting the photo" : "Taking a picture of your site", 0.1);
  const [photo, site] = await Promise.all([
    real && (o.kind === "image" || !realShot)
      ? photoUri(real)
      : o.kind === "image"
        ? generateImage(`${o.photo ?? texts[0]}\nPhotorealistic, vertical 4:5 composition, natural light, no text, logos or screens with words.`, { size: "768x1344", signal: o.signal }).then(photoUri)
        : undefined,
    o.kind !== "carousel" || texts.length < 3
      ? undefined
      : realShot
        ? shotUri(real)
        : o.siteShot
          ? optional("Site screenshot", async () => shotUri(await loadImage(o.siteShot!, o.signal)), o.signal)
          : o.project.url
            ? optional("Site screenshot", () => siteShot(o.project.url, o.signal), o.signal)
          : undefined,
  ]);

  const slides: MediaSet["slides"] = [];
  for (const [i, text] of texts.entries()) {
    o.onStep(`Drawing slide ${i + 1} of ${texts.length}`, 0.3 + (i / texts.length) * 0.6);
    const png = await renderSlide({ text, index: i, total: texts.length, brand, accent, url, photo: i === 0 ? photo : undefined, site: i === texts.length - 1 ? site : undefined });
    const jpg = await sharp(png).jpeg({ quality: 92, mozjpeg: true }).toBuffer();
    const { url: href } = await put(path.slide(id, i), jpg, { access: "public", contentType: "image/jpeg", addRandomSuffix: false });
    slides.push({ url: href, text });
  }

  const set = mediaSetSchema.parse({ id, kind: o.kind, title: o.title, caption: o.caption, slides, accent, createdAt: new Date().toISOString() } satisfies MediaSet);
  await put(path.json(id), JSON.stringify(set), { access: "public", contentType: "application/json", addRandomSuffix: false });
  return set;
}

export async function getMediaSet(id: string): Promise<MediaSet | null> {
  requireBlob();
  const { blobs } = await list({ prefix: path.json(id), limit: 1 });
  const b = blobs[0]?.pathname === path.json(id) ? blobs[0] : null;
  if (!b) return null;
  const res = await fetch(`${b.url}?v=${b.uploadedAt.getTime()}`, { cache: "no-store" });
  const parsed = mediaSetSchema.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}
