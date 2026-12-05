// Speed up the stretches of a walkthrough spent waiting on real services, and badge them so the
// edit is visible. Usage: node speed-up-waits.js <in.webm> <waits.json> <out.mp4> [factor=4]
// Needs ffmpeg on PATH and `playwright` (to render the badge as an image).
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");

const [input, waitsFile, output, factorArg] = process.argv.slice(2);
const K = Number(factorArg ?? 4);
const MIN_WAIT = 4; // seconds: shorter waits stay real-time

(async () => {
  const duration = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", input]).toString());
  const waits = JSON.parse(fs.readFileSync(waitsFile, "utf8"))
    .map(([a, b]) => [Math.max(0, a + 0.5), Math.min(duration, b - 0.5)])
    .filter(([a, b]) => b - a >= MIN_WAIT)
    .sort((x, y) => x[0] - y[0]);

  // Segments over the whole video: [start, end, fast?]
  const segs = [];
  let t = 0;
  for (const [a, b] of waits) {
    if (a > t) segs.push([t, a, false]);
    segs.push([Math.max(a, t), b, true]);
    t = b;
  }
  if (t < duration) segs.push([t, duration, false]);

  // The badge, rendered once.
  const badge = path.join(os.tmpdir(), `relay-badge-${process.pid}.png`);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  await page.setContent(`<div id="b" style="display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border-radius:999px;background:rgba(11,11,12,.82);color:#fff;font:600 15px system-ui">⏩ ${K}× · waiting on real APIs</div>`);
  await page.locator("#b").screenshot({ path: badge, omitBackground: true });
  await browser.close();

  // Output-time windows where the badge shows.
  let out = 0;
  const windows = [];
  for (const [a, b, fast] of segs) {
    const len = (b - a) / (fast ? K : 1);
    if (fast) windows.push([out, out + len]);
    out += len;
  }

  const parts = segs.map(([a, b, fast], i) => `[0:v]trim=start=${a.toFixed(3)}:end=${b.toFixed(3)},setpts=(PTS-STARTPTS)${fast ? `/${K}` : ""}[v${i}]`);
  const concat = `${segs.map((_, i) => `[v${i}]`).join("")}concat=n=${segs.length}:v=1:a=0[cat]`;
  const enable = windows.map(([a, b]) => `between(t,${a.toFixed(2)},${b.toFixed(2)})`).join("+") || "0";
  const filter = [...parts, concat, `[cat][1:v]overlay=x=(W-w)/2:y=H-h-28:enable='${enable}'[out]`].join(";");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", input, "-i", badge, "-filter_complex", filter, "-map", "[out]", "-c:v", "libx264", "-preset", "slow", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output], { stdio: "inherit" });
  fs.rmSync(badge, { force: true });
  console.log(`${output}: ${duration.toFixed(0)}s → ${out.toFixed(0)}s (${waits.length} waits at ${K}×)`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
