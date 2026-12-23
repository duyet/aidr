import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type UserConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { storyRenderVersion } from "./scripts/story-render-version.js";
import { writeSubsetFonts } from "./scripts/subset-fonts.js";
import {
  clerkProxyUrlForMode,
  requireClerkProxyUrl,
} from "./src/lib/clerk-proxy-config.js";

function readWranglerVar(wrangler: string, name: string): string | undefined {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^\\s*${escapedName}\\s*=\\s*"([^"]*)"\\s*$`, "m").exec(
    wrangler
  )?.[1];
}

function buildEnv(mode: string): Record<string, string> {
  const appEnvDir = fileURLToPath(new URL(".", import.meta.url));
  const repoEnvDir = fileURLToPath(new URL("../../", import.meta.url));
  return {
    ...loadEnv(mode, repoEnvDir, ""),
    ...loadEnv(mode, appEnvDir, ""),
  };
}

function configuredPublicProxyUrl(mode: string): string | undefined {
  const env = buildEnv(mode);

  if (env.VITE_CLERK_PROXY_URL !== undefined) {
    throw new Error(
      "VITE_CLERK_PROXY_URL is derived; configure only CLERK_PROXY_URL"
    );
  }

  const wrangler = readFileSync(
    new URL("./wrangler.toml", import.meta.url),
    "utf8"
  );
  const canonicalUrl = requireClerkProxyUrl(
    readWranglerVar(wrangler, "CLERK_PROXY_URL")
  );
  const url = clerkProxyUrlForMode(mode, env.CLERK_PROXY_URL, canonicalUrl);
  if (env.CLERK_PROXY_URL !== undefined && url === undefined) {
    console.warn(
      `CLERK_PROXY_URL=${env.CLERK_PROXY_URL} is not a loopback URL; local dev runs Clerk without the proxy`
    );
  }
  return url;
}

function baseConfig(clerkProxyUrl: string): UserConfig {
  return {
    plugins: [
      {
        name: "subset-fonts",
        async config() {
          await writeSubsetFonts();
        },
      },
      {
        name: "clerk-server-stub",
        enforce: "pre",
        resolveId(id) {
          if (
            id === "@clerk/tanstack-react-start/server" &&
            this.environment?.name === "client"
          ) {
            return fileURLToPath(
              new URL("./src/lib/clerk-server-stub.ts", import.meta.url)
            );
          }
          return null;
        },
      },
      cloudflare({
        viteEnvironment: { name: "ssr" },
        // Workers AI and Vectorize have no local simulator. Without this,
        // `pnpm dev` opens a remote session and fails when wrangler is not
        // signed in. Local runs get no semantic features and fall back.
        remoteBindings: false,
        // keep wrangler.toml's value (clerkProxyUrlForMode enforces it); local
        config: (worker) => {
          worker.vars = { ...worker.vars, CLERK_PROXY_URL: clerkProxyUrl };
        },
      }),
      tanstackStart({
        router: {
          routesDirectory: "./routes",
          generatedRouteTree: "./routeTree.gen.ts",
        },
      }),
      viteReact(),
      tailwindcss(),
      tsconfigPaths(),
    ],
    build: {
      rollupOptions: {
        external: ["cloudflare:workers", "vinxi/http"],
      },
    },
    environments: {
      client: {
        build: {
          rollupOptions: {
            output: {
              codeSplitting: {
                groups: [
                  {
                    name: "react-vendor",
                    test: /node_modules\/(react|react-dom|scheduler)\//,
                    priority: 20,
                  },
                  {
                    name: "icons",
                    test: /node_modules\/lucide-react\//,
                    includeDependenciesRecursively: false,
                    priority: 10,
                  },
                ],
              },
            },
          },
        },
      },
    },
    server: {
      port: 3014,
      strictPort: true,
      allowedHosts: ["duet-ubuntu", ".ts.net", ".local"],
    },
  };
}

function buildIdentity(): { version: string; sha: string } {
  const version =
    JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"))
      .version ?? "";
  const fromEnv = process.env.GITHUB_SHA?.trim();
  if (fromEnv) return { version, sha: fromEnv.slice(0, 7) };
  try {
    const sha = execSync("git rev-parse --short=7 HEAD", {
      cwd: fileURLToPath(new URL(".", import.meta.url)),
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    return { version, sha };
  } catch {
    return { version, sha: "" };
  }
}

const identity = buildIdentity();
const storyRender = storyRenderVersion(
  fileURLToPath(new URL(".", import.meta.url))
);

export default defineConfig(({ mode }) => {
  const clerkProxyUrl = configuredPublicProxyUrl(mode) ?? "";
  return {
    ...baseConfig(clerkProxyUrl),
    define: {
      "import.meta.env.VITE_AIDR_VERSION": JSON.stringify(identity.version),
      "import.meta.env.VITE_AIDR_SHA": JSON.stringify(identity.sha),
      "import.meta.env.VITE_AIDR_STORY_RENDER": JSON.stringify(storyRender),
      "import.meta.env.CLERK_PROXY_URL": JSON.stringify(clerkProxyUrl),
      "import.meta.env.VITE_CLERK_PUBLISHABLE_KEY": JSON.stringify(
        buildEnv(mode).VITE_CLERK_PUBLISHABLE_KEY ?? ""
      ),
    },
  };
});
