import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: {
    "@": fileURLToPath(new URL(".", import.meta.url)),
    "@operations-store": fileURLToPath(new URL("./lib/operations/store.node.ts", import.meta.url)),
    "@free-tutor-runtime": fileURLToPath(new URL("./lib/free-tutor.node.ts", import.meta.url)),
    "@server-textbook-store": fileURLToPath(new URL("./lib/server-textbook-store.worker.ts", import.meta.url)),
    "@practice-archive-store": fileURLToPath(new URL("./lib/practice-archive.node.ts", import.meta.url)),
    "cloudflare:workers": fileURLToPath(new URL("./tests/cloudflare-workers.ts", import.meta.url)),
  } },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["**/*.test.{ts,tsx}"],
    coverage: { reporter: ["text"] },
  },
});
