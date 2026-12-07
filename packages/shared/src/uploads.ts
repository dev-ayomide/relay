/**
 * Videos people upload for review. With Vercel Blob set up, the browser uploads straight to Blob
 * (up to 100 MB) and the agent reviews it by URL; without it, small files go through /api/media.
 * Shared by the server routes, the critique tool and the browser.
 */
export const DIRECT_MAX_BYTES = 100 * 1024 * 1024;
export const PROXY_MAX_BYTES = 4.5 * 1024 * 1024;
export const VIDEO_TYPES = ["video/mp4", "video/quicktime"];

/** Only our own public Blob store's URLs are accepted as review sources (never arbitrary URLs). */
export const isBlobVideoUrl = (u: string) => /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/uploads\/[\w.\-%]+$/i.test(u);
