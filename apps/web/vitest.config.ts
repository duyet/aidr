import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  define: {
    "import.meta.env.VITE_AIDR_STORY_RENDER": JSON.stringify("test-render"),
  },
  resolve: {
    alias: {
      "cloudflare:workers": fileURLToPath(
        new URL(
          "./worker/__tests__/stubs/cloudflare-workers.ts",
          import.meta.url
        )
      ),
      "cloudflare:workflows": fileURLToPath(
        new URL(
          "./worker/__tests__/stubs/cloudflare-workflows.ts",
          import.meta.url
        )
      ),
    },
  },
  test: {
    include: ["worker/**/*.test.ts", "src/**/*.test.{ts,tsx}"],
    environment: "node",
    pool: "threads",
  },
});
