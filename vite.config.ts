import vinext from "vinext";
import { defineConfig, loadEnv } from "vite";
import hostingConfig from "./.openai/hosting.json";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { sites } from "./build/sites-vite-plugin";
import { developmentWatchOptions } from "./scripts/dev-watch.mjs";
import { fileURLToPath } from "node:url";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

const localBindingConfig = {
  main: "vinext/server/fetch-handler",
  compatibility_flags: ["nodejs_compat"],
  ratelimits: [
    { name: "MATHLAB_FREE_TUTOR_VISITOR", namespace_id: "1010", simple: { limit: 6, period: 60 as const } },
    { name: "MATHLAB_FREE_TUTOR_TOTAL", namespace_id: "1011", simple: { limit: 30, period: 60 as const } },
  ],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async ({ command, mode }) => {
  // This app has no Worker-only bindings. Use Vinext's in-process Node dev
  // runtime on Windows: an exited workerd otherwise leaves Vite listening
  // while every rendered page returns 500. Production stays on Workers.
  const windowsNodeDev = command === "serve" && process.platform === "win32"
    && !managedLinux && !d1 && !r2;
  const desktopLauncher = windowsNodeDev && process.env.MATHLAB_LAUNCHER === "1";
  if (windowsNodeDev) {
    const key = loadEnv(mode, process.cwd(), "MATHLAB_FREE_GLM_API_KEY").MATHLAB_FREE_GLM_API_KEY;
    if (key) process.env.MATHLAB_FREE_GLM_API_KEY ??= key;
  }
  // Use Miniflare's local Request.cf placeholder unless fetching is requested.
  process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= "false";
  process.env.WRANGLER_SEND_METRICS ??= "false";

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.WRANGLER_REGISTRY_PATH ??= ".wrangler/dev-registry";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const workerPlugins = windowsNodeDev ? [] : [
    (await import("@cloudflare/vite-plugin")).cloudflare({
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      inspectorPort: false,
      config: localBindingConfig,
    }),
  ];

  return {
    // A concurrent preview can replace the default optimizer files while the
    // long-lived desktop server is still serving URLs with their old hashes.
    ...(desktopLauncher ? { cacheDir: "node_modules/.vite-mathlab-desktop" } : {}),
    resolve: { alias: {
      "@operations-store": fileURLToPath(new URL(windowsNodeDev ? "./lib/operations/store.node.ts" : "./lib/operations/store.d1.ts", import.meta.url)),
      "@free-tutor-runtime": fileURLToPath(new URL(windowsNodeDev ? "./lib/free-tutor.node.ts" : "./lib/free-tutor.worker.ts", import.meta.url)),
      "@server-textbook-store": fileURLToPath(new URL(windowsNodeDev ? "./lib/server-textbook-store.node.ts" : "./lib/server-textbook-store.worker.ts", import.meta.url)),
      "@practice-archive-store": fileURLToPath(new URL(windowsNodeDev ? "./lib/practice-archive.node.ts" : "./lib/practice-archive.worker.ts", import.meta.url)),
    } },
    server: {
      // The desktop launcher opens a fixed URL; never silently switch ports.
      ...(process.env.MATHLAB_LAUNCHER === "1" ? { strictPort: true } : {}),
      ...(managedLinux ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] } : {}),
      watch: developmentWatchOptions({ polling: isCodexSeatbeltSandbox }),
    },
    plugins: [
      vinext(),
      sites({ mockAuth: !managedLinux }),
      ...workerPlugins,
    ],
  };
});
