import vinext from "vinext";
import { defineConfig } from "vite";

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

export default defineConfig(async () => {
  const isVercel =
    process.env.VERCEL === "1" || process.env.NITRO_PRESET === "vercel";

  if (isVercel) {
    const { nitro } = await import("nitro/vite");
    const { default: tailwindcss } = await import("@tailwindcss/vite");

    return {
      plugins: [tailwindcss(), vinext(), nitro()],
    };
  }

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // These files and plugins are Cloudflare-only. Keep Vercel builds independent
  // of local Sites metadata and its iCloud-backed configuration file.
  const [cloudflareModule, hostingModule, sitesModule] = await Promise.all([
    import("@cloudflare/vite-plugin"),
    import("./.openai/hosting.json", { with: { type: "json" } }),
    import("./build/sites-vite-plugin.ts"),
  ]);
  const { d1, r2 } = hostingModule.default;
  const localBindingConfig = {
    main: "./worker/index.ts",
    compatibility_flags: ["nodejs_compat"],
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

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = cloudflareModule;

  return {
    server: {
      host: "0.0.0.0",
      port: 3000,
      watch: isCodexSeatbeltSandbox
        ? { useFsEvents: false, usePolling: true }
        : {
            ignored: [
              "**/.wrangler/**",
              "**/.next/**",
              "**/.vinext/**",
              "**/node_modules/**",
            ],
          },
    },
    plugins: [
      vinext(),
      sitesModule.sites(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: localBindingConfig,
      }),
    ],
  };
});
