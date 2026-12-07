import { build } from "esbuild";

// One file for the server. Our own code (including @relay/shared) is bundled; npm packages stay in
// node_modules, because sharp ships native binaries.
await build({
  entryPoints: ["src/server.ts"],
  outfile: "dist/server.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  tsconfig: "tsconfig.json",
  external: ["@ai-sdk/*", "@vercel/blob", "@vercel/blob/*", "ai", "express", "pg", "sharp", "winston", "zod"],
});
