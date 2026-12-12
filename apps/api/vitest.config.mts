import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    setupFiles: ["./src/test-setup.ts"],
    // The job runner claims any due job in the table, so database tests in parallel take each other's jobs.
    fileParallelism: !process.env.DATABASE_URL,
  },
});
