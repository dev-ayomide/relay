/**
 * Videos people upload for review, and images they add to their assets. With Vercel Blob set up,
 * the browser uploads straight to Blob (videos up to 100 MB) and the agent reviews it by URL;
 * without it, small videos go through /api/media and images can't be added.
 * Shared by the server routes, the critique tool and the browser.
 */
export const DIRECT_MAX_BYTES = 100 * 1024 * 1024;
export const PROXY_MAX_BYTES = 4.5 * 1024 * 1024;
export const VIDEO_TYPES = ["video/mp4", "video/quicktime"];

/** Only our own public Blob store's URLs are accepted as review sources (never arbitrary URLs). */
export const isBlobVideoUrl = (u: string) => /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/uploads\/[\w.\-%]+$/i.test(u);

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const BLOB = String.raw`^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/`;
/** An image the user uploaded to their assets. */
export const isBlobAssetUrl = (u: string) => new RegExp(`${BLOB}assets\\/[\\w.\\-%]+$`, "i").test(u);
/** Any picture in our own store that Relay may read: assets, and slides it made. */
export const isOwnImageUrl = (u: string) => new RegExp(`${BLOB}(assets|media)\\/[\\w.\\-%/]+\\.(jpe?g|png|webp)$`, "i").test(u);

/** Files to read with read_source: PDFs and plain text. */
export const SOURCE_TYPES = ["application/pdf", "text/plain", "text/markdown"];
export const SOURCE_MAX_BYTES = 20 * 1024 * 1024;
export const isBlobSourceUrl = (u: string) => new RegExp(`${BLOB}sources\\/[\\w.\\-%]+\\.(pdf|md|txt)$`, "i").test(u);
