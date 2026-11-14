import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["src/**/*.test.ts", "e2e/**/*.test.ts"],
    setupFiles: ["./src/test-setup.ts"],
    server: {
      // next-intl imports "next/server" without an extension, which plain Node cannot resolve
      deps: { inline: ["next-intl"] },
    },
  },
});
