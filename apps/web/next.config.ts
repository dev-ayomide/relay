import type { NextConfig } from "next";

/** The Express API (apps/api). The browser only ever talks to this site; /api/* is forwarded there. */
const apiOrigin = (process.env.API_ORIGIN ?? (process.env.VERCEL ? "https://relay-distro.fly.dev" : "http://localhost:4000")).replace(/\/$/, "");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@relay/shared"],
  // Same-origin on purpose: the encrypted accounts cookie stays first-party and OAuth callbacks keep their URLs.
  rewrites: async () => [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }],
  // Local proxying gives up after 30 s of silence by default; some tools are quiet for longer.
  experimental: { proxyTimeout: 300_000 },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
