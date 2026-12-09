import { build } from "esbuild";

// One file for the server. Our own code (including @relay/shared) is bundled; npm packages stay in
// node_modules, because sharp ships native binaries.
await build({
  // The server, plus the migration and seed scripts so a deployed machine can run them.
  entryPoints: { server: "src/server.ts", migrate: "src/db/migrate.ts", seed: "src/db/seed.ts" },
  outdir: "dist",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  tsconfig: "tsconfig.json",
  external: ["@ai-sdk/*", "satori", "@resvg/resvg-js", "drizzle-orm", "drizzle-orm/*", "@vercel/blob", "@vercel/blob/*", "ai", "express", "pg", "sharp", "winston", "zod"],
});
